import { and, eq, sql } from 'drizzle-orm';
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
