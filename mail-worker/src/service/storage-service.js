import { and, eq, sql, lte, inArray, count, desc } from 'drizzle-orm';
import emailTable from '../entity/email';
import emailUtils from '../utils/email-utils';
import orm from '../entity/orm';
import { att } from '../entity/att';
import account from '../entity/account';
import { isDel } from '../const/entity-const';
import { t } from '../i18n/i18n';
import BizError from '../error/biz-error';

const MB = 1024 * 1024;

// 账户容量：按该邮箱在 R2 里实际保存的附件字节数统计（正文存在 D1，忽略不计）
const storageService = {

	// 配置的容量上限（字节），0 表示不限
	limitBytes(setting) {
		const limit = Number(setting?.accountStorageLimit);
		if (!Number.isFinite(limit) || limit <= 0) return 0;
		return Math.floor(limit) * MB;
	},

	// 某个邮箱当前已占用字节数
	async usedBytes(c, accountId) {
		const row = await orm(c)
			.select({ total: sql`coalesce(sum(${att.size}), 0)` })
			.from(att)
			.where(eq(att.accountId, accountId))
			.get();
		return Number(row?.total) || 0;
	},

	// 占空间最大的邮件（附件合计体积倒序），用于容量清理
	async topEmails(c, accountId, limit = 20) {
		const rows = await orm(c).select({
			emailId: emailTable.emailId,
			subject: emailTable.subject,
			sendEmail: emailTable.sendEmail,
			name: emailTable.name,
			createTime: emailTable.createTime,
			type: emailTable.type,
			attCount: count(att.attId),
			bytes: sql`coalesce(sum(${att.size}), 0)`
		}).from(emailTable)
			.innerJoin(att, eq(att.emailId, emailTable.emailId))
			.where(and(eq(emailTable.accountId, accountId), eq(emailTable.isDel, isDel.NORMAL)))
			.groupBy(emailTable.emailId)
			.orderBy(desc(sql`coalesce(sum(${att.size}), 0)`))
			.limit(Math.min(Number(limit) || 20, 100))
			.all();

		return rows.map(row => ({
			emailId: row.emailId,
			subject: row.subject,
			sendEmail: row.sendEmail,
			name: row.name,
			createTime: row.createTime,
			type: row.type,
			attCount: Number(row.attCount) || 0,
			bytes: Number(row.bytes) || 0,
			bytesText: this.formatSize(Number(row.bytes) || 0)
		}));
	},

	// 清理：按天数删除旧邮件，或只清理带附件的邮件
	async cleanup(c, params) {
		const accountId = Number(params.accountId);
		if (!accountId) throw new BizError(t('emptyAccountId'));

		// 单条删除（清理列表里的「删除」按钮）
		if (Array.isArray(params.emailIds) && params.emailIds.length > 0) {
			const ids = params.emailIds.map(item => Number(item)).filter(item => item > 0);
			if (ids.length === 0) return 0;
			await orm(c).update(emailTable).set({ isDel: isDel.DELETE })
				.where(and(eq(emailTable.accountId, accountId), inArray(emailTable.emailId, ids))).run();
			return ids.length;
		}

		const mode = String(params.mode || 'old');
		const beforeDays = Number(params.beforeDays) || 0;
		const onlyAttachments = Number(params.onlyAttachments) === 1;

		const conditions = [
			eq(emailTable.accountId, accountId),
			eq(emailTable.isDel, isDel.NORMAL)
		];

		if (mode === 'old' && beforeDays > 0) {
			conditions.push(lte(emailTable.createTime, sql`datetime('now', ${'-' + beforeDays + ' days'})`));
		}

		if (onlyAttachments) {
			conditions.push(sql`${emailTable.emailId} IN (SELECT email_id FROM attachments)`);
		}

		const ids = await orm(c).select({ emailId: emailTable.emailId }).from(emailTable)
			.where(and(...conditions)).limit(2000).all();

		if (ids.length === 0) return 0;

		const emailIds = ids.map(row => row.emailId);

		// 逻辑删除，回收站里还能找到
		await orm(c).update(emailTable).set({ isDel: isDel.DELETE })
			.where(inArray(emailTable.emailId, emailIds)).run();

		return emailIds.length;
	},

	// 容量超出时抛错；addBytes 为本次要新增的字节数
	async checkSpace(c, setting, accountId, addBytes) {
		const limit = this.limitBytes(setting);
		if (!limit || !accountId || !addBytes || addBytes <= 0) return;

		const used = await this.usedBytes(c, accountId);
		if (used + addBytes <= limit) return;

		throw new BizError(t('accountStorageFull', {
			used: this.formatSize(used),
			add: this.formatSize(addBytes),
			limit: this.formatSize(limit)
		}), 403);
	},

	formatSize(bytes) {
		const num = Number(bytes) || 0;
		if (num < 1024) return num + ' B';
		if (num < MB) return (num / 1024).toFixed(1) + ' KB';
		if (num < 1024 * MB) return (num / MB).toFixed(1) + ' MB';
		return (num / 1024 / MB).toFixed(2) + ' GB';
	},

	// 给前端的用量信息
	async stat(c, setting, accountId, userId) {
		// 直接查表，避免 account-service ↔ email-service ↔ storage-service 循环依赖
		const accountRow = await orm(c)
			.select({ email: account.email, userId: account.userId })
			.from(account)
			.where(and(eq(account.accountId, accountId), eq(account.isDel, isDel.NORMAL)))
			.get();

		if (!accountRow || accountRow.userId !== userId) {
			throw new BizError(t('noUserAccount'), 403);
		}

		const used = await this.usedBytes(c, accountId);
		const limit = this.limitBytes(setting);

		return {
			accountId,
			email: accountRow.email,
			usedBytes: used,
			limitBytes: limit,
			usedText: this.formatSize(used),
			limitText: limit > 0 ? this.formatSize(limit) : '',
			unlimited: limit === 0,
			percent: limit > 0 ? Math.min(100, Math.round(used / limit * 1000) / 10) : 0
		};
	}
};

export default storageService;
