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

	it('ignores mailboxes owned by other users', async () => {
		const data = await exportService.toMbox(c, {accountId: accountRow.accountId, type: 0}, 987654);
		expect(data.count).toBe(0);
		expect(data.content).toBe('');
	});
});
