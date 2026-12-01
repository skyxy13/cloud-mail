import { and, asc, count, eq, inArray } from 'drizzle-orm';
import orm from '../entity/orm';
import emailLabel from '../entity/email-label';
import emailLabelRel from '../entity/email-label-rel';
import email from '../entity/email';
import BizError from '../error/biz-error';
import { t } from '../i18n/i18n';

const labelService = {

	async list(c, userId) {
		const rows = await orm(c).select().from(emailLabel)
			.where(eq(emailLabel.userId, userId))
			.orderBy(asc(emailLabel.sort), asc(emailLabel.labelId))
			.all();

		if (rows.length === 0) return [];

		const counts = await orm(c).select({
			labelId: emailLabelRel.labelId, num: count()
		}).from(emailLabelRel)
			.where(and(eq(emailLabelRel.userId, userId), inArray(emailLabelRel.labelId, rows.map(item => item.labelId))))
			.groupBy(emailLabelRel.labelId)
			.all();

		const countMap = new Map(counts.map(item => [item.labelId, item.num]));
		return rows.map(row => ({ ...row, emailCount: countMap.get(row.labelId) || 0 }));
	},

	async selectById(c, labelId, userId) {
		if (!labelId) return null;
		return orm(c).select().from(emailLabel)
			.where(and(eq(emailLabel.labelId, labelId), eq(emailLabel.userId, userId)))
			.get();
	},

	async add(c, params, userId) {
		const name = String(params.name || '').trim();
		const color = String(params.color || '').slice(0, 20);

		if (!name) throw new BizError(t('labelNameEmpty'));
		if (name.length > 20) throw new BizError(t('labelNameTooLong'));

		const exist = await orm(c).select().from(emailLabel)
			.where(and(eq(emailLabel.userId, userId), eq(emailLabel.name, name))).get();

		if (exist) throw new BizError(t('labelExist'));

		const row = await orm(c).insert(emailLabel).values({
			userId, name, color, sort: Number(params.sort) || 0
		}).returning().get();

		return { ...row, emailCount: 0 };
	},

	async set(c, params, userId) {
		const labelRow = await this.selectById(c, Number(params.labelId), userId);
		if (!labelRow) throw new BizError(t('labelNotExist'));

		const name = params.name === undefined ? labelRow.name : String(params.name || '').trim();
		if (!name) throw new BizError(t('labelNameEmpty'));
		if (name.length > 20) throw new BizError(t('labelNameTooLong'));

		const color = params.color === undefined ? labelRow.color : String(params.color || '').slice(0, 20);
		const sort = params.sort === undefined ? labelRow.sort : Number(params.sort) || 0;

		await orm(c).update(emailLabel).set({ name, color, sort })
			.where(eq(emailLabel.labelId, labelRow.labelId)).run();

		return { ...labelRow, name, color, sort };
	},

	async delete(c, params, userId) {
		const labelRow = await this.selectById(c, Number(params.labelId), userId);
		if (!labelRow) throw new BizError(t('labelNotExist'));

		await orm(c).delete(emailLabelRel).where(eq(emailLabelRel.labelId, labelRow.labelId)).run();
		await orm(c).delete(emailLabel).where(eq(emailLabel.labelId, labelRow.labelId)).run();

		return true;
	},

	// 只保留属于自己的邮件，避免越权打标签
	async ownEmailIds(c, userId, emailIds) {
		const ids = (emailIds || []).map(item => Number(item)).filter(item => item > 0);
		if (ids.length === 0) return [];
		const rows = await orm(c).select({ emailId: email.emailId }).from(email)
			.where(and(eq(email.userId, userId), inArray(email.emailId, ids))).all();
		return rows.map(row => row.emailId);
	},

	async bind(c, params, userId) {
		const labelRow = await this.selectById(c, Number(params.labelId), userId);
		if (!labelRow) throw new BizError(t('labelNotExist'));

		const emailIds = await this.ownEmailIds(c, userId, params.emailIds);
		if (emailIds.length === 0) return 0;

		await c.env.db.batch(emailIds.map(emailId =>
			c.env.db.prepare('INSERT OR IGNORE INTO email_label_rel (label_id, email_id, user_id) VALUES (?, ?, ?)')
				.bind(labelRow.labelId, emailId, userId)
		));

		return emailIds.length;
	},

	async unbind(c, params, userId) {
		const labelRow = await this.selectById(c, Number(params.labelId), userId);
		if (!labelRow) throw new BizError(t('labelNotExist'));

		const emailIds = await this.ownEmailIds(c, userId, params.emailIds);
		if (emailIds.length === 0) return 0;

		await orm(c).delete(emailLabelRel).where(and(
			eq(emailLabelRel.labelId, labelRow.labelId),
			inArray(emailLabelRel.emailId, emailIds)
		)).run();

		return emailIds.length;
	},

	// 列表里回填每封邮件的标签
	async mapByEmailIds(c, userId, emailIds) {
		const ids = (emailIds || []).filter(Boolean);
		if (ids.length === 0) return {};

		const rows = await orm(c).select({
			emailId: emailLabelRel.emailId,
			labelId: emailLabel.labelId,
			name: emailLabel.name,
			color: emailLabel.color
		}).from(emailLabelRel)
			.innerJoin(emailLabel, eq(emailLabel.labelId, emailLabelRel.labelId))
			.where(and(eq(emailLabelRel.userId, userId), inArray(emailLabelRel.emailId, ids)))
			.all();

		const map = {};
		for (const row of rows) {
			if (!map[row.emailId]) map[row.emailId] = [];
			map[row.emailId].push({ labelId: row.labelId, name: row.name, color: row.color });
		}
		return map;
	},

	// 该标签下的邮件 id（用于列表过滤）
	async emailIdsOfLabel(c, labelId, userId) {
		const rows = await orm(c).select({ emailId: emailLabelRel.emailId }).from(emailLabelRel)
			.where(and(eq(emailLabelRel.labelId, labelId), eq(emailLabelRel.userId, userId))).all();
		return rows.map(row => row.emailId);
	}
};

export default labelService;
