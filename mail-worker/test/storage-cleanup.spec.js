import { env } from 'cloudflare:test';
import { describe, it, expect, beforeAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { dbInit } from '../src/init/init';
import orm from '../src/entity/orm';
import emailTable from '../src/entity/email';
import account from '../src/entity/account';
import user from '../src/entity/user';
import { att } from '../src/entity/att';
import storageService from '../src/service/storage-service';

function makeContext() {
	const store = new Map();
	return {
		env,
		req: { param: () => env.jwt_secret, header: () => undefined, text: async () => '' },
		text: (v) => new Response(v), json: (v) => new Response(JSON.stringify(v)),
		get: (k) => store.get(k), set: (k, v) => store.set(k, v)
	};
}

describe('storage cleanup', () => {
	let c, accountRow, bigMail, smallMail, oldMail;

	beforeAll(async () => {
		c = makeContext();
		await dbInit.init(c);

		const userRow = await orm(c).insert(user).values({ email: 'clean-user@example.com', password: 'x', salt: 's', type: 1 }).returning().get();
		accountRow = await orm(c).insert(account).values({
			email: 'clean-box@example.com', name: 'box', userId: userRow.userId, status: 0, allReceive: 0, sort: 0, isDel: 0
		}).returning().get();

		const insertMail = (subject, createTime) => orm(c).insert(emailTable).values({
			sendEmail: 'a@outside-test.com', name: 'a', accountId: accountRow.accountId, userId: userRow.userId,
			subject, text: 'x', content: '<p>x</p>', recipient: '[]', cc: '[]', bcc: '[]',
			type: 0, status: 0, isDel: 0, createTime
		}).returning().get();

		bigMail = await insertMail('大附件邮件', '2026-01-01 00:00:00');
		smallMail = await insertMail('小附件邮件', '2026-01-02 00:00:00');
		oldMail = await insertMail('很老的邮件', '2024-01-01 00:00:00');

		await orm(c).insert(att).values([
			{emailId: bigMail.emailId, accountId: accountRow.accountId, userId: userRow.userId, key: 'k1', filename: 'big.zip', size: 5 * 1024 * 1024, mimeType: 'application/zip', type: 0, status: 0},
			{emailId: smallMail.emailId, accountId: accountRow.accountId, userId: userRow.userId, key: 'k2', filename: 'small.txt', size: 1024, mimeType: 'text/plain', type: 0, status: 0}
		]).run();
	});

	it('lists the largest messages first', async () => {
		const list = await storageService.topEmails(c, accountRow.accountId, 10);
		expect(list.length).toBe(2);
		expect(list[0].emailId).toBe(bigMail.emailId);
		expect(list[0].bytes).toBe(5 * 1024 * 1024);
		expect(list[0].bytesText).toContain('MB');
	});

	it('cleans only attachment mails when asked', async () => {
		const cleaned = await storageService.cleanup(c, {accountId: accountRow.accountId, mode: 'all', onlyAttachments: 1});
		expect(cleaned).toBe(2);

		const left = await orm(c).select().from(emailTable).all();
		const deleted = left.filter(row => row.isDel === 1).map(row => row.emailId);
		expect(deleted).toContain(bigMail.emailId);
		expect(deleted).toContain(smallMail.emailId);
		expect(deleted).not.toContain(oldMail.emailId);
	});

	it('cleans unused attachment objects regardless of storage type', async () => {
		const {attConst} = await import('../src/const/entity-const');
		const {default: attService} = await import('../src/service/att-service');

		await orm(c).insert(att).values({
			emailId: 0, accountId: accountRow.accountId, userId: accountRow.userId,
			key: 'orphan-key-1', filename: 'orphan.bin', size: 100, mimeType: 'application/octet-stream',
			type: 0, status: attConst.status.UNUSED
		}).run();

		// 把创建时间改到 48 小时前
		await env.db.prepare('UPDATE attachments SET create_time = datetime(\'now\', \'-48 hours\') WHERE key = ?')
			.bind('orphan-key-1').run();

		const removed = await attService.cleanUnused(c, 24);
		expect(removed).toBeGreaterThanOrEqual(1);

		const left = await env.db.prepare('SELECT att_id FROM attachments WHERE key = ?').bind('orphan-key-1').all();
		expect((left.results || []).length).toBe(0);
	});

	it('deletes a single message by id', async () => {
		const num = await storageService.cleanup(c, {accountId: accountRow.accountId, emailIds: [oldMail.emailId]});
		expect(num).toBe(1);
		const row = await orm(c).select().from(emailTable).where(eq(emailTable.emailId, oldMail.emailId)).get();
		expect(row.isDel).toBe(1);
	});
});
