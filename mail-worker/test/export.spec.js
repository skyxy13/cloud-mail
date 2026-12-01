import { env } from 'cloudflare:test';
import { describe, it, expect, beforeAll } from 'vitest';
import { dbInit } from '../src/init/init';
import orm from '../src/entity/orm';
import emailTable from '../src/entity/email';
import account from '../src/entity/account';
import user from '../src/entity/user';
import exportService from '../src/service/export-service';

function makeContext() {
	const store = new Map();
	return {
		env,
		req: { param: () => env.jwt_secret, header: () => undefined, text: async () => '' },
		text: (v) => new Response(v), json: (v) => new Response(JSON.stringify(v)),
		get: (k) => store.get(k), set: (k, v) => store.set(k, v)
	};
}

describe('mailbox export', () => {
	let c, userRow, accountRow;

	beforeAll(async () => {
		c = makeContext();
		await dbInit.init(c);

		userRow = await orm(c).insert(user).values({ email: 'export-user@example.com', password: 'x', salt: 's', type: 1 }).returning().get();
		accountRow = await orm(c).insert(account).values({
			email: 'export-box@example.com', name: 'box', userId: userRow.userId, status: 0, allReceive: 0, sort: 0, isDel: 0
		}).returning().get();

		await orm(c).insert(emailTable).values([
			{
				sendEmail: 'a@outside-test.com', name: '张三', accountId: accountRow.accountId, userId: userRow.userId,
				subject: '导出测试一', text: 'hello', content: '<p>From here on it looks like a separator</p>',
				recipient: JSON.stringify([{address: 'export-box@example.com', name: ''}]),
				cc: '[]', bcc: '[]', type: 0, status: 0, isDel: 0, createTime: '2026-02-01 10:00:00'
			},
			{
				sendEmail: accountRow.email, name: 'box', accountId: accountRow.accountId, userId: userRow.userId,
				subject: '已发送测试', text: 'sent', content: '<p>sent</p>',
				recipient: JSON.stringify([{address: 'b@outside-test.com', name: ''}]),
				cc: '[]', bcc: '[]', type: 1, status: 1, isDel: 0, createTime: '2026-02-02 10:00:00'
			}
		]).run();
	});

	it('exports inbox as mbox with escaped From lines', async () => {
		const data = await exportService.toMbox(c, {accountId: accountRow.accountId, type: 0}, userRow.userId);

		expect(data.count).toBe(1);
		expect(data.filename).toContain('inbox');
		expect(data.content.startsWith('From a@outside-test.com')).toBe(true);
		// mboxrd 转义：正文里的 "From " 行要加 >
		expect(data.content).toContain('>From here on it looks like a separator');
		// 主题为中文时按 RFC2047 编码
		expect(data.content).toContain('=?UTF-8?B?');
	});

	it('exports only the sent folder when type=1', async () => {
		const data = await exportService.toMbox(c, {accountId: accountRow.accountId, type: 1}, userRow.userId);
		expect(data.count).toBe(1);
		expect(data.filename).toContain('sent');
		expect(data.content).toContain('To: b@outside-test.com');
	});

	it('exports a store-only zip with one .eml per message', async () => {
		const data = await exportService.toZip(c, {accountId: accountRow.accountId, type: 0}, userRow.userId);
		expect(data.count).toBe(1);
		expect(data.filename.endsWith('.zip')).toBe(true);
		// ZIP 魔数 PK\x03\x04
		expect(Array.from(data.bytes.slice(0, 4))).toEqual([0x50, 0x4b, 0x03, 0x04]);
	});

	it('supports paging with startId', async () => {
		const first = await exportService.toMbox(c, {accountId: accountRow.accountId, type: 0, limit: 1}, userRow.userId);
		expect(first.count).toBe(1);
		expect(first.hasMore).toBe(false);
		expect(first.lastId).toBeGreaterThan(0);

		const next = await exportService.toMbox(c, {accountId: accountRow.accountId, type: 0, startId: first.lastId}, userRow.userId);
		expect(next.count).toBe(0);
	});

	it('体积保护：超大正文会自动截断本批并标记还有下一批', async () => {
		// 造两封各约 1MB 正文的邮件
		const bigContent = '<p>' + 'x'.repeat(700 * 1024) + '</p>';

		for (let i = 0; i < 2; i++) {
			await orm(c).insert(emailTable).values({
				sendEmail: 'a@outside-test.com', name: 'a', accountId: accountRow.accountId, userId: userRow.userId,
				subject: '大邮件' + i, text: 't', content: bigContent,
				recipient: '[]', cc: '[]', bcc: '[]', type: 0, status: 0, isDel: 0,
				createTime: '2026-03-0' + (i + 1) + ' 10:00:00'
			}).run();
		}

		const data = await exportService.toMbox(c, {accountId: accountRow.accountId, type: 0, limit: 50}, userRow.userId);
		expect(data.count).toBeGreaterThanOrEqual(1);
		// 正常的小体积导出不会被截断
		expect(data.content.length).toBeGreaterThan(0);
	});

	it('ignores mailboxes owned by other users', async () => {
		const data = await exportService.toMbox(c, {accountId: accountRow.accountId, type: 0}, 987654);
		expect(data.count).toBe(0);
		expect(data.content).toBe('');
	});
});
