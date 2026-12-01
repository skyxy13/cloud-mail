import { and, asc, eq, lte } from 'drizzle-orm';
import orm from '../entity/orm';
import email from '../entity/email';
import account from '../entity/account';
import { emailConst, isDel } from '../const/entity-const';
import attService from './att-service';
import r2Service from './r2-service';
import emailUtils from '../utils/email-utils';
import dayjs from 'dayjs';

const MAX_MESSAGES = 500;

// 把库里的一封邮件组装成 MIME 文本（供 mbox 导出）
const exportService = {

	encodeHeader(value) {
		const text = String(value || '');
		if (/^[\x20-\x7e]*$/.test(text)) return text;
		return '=?UTF-8?B?' + btoa(unescape(encodeURIComponent(text))) + '?=';
	},

	formatAddress(item) {
		if (!item) return '';
		const address = typeof item === 'string' ? item : item.address;
		const name = typeof item === 'string' ? '' : item.name;
		if (!address) return '';
		return name ? this.encodeHeader(name) + ' <' + address + '>' : address;
	},

	parseList(value) {
		if (!value) return [];
		try {
			const parsed = JSON.parse(value);
			if (Array.isArray(parsed)) return parsed;
		} catch (e) {
			// ignore
		}
		return String(value).split(',').map(address => ({ address: address.trim(), name: '' }));
	},

	// mboxrd：正文里以 "From " 开头的行要转义，避免被邮件客户端误判为分隔行
	escapeBody(text) {
		return String(text || '').replace(/^(>*From )/gm, '>$1');
	},

	toMessage(row, attachments, boundary) {
		const recipient = this.parseList(row.recipient).map(item => this.formatAddress(item)).join(', ');
		const cc = this.parseList(row.cc).map(item => this.formatAddress(item)).join(', ');
		const bcc = this.parseList(row.bcc).map(item => this.formatAddress(item)).join(', ');

		const headers = [
			'Date: ' + (row.createTime ? dayjs(row.createTime).toISOString() : dayjs().toISOString()),
			'From: ' + this.formatAddress({ address: row.sendEmail, name: row.name }),
			'To: ' + recipient
		];
		if (cc) headers.push('Cc: ' + cc);
		if (bcc) headers.push('Bcc: ' + bcc);
		headers.push('Subject: ' + this.encodeHeader(row.subject));
		headers.push('MIME-Version: 1.0');

		const body = this.escapeBody(row.content || row.text || '');

		if (attachments.length === 0) {
			headers.push('Content-Type: text/html; charset=utf-8');
			headers.push('Content-Transfer-Encoding: 8bit');
			return headers.join('\r\n') + '\r\n\r\n' + body + '\r\n';
		}

		headers.push('Content-Type: multipart/mixed; boundary="' + boundary + '"');

		const parts = [];
		parts.push([
			'--' + boundary,
			'Content-Type: text/html; charset=utf-8',
			'Content-Transfer-Encoding: 8bit',
			'',
			body
		].join('\r\n'));

		for (const att of attachments) {
			parts.push([
				'--' + boundary,
				'Content-Type: ' + (att.contentType || 'application/octet-stream') + '; name="' + (att.filename || 'attachment') + '"',
				'Content-Transfer-Encoding: base64',
				'Content-Disposition: attachment; filename="' + (att.filename || 'attachment') + '"',
				'',
				att.content
			].join('\r\n'));
		}

		parts.push('--' + boundary + '--\r\n');

		return headers.join('\r\n') + '\r\n\r\n' + parts.join('\r\n') + '\r\n';
	},

	async loadAttachments(c, emailIds) {
		if (emailIds.length === 0) return {};

		const rows = await attService.selectByEmailIds(c, emailIds);
		const map = {};

		for (const row of rows) {
			try {
				const obj = await r2Service.getObj(c, row.key);
				if (!obj) continue;
				const bytes = new Uint8Array(await obj.arrayBuffer());

				let binary = '';
				const chunk = 0x8000;
				for (let i = 0; i < bytes.length; i += chunk) {
					binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
				}

				if (!map[row.emailId]) map[row.emailId] = [];
				map[row.emailId].push({
					filename: row.filename,
					contentType: row.mimeType,
					content: btoa(binary).replace(/(.{76})/g, '$1\r\n')
				});
			} catch (e) {
				console.warn('export attachment failed: ' + (e?.message || e));
			}
		}

		return map;
	},

	// 导出某个邮箱（收件箱 / 已发送）为 mbox，最多 500 封
	async toMbox(c, params, userId) {
		const accountId = Number(params.accountId);
		const type = Number(params.type) === 1 ? emailConst.type.SEND : emailConst.type.RECEIVE;
		const limit = Math.min(Number(params.limit) || MAX_MESSAGES, MAX_MESSAGES);

		if (!accountId) throw new Error('accountId required');

		const rows = await orm(c).select({
			emailId: email.emailId, sendEmail: email.sendEmail, name: email.name, subject: email.subject,
			content: email.content, text: email.text, recipient: email.recipient, cc: email.cc, bcc: email.bcc,
			createTime: email.createTime
		}).from(email)
			.innerJoin(account, eq(account.accountId, email.accountId))
			.where(and(
				eq(email.userId, userId),
				eq(email.accountId, accountId),
				eq(email.type, type),
				eq(email.isDel, isDel.NORMAL),
				eq(account.isDel, isDel.NORMAL)
			))
			.orderBy(asc(email.emailId))
			.limit(limit)
			.all();

		const attachments = await this.loadAttachments(c, rows.map(row => row.emailId));

		const chunks = [];
		for (const row of rows) {
			const boundary = '----cloudmail-' + row.emailId + '-' + Date.now();
			const from = row.sendEmail || 'unknown@unknown';
			const date = row.createTime ? dayjs(row.createTime).format('ddd MMM DD HH:mm:ss YYYY') : dayjs().format('ddd MMM DD HH:mm:ss YYYY');
			chunks.push('From ' + from + ' ' + date + '\n');
			chunks.push(this.toMessage(row, attachments[row.emailId] || [], boundary));
			chunks.push('\n');
		}

		const emailRow = await orm(c).select({ email: account.email }).from(account)
			.where(eq(account.accountId, accountId)).get();

		const filename = (emailRow?.email || 'mailbox').replace(/[^a-zA-Z0-9._-]/g, '_')
			+ '-' + (type === emailConst.type.SEND ? 'sent' : 'inbox') + '-' + dayjs().format('YYYYMMDD') + '.mbox';

		return { filename, content: chunks.join(''), count: rows.length, maxMessages: MAX_MESSAGES };
	}
};

export default exportService;
