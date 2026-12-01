import { and, asc, desc, eq, like, ne, or } from 'drizzle-orm';
import orm from '../entity/orm';
import emailTemplate from '../entity/email-template';
import emailSignature from '../entity/email-signature';
import contact from '../entity/contact';
import BizError from '../error/biz-error';
import { t } from '../i18n/i18n';
import emailUtils from '../utils/email-utils';

// 模板 / 签名 / 通讯录：都是按用户隔离的个人数据
const mailToolsService = {

	// ===== 模板 =====
	async templateList(c, userId) {
		return orm(c).select().from(emailTemplate)
			.where(eq(emailTemplate.userId, userId))
			.orderBy(desc(emailTemplate.templateId))
			.all();
	},

	async templateAdd(c, params, userId) {
		const name = String(params.name || '').trim();
		if (!name) throw new BizError(t('templateNameEmpty'));

		return orm(c).insert(emailTemplate).values({
			userId,
			name: name.slice(0, 50),
			subject: String(params.subject || '').slice(0, 200),
			content: String(params.content || '').slice(0, 50000)
		}).returning().get();
	},

	async templateSet(c, params, userId) {
		const row = await orm(c).select().from(emailTemplate)
			.where(and(eq(emailTemplate.templateId, Number(params.templateId)), eq(emailTemplate.userId, userId))).get();
		if (!row) throw new BizError(t('templateNotExist'));

		const name = params.name === undefined ? row.name : String(params.name || '').trim();
		if (!name) throw new BizError(t('templateNameEmpty'));

		await orm(c).update(emailTemplate).set({
			name: name.slice(0, 50),
			subject: params.subject === undefined ? row.subject : String(params.subject || '').slice(0, 200),
			content: params.content === undefined ? row.content : String(params.content || '').slice(0, 50000)
		}).where(eq(emailTemplate.templateId, row.templateId)).run();

		return {...row, name};
	},

	async templateDelete(c, params, userId) {
		await orm(c).delete(emailTemplate)
			.where(and(eq(emailTemplate.templateId, Number(params.templateId)), eq(emailTemplate.userId, userId))).run();
		return true;
	},

	// ===== 签名 =====
	async signatureList(c, userId) {
		return orm(c).select().from(emailSignature)
			.where(eq(emailSignature.userId, userId))
			.orderBy(desc(emailSignature.isDefault), asc(emailSignature.signatureId))
			.all();
	},

	// 写信时按发件域名取签名：
	// ① 该域名下默认签名 ② 全局默认（domain 为空）③ 该域名下任意签名 ④ 任意默认签名
	async signatureFor(c, userId, accountEmail) {
		const domain = String(emailUtils.getDomain(accountEmail || '') || '').toLowerCase();
		const rows = await orm(c).select().from(emailSignature)
			.where(eq(emailSignature.userId, userId)).all();

		if (rows.length === 0) return null;

		const isDefault = (item) => Number(item.isDefault) === 1;
		const sameDomain = (item) => item.domain && item.domain.toLowerCase() === domain;

		// 绑定了发件域名的签名优先（同域多个时取默认的那个）；
		// 其次全局默认签名（domain 为空）；最后任意默认签名。
		const domainRows = rows.filter(sameDomain);
		return domainRows.find(isDefault)
			|| domainRows[0]
			|| rows.find(item => !item.domain && isDefault(item))
			|| rows.find(isDefault)
			|| null;
	},

	// 清空「同域名范围」内的默认标记（不同域名各自可以有默认签名）
	async clearSignatureDefault(c, userId, domain, exceptId = null) {
		const conditions = [eq(emailSignature.userId, userId), eq(emailSignature.domain, domain || '')];
		if (exceptId) conditions.push(ne(emailSignature.signatureId, exceptId));
		await orm(c).update(emailSignature).set({isDefault: 0}).where(and(...conditions)).run();
	},

	async signatureAdd(c, params, userId) {
		const name = String(params.name || '').trim();
		if (!name) throw new BizError(t('signatureNameEmpty'));

		const isDefault = Number(params.isDefault) === 1 ? 1 : 0;
		const domain = String(params.domain || '').trim().toLowerCase().slice(0, 100);

		// 只有「同一发件域名范围」内的默认会被替换，不同域名各自可以有默认签名
		if (isDefault) {
			await this.clearSignatureDefault(c, userId, domain);
		}

		return orm(c).insert(emailSignature).values({
			userId,
			name: name.slice(0, 50),
			content: String(params.content || '').slice(0, 20000),
			domain,
			isDefault
		}).returning().get();
	},

	async signatureSet(c, params, userId) {
		const row = await orm(c).select().from(emailSignature)
			.where(and(eq(emailSignature.signatureId, Number(params.signatureId)), eq(emailSignature.userId, userId))).get();
		if (!row) throw new BizError(t('signatureNotExist'));

		const isDefault = params.isDefault === undefined ? row.isDefault : (Number(params.isDefault) === 1 ? 1 : 0);
		const nextDomain = params.domain === undefined ? row.domain : String(params.domain || '').trim().toLowerCase().slice(0, 100);

		if (isDefault) {
			await this.clearSignatureDefault(c, userId, nextDomain, row.signatureId);
		}

		const data = {
			name: params.name === undefined ? row.name : String(params.name || '').trim().slice(0, 50) || row.name,
			content: params.content === undefined ? row.content : String(params.content || '').slice(0, 20000),
			domain: nextDomain,
			isDefault
		};

		await orm(c).update(emailSignature).set(data).where(eq(emailSignature.signatureId, row.signatureId)).run();
		return {...row, ...data};
	},

	async signatureDelete(c, params, userId) {
		await orm(c).delete(emailSignature)
			.where(and(eq(emailSignature.signatureId, Number(params.signatureId)), eq(emailSignature.userId, userId))).run();
		return true;
	},

	// ===== 通讯录 =====
	async contactList(c, userId, params = {}) {
		const keyword = String(params.keyword || '').trim();
		const base = eq(contact.userId, userId);

		const where = keyword
			? and(base, or(like(contact.name, '%' + keyword + '%'), like(contact.email, '%' + keyword + '%')))
			: base;

		return orm(c).select().from(contact)
			.where(where)
			.orderBy(asc(contact.groupName), asc(contact.contactId))
			.limit(Math.min(Number(params.size) || 500, 2000))
			.all();
	},

	async contactAdd(c, params, userId) {
		const rawEmail = String(params.email || '').trim();
		if (!rawEmail) throw new BizError(t('notEmail'));

		// 支持 "Name <a@b.com>" 或纯地址
		const match = rawEmail.match(/^(.+?)<([^>]+)>$/);
		const email = (match ? match[2] : rawEmail).trim().toLowerCase();
		const name = String(params.name || (match ? match[1] : '')).trim();

		if (!email.includes('@')) throw new BizError(t('notEmail'));

		const exist = await orm(c).select().from(contact)
			.where(and(eq(contact.userId, userId), eq(contact.email, email))).get();
		if (exist) throw new BizError(t('contactExist'));

		return orm(c).insert(contact).values({
			userId,
			name: name.slice(0, 50),
			email,
			groupName: String(params.groupName ?? params.group ?? '').trim().slice(0, 30),
			remark: String(params.remark || '').slice(0, 200)
		}).returning().get();
	},

	async contactSet(c, params, userId) {
		const row = await orm(c).select().from(contact)
			.where(and(eq(contact.contactId, Number(params.contactId)), eq(contact.userId, userId))).get();
		if (!row) throw new BizError(t('contactNotExist'));

		const data = {
			name: params.name === undefined ? row.name : String(params.name || '').trim().slice(0, 50),
			groupName: params.groupName === undefined ? row.groupName : String(params.groupName || '').trim().slice(0, 30),
			remark: params.remark === undefined ? row.remark : String(params.remark || '').slice(0, 200)
		};

		await orm(c).update(contact).set(data).where(eq(contact.contactId, row.contactId)).run();
		return {...row, ...data};
	},

	async contactDelete(c, params, userId) {
		const ids = params.contactIds
			? String(params.contactIds).split(',').map(item => Number(item)).filter(Boolean)
			: [Number(params.contactId)].filter(Boolean);

		if (ids.length === 0) return 0;

		await orm(c).delete(contact).where(and(
			eq(contact.userId, userId),
			ids.length === 1 ? eq(contact.contactId, ids[0]) : or(...ids.map(id => eq(contact.contactId, id)))
		)).run();

		return ids.length;
	},

	// 导入 CSV：每行 "name,email,group" 或 "email"
	async contactImport(c, params, userId) {
		const text = String(params.content || '');
		const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);

		let added = 0;
		let skipped = 0;

		let first = true;
		for (const line of lines) {
			const parts = line.split(/[,;\t]/).map(item => item.trim());

			// 跳过表头（name,email,group,remark）而不是算作失败行
			if (first && /name/i.test(parts[0] || '') && /mail/i.test(parts[1] || '')) {
				first = false;
				continue;
			}
			first = false;

			const emailIndex = parts.findIndex(item => item.includes('@'));
			if (emailIndex < 0) {
				skipped++;
				continue;
			}

			const email = parts[emailIndex].toLowerCase();
			// 其余列按顺序对应 姓名 / 分组 / 备注（与导出的 name,email,group,remark 对齐）
			const rest = parts.filter((item, index) => index !== emailIndex && item !== '');
			const name = rest[0] || '';
			const groupName = rest[1] || '';
			const remark = rest[2] || '';

			const exist = await orm(c).select().from(contact)
				.where(and(eq(contact.userId, userId), eq(contact.email, email))).get();
			if (exist) {
				skipped++;
				continue;
			}

			await orm(c).insert(contact).values({
				userId,
				name: name.slice(0, 50),
				email,
				groupName: groupName.slice(0, 30),
				remark: remark.slice(0, 200)
			}).run();
			added++;
		}

		return {added, skipped};
	},

	// 导出 CSV
	async contactExport(c, userId) {
		const rows = await this.contactList(c, userId, {size: 2000});
		const header = 'name,email,group,remark';
		const body = rows.map(row => [row.name, row.email, row.groupName, row.remark]
			.map(value => '"' + String(value || '').replace(/"/g, '""') + '"').join(',')).join('\n');
		return header + '\n' + body;
	}
};

export default mailToolsService;
