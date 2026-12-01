import { env } from 'cloudflare:test';
import { eq } from 'drizzle-orm';
import { describe, it, expect, beforeAll } from 'vitest';
import { dbInit } from '../src/init/init';
import orm from '../src/entity/orm';
import emailTable from '../src/entity/email';
import emailFtsService from '../src/service/email-fts-service';
import emailService from '../src/service/email-service';
import account from '../src/entity/account';
import user from '../src/entity/user';

function makeContext() {
	const store = new Map();
	return {
		env,
		req: { param: () => env.jwt_secret, header: () => undefined, text: async () => '' },
		text: (v) => new Response(v), json: (v) => new Response(JSON.stringify(v)),
		get: (k) => store.get(k), set: (k, v) => store.set(k, v)
	};
}

describe('full text search', () => {
	beforeAll(async () => {
		await dbInit.init(makeContext());
	});

	it('builds a safe fts query and skips too-short input', () => {
		expect(emailFtsService.buildQuery('发票 报销')).toBe('"发票" AND "报销"');
		expect(emailFtsService.buildQuery('a')).toBeNull();
		// trigram 至少要 3 个字符，短词交给上层退回 LIKE
		expect(emailFtsService.matchSql('ab')).toBeNull();
		expect(emailFtsService.matchSql('发票')).toBeNull();
		expect(emailFtsService.matchSql('季度发票').query).toContain('"季度发票"');
	});

	it('indexes emails and finds them by keyword', async () => {
		const c = makeContext();

		// 造数据
		await orm(c).insert(user).values({ email: 'fts-user@example.com', password: 'x', salt: 's', type: 1 }).returning().get();
		const userRow = await orm(c).select().from(user).where(eq(user.email, 'fts-user@example.com')).get();
		const accountRow = await orm(c).insert(account).values({
			email: 'fts-box@example.com', name: 'fts-box', userId: userRow.userId, status: 0, allReceive: 0, sort: 0, isDel: 0
		}).returning().get();

		const mail = await orm(c).insert(emailTable).values({
			sendEmail: accountRow.email, name: '张三', accountId: accountRow.accountId, userId: userRow.userId,
			subject: '季度发票汇总', text: '请查收本季度的报销发票明细', content: '<p>请查收本季度的报销发票明细</p>',
			recipient: JSON.stringify([{address: 'fts-box@example.com', name: ''}]),
			cc: '[]', bcc: '[]', type: 0, status: 0, isDel: 0, createTime: '2026-01-01 00:00:00'
		}).returning().get();

		await emailFtsService.index(c, mail);

		const hits = await c.env.db.prepare('SELECT rowid FROM email_fts WHERE email_fts MATCH ?').bind('"季度发票"').all();
		expect((hits.results || []).some(row => row.rowid === mail.emailId)).toBe(true);

		// 走完整列表查询：searchType=full
		const list = await emailService.list(c, {
			accountId: accountRow.accountId, type: 'receive', size: 10, text: '季度发票', searchType: 'full', full: false
		}, userRow.userId);
		expect(list.list.some(item => item.emailId === mail.emailId)).toBe(true);

		// 2 个字的短词走 LIKE 兜底
		const shortWord = await emailService.list(c, {
			accountId: accountRow.accountId, type: 'receive', size: 10, text: '发票', searchType: 'full', full: false
		}, userRow.userId);
		expect(shortWord.list.some(item => item.emailId === mail.emailId)).toBe(true);

		// 无关词搜不到
		const empty = await emailService.list(c, {
			accountId: accountRow.accountId, type: 'receive', size: 10, text: '不存在的词条', searchType: 'full', full: false
		}, userRow.userId);
		expect(empty.list.length).toBe(0);
	});

	it('rebuilds the index for existing rows', async () => {
		const c = makeContext();
		const handled = await emailFtsService.rebuild(c, 100);
		expect(handled).toBeGreaterThan(0);
		const hits = await c.env.db.prepare('SELECT rowid FROM email_fts WHERE email_fts MATCH ?').bind('"季度发票汇总"').all();
		expect((hits.results || []).length).toBeGreaterThan(0);
	});
});
