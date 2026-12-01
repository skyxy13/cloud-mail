import { and, asc, eq } from 'drizzle-orm';
import orm from '../entity/orm';
import emailRule from '../entity/email-rule';
import email from '../entity/email';
import emailLabelRel from '../entity/email-label-rel';
import labelService from './label-service';
import starService from './star-service';
import emailUtils from '../utils/email-utils';
import BizError from '../error/biz-error';
import { t } from '../i18n/i18n';

// 收信规则：条件（发件人/收件人/主题/是否有附件）→ 动作（打标签 / 标已读 / 加星标）
const ruleService = {

	async list(c, userId) {
		return orm(c).select().from(emailRule)
			.where(eq(emailRule.userId, userId))
			.orderBy(asc(emailRule.sort), asc(emailRule.ruleId))
			.all();
	},

	normalizeConditions(value) {
		const source = typeof value === 'string' ? this.safeJson(value) : (value || {});
		return {
			fromContains: String(source.fromContains || '').trim().toLowerCase().slice(0, 100),
			toContains: String(source.toContains || '').trim().toLowerCase().slice(0, 100),
			subjectContains: String(source.subjectContains || '').trim().slice(0, 100),
			hasAttachment: Number(source.hasAttachment) === 1 ? 1 : 0
		};
	},

	normalizeActions(value) {
		const source = typeof value === 'string' ? this.safeJson(value) : (value || {});
		return {
			labelId: Number(source.labelId) || 0,
			markRead: Number(source.markRead) === 1 ? 1 : 0,
			star: Number(source.star) === 1 ? 1 : 0
		};
	},

	safeJson(value) {
		try {
			return JSON.parse(value || '{}') || {};
		} catch (e) {
			return {};
		}
	},

	async add(c, params, userId) {
		const name = String(params.name || '').trim();
		if (!name) throw new BizError(t('ruleNameEmpty'));

		return orm(c).insert(emailRule).values({
			userId,
			name: name.slice(0, 50),
			enabled: Number(params.enabled) === 0 ? 0 : 1,
			conditions: JSON.stringify(this.normalizeConditions(params.conditions)),
			actions: JSON.stringify(this.normalizeActions(params.actions)),
			sort: Number(params.sort) || 0
		}).returning().get();
	},

	async set(c, params, userId) {
		const row = await orm(c).select().from(emailRule)
			.where(and(eq(emailRule.ruleId, Number(params.ruleId)), eq(emailRule.userId, userId))).get();
		if (!row) throw new BizError(t('ruleNotExist'));

		const data = {
			name: params.name === undefined ? row.name : (String(params.name || '').trim().slice(0, 50) || row.name),
			enabled: params.enabled === undefined ? row.enabled : (Number(params.enabled) === 0 ? 0 : 1),
			conditions: params.conditions === undefined ? row.conditions : JSON.stringify(this.normalizeConditions(params.conditions)),
			actions: params.actions === undefined ? row.actions : JSON.stringify(this.normalizeActions(params.actions)),
			sort: params.sort === undefined ? row.sort : Number(params.sort) || 0
		};

		await orm(c).update(emailRule).set(data).where(eq(emailRule.ruleId, row.ruleId)).run();
		return {...row, ...data};
	},

	async delete(c, params, userId) {
		await orm(c).delete(emailRule)
			.where(and(eq(emailRule.ruleId, Number(params.ruleId)), eq(emailRule.userId, userId))).run();
		return true;
	},

	// 新邮件落库后应用规则
	// hasAttachmentHint：收信落库时附件可能还没入库，调用方直接告知真实值，避免查库查空
	async applyOnReceive(c, emailRow, hasAttachmentHint) {
		try {
			if (!emailRow?.userId || Number(emailRow.type) !== 0) return [];

			const rules = await orm(c).select().from(emailRule)
				.where(and(eq(emailRule.userId, emailRow.userId), eq(emailRule.enabled, 1)))
				.orderBy(asc(emailRule.sort), asc(emailRule.ruleId))
				.all();

			if (rules.length === 0) return [];

			const from = String(emailRow.sendEmail || '').toLowerCase();
			const to = String(emailRow.toEmail || '').toLowerCase();
			const subject = String(emailRow.subject || '');
			const hasAttachment = typeof hasAttachmentHint === 'boolean'
				? hasAttachmentHint
				: await this.hasAttachment(c, emailRow.emailId);

			const applied = [];

			for (const rule of rules) {
				const conditions = this.normalizeConditions(rule.conditions);
				const actions = this.normalizeActions(rule.actions);

				if (conditions.fromContains && !from.includes(conditions.fromContains)) continue;
				if (conditions.toContains && !to.includes(conditions.toContains)) continue;
				if (conditions.subjectContains && !subject.includes(conditions.subjectContains)) continue;
				if (conditions.hasAttachment === 1 && !hasAttachment) continue;

				// 命中：执行动作
				if (actions.markRead === 1) {
					await orm(c).update(email).set({unread: 1}).where(eq(email.emailId, emailRow.emailId)).run();
				}

				if (actions.star === 1) {
					await starService.add(c, {emailId: emailRow.emailId}, emailRow.userId);
				}

				if (actions.labelId > 0) {
					const label = await labelService.selectById(c, actions.labelId, emailRow.userId);
					if (label) {
						await c.env.db.prepare('INSERT OR IGNORE INTO email_label_rel (label_id, email_id, user_id) VALUES (?, ?, ?)')
							.bind(label.labelId, emailRow.emailId, emailRow.userId).run();
					}
				}

				applied.push(rule.ruleId);
			}

			return applied;
		} catch (e) {
			console.warn('apply rules failed: ' + (e?.message || e));
			return [];
		}
	},

	async hasAttachment(c, emailId) {
		const row = await c.env.db.prepare('SELECT 1 AS ok FROM attachments WHERE email_id = ? LIMIT 1')
			.bind(emailId).all();
		return (row.results || []).length > 0;
	}
};

export default ruleService;
