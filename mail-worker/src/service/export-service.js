import { and, asc, eq, gt, lte } from 'drizzle-orm';
import orm from '../entity/orm';
import email from '../entity/email';
import account from '../entity/account';
import { emailConst, isDel } from '../const/entity-const';
import attService from './att-service';
import r2Service from './r2-service';
import emailUtils from '../utils/email-utils';
import dayjs from 'dayjs';

const MAX_MESSAGES = 500;
// 单次导出体积上限（附件按 base64 读进内存，太大容易触到 Worker 内存上限）
const MAX_BYTES = 64 * 1024 * 1024;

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

	// 简易 store-only ZIP（无压缩），用于把 .eml 打包下载
	buildZip(files) {
		const encoder = new TextEncoder();
		const crcTable = (() => {
			const table = new Uint32Array(256);
			for (let i = 0; i < 256; i++) {
				let c = i;
				for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
				table[i] = c >>> 0;
			}
			return table;
		})();

		const crc32 = (bytes) => {
			let crc = 0xFFFFFFFF;
			for (const byte of bytes) crc = crcTable[(crc ^ byte) & 0xFF] ^ (crc >>> 8);
			return (crc ^ 0xFFFFFFFF) >>> 0;
		};

		const chunks = [];
		const central = [];
		let offset = 0;

		for (const file of files) {
			const nameBytes = encoder.encode(file.name);
			const data = encoder.encode(file.content);
			const crc = crc32(data);

			const local = new Uint8Array(30 + nameBytes.length);
			const view = new DataView(local.buffer);
			view.setUint32(0, 0x04034b50, true);
			view.setUint16(4, 20, true);
			view.setUint16(6, 0x0800, true);
			view.setUint16(8, 0, true);
			view.setUint16(10, 0, true);
			view.setUint16(12, 0, true);
			view.setUint32(14, crc, true);
			view.setUint32(18, data.length, true);
			view.setUint32(22, data.length, true);
			view.setUint16(26, nameBytes.length, true);
			view.setUint16(28, 0, true);
			local.set(nameBytes, 30);

			chunks.push(local, data);

			const cd = new Uint8Array(46 + nameBytes.length);
			const cdView = new DataView(cd.buffer);
			cdView.setUint32(0, 0x02014b50, true);
			cdView.setUint16(4, 20, true);
			cdView.setUint16(6, 20, true);
			cdView.setUint16(8, 0x0800, true);
			cdView.setUint16(10, 0, true);
			cdView.setUint16(12, 0, true);
			cdView.setUint16(14, 0, true);
			cdView.setUint32(16, crc, true);
			cdView.setUint32(20, data.length, true);
			cdView.setUint32(24, data.length, true);
			cdView.setUint16(28, nameBytes.length, true);
			cdView.setUint16(30, 0, true);
			cdView.setUint16(32, 0, true);
			cdView.setUint16(34, 0, true);
			cdView.setUint16(36, 0, true);
			cdView.setUint32(38, 0, true);
			cdView.setUint32(42, offset, true);
			cd.set(nameBytes, 46);
			central.push(cd);

			offset += local.length + data.length;
		}

		const centralSize = central.reduce((sum, item) => sum + item.length, 0);
		const end = new Uint8Array(22);
		const endView = new DataView(end.buffer);
		endView.setUint32(0, 0x06054b50, true);
		endView.setUint16(8, files.length, true);
		endView.setUint16(10, files.length, true);
		endView.setUint32(12, centralSize, true);
		endView.setUint32(16, offset, true);

		const total = offset + centralSize + end.length;
		const out = new Uint8Array(total);
		let pos = 0;
		for (const chunk of [...chunks, ...central, end]) {
			out.set(chunk, pos);
			pos += chunk.length;
		}

		return out;
	},

	// 导出某个邮箱（收件箱 / 已发送）为 mbox，最多 500 封
	// 导出为 zip（每封一个 .eml，附件内联）
	async toZip(c, params, userId) {
		const data = await this.toMbox(c, params, userId);
		const files = data.rows.map(row => {
			const boundary = '----cloudmail-' + row.emailId + '-' + Date.now();
			return {
				name: 'mail-' + row.emailId + '.eml',
				content: this.toMessage(row, data.attachments[row.emailId] || [], boundary)
			};
		});

		const zip = this.buildZip(files);
		const filename = data.filename.replace(/\.mbox$/, '') + '.zip';

		return {filename, bytes: zip, count: data.count, lastId: data.lastId, hasMore: data.hasMore};
	},

	async toMbox(c, params, userId) {
		const accountId = Number(params.accountId);
		const type = Number(params.type) === 1 ? emailConst.type.SEND : emailConst.type.RECEIVE;
		const limit = Math.min(Number(params.limit) || MAX_MESSAGES, MAX_MESSAGES);

		if (!accountId) throw new Error('accountId required');

		// 分批导出：传 startId 从该 id 之后继续取
		const conditions = [
			eq(email.userId, userId),
			eq(email.accountId, accountId),
			eq(email.type, type),
			eq(email.isDel, isDel.NORMAL),
			eq(account.isDel, isDel.NORMAL)
		];

		if (Number(params.startId) > 0) {
			conditions.push(gt(email.emailId, Number(params.startId)));
		}

		// 多取一条用来判断是否还有下一批
		const rows = await orm(c).select({
			emailId: email.emailId, sendEmail: email.sendEmail, name: email.name, subject: email.subject,
			content: email.content, text: email.text, recipient: email.recipient, cc: email.cc, bcc: email.bcc,
			createTime: email.createTime
		}).from(email)
			.innerJoin(account, eq(account.accountId, email.accountId))
			.where(and(...conditions))
			.orderBy(asc(email.emailId))
			.limit(limit + 1)
			.all();

		let hasMore = rows.length > limit;
		if (hasMore) rows.length = limit;

		const attachments = await this.loadAttachments(c, rows.map(row => row.emailId));

		// 体积保护：正文 + 附件（base64）累计超过 MAX_BYTES 就截断本批，剩下的留给下一批
		let accumulated = 0;
		let cutIndex = rows.length;
		for (let i = 0; i < rows.length; i++) {
			const row = rows[i];
			const attList = attachments[row.emailId] || [];
			const attBytes = attList.reduce((sum, item) => sum + (item.content?.length || 0), 0);
			const bodyBytes = (row.content?.length || 0) + (row.text?.length || 0) + attBytes;

			if (i > 0 && accumulated + bodyBytes > MAX_BYTES) {
				cutIndex = i;
				hasMore = true;
				break;
			}
			accumulated += bodyBytes;
		}

		if (cutIndex < rows.length) rows.length = cutIndex;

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

		const lastId = rows.length > 0 ? rows[rows.length - 1].emailId : 0;

		return {
			filename,
			content: chunks.join(''),
			count: rows.length,
			maxMessages: MAX_MESSAGES,
			lastId,
			hasMore,
			rows,
			attachments
		};
	}
};

export default exportService;
