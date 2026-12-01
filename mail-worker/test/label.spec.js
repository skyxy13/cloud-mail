import { env } from 'cloudflare:test';
import { describe, it, expect, beforeAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { dbInit } from '../src/init/init';
import orm from '../src/entity/orm';
import emailTable from '../src/entity/email';
import account from '../src/entity/account';
import user from '../src/entity/user';
import labelService from '../src/service/label-service';
import emailService from '../src/service/email-service';

function makeContext() {
	const store = new Map();
	return {
		env,
		req: { param: () => env.jwt_secret, header: () => undefined, text: async () => '' },
		text: (v) => new Response(v), json: (v) => new Response(JSON.stringify(v)),
		get: (k) => store.get(k), set: (k, v) => store.set(k, v)
	};
}

describe('labels', () => {
	let c, userRow, accountRow, mailA, mailB;

	beforeAll(async () => {
		c = makeContext();
		await dbInit.init(c);

		userRow = await orm(c).insert(user).values({ email: 'label-user@example.com', password: 'x', salt: 's', type: 1 }).returning().get();
		accountRow = await orm(c).insert(account).values({
			email: 'label-box@example.com', name: 'label-box', userId: userRow.userId, status: 0, allReceive: 0, sort: 0, isDel: 0
		}).returning().get();

		mailA = await orm(c).insert(emailTable).values({
			sendEmail: 'someone@outside-test.com', name: 'a', accountId: accountRow.accountId, userId: userRow.userId,
			subject: '标签测试 A', text: 'a', content: '<p>a</p>', recipient: JSON.stringify([{address: 'label-box@example.com', name: ''}]),
			cc: '[]', bcc: '[]', type: 0, status: 0, isDel: 0, createTime: '2026-01-02 00:00:00'
		}).returning().get();

		mailB = await orm(c).insert(emailTable).values({
			sendEmail: 'someone@outside-test.com', name: 'b', accountId: accountRow.accountId, userId: userRow.userId,
			subject: '标签测试 B', text: 'b', content: '<p>b</p>', recipient: JSON.stringify([{address: 'label-box@example.com', name: ''}]),
			cc: '[]', bcc: '[]', type: 0, status: 0, isDel: 0, createTime: '2026-01-03 00:00:00'
		}).returning().get();
	});

	it('creates, renames and rejects duplicates', async () => {
		const label = await labelService.add(c, {name: '工作', color: '#409EFF'}, userRow.userId);
		expect(label.name).toBe('工作');

		await expect(labelService.add(c, {name: '工作'}, userRow.userId)).rejects.toThrow(/已存在|already exists/);

		const renamed = await labelService.set(c, {labelId: label.labelId, name: '重要'}, userRow.userId);
		expect(renamed.name).toBe('重要');
	});

	it('binds labels to mails and filters the list', async () => {
		const label = (await labelService.list(c, userRow.userId))[0];

		const bound = await labelService.bind(c, {labelId: label.labelId, emailIds: [mailA.emailId]}, userRow.userId);
		expect(bound).toBe(1);

		const withLabel = await emailService.list(c, {
			accountId: accountRow.accountId, type: 'receive', size: 20, labelId: label.labelId, full: 0
		}, userRow.userId);
		expect(withLabel.list.length).toBe(1);
		expect(withLabel.list[0].emailId).toBe(mailA.emailId);
		expect(withLabel.list[0].labels[0].name).toBe('重要');

		// 不带过滤条件时两封都在，且只有 A 有标签
		const all = await emailService.list(c, {accountId: accountRow.accountId, type: 'receive', size: 20, full: 0}, userRow.userId);
		expect(all.list.length).toBe(2);
		const map = Object.fromEntries(all.list.map(item => [item.emailId, item.labels]));
		expect(map[mailA.emailId].length).toBe(1);
		expect(map[mailB.emailId].length).toBe(0);

		// 解绑
		await labelService.unbind(c, {labelId: label.labelId, emailIds: [mailA.emailId]}, userRow.userId);
		const after = await emailService.list(c, {
			accountId: accountRow.accountId, type: 'receive', size: 20, labelId: label.labelId, full: 0
		}, userRow.userId);
		expect(after.list.length).toBe(0);
	});

	it('高级筛选：只看未读 / 只看有附件', async () => {
		// mailB 造一个附件，并把它设为未读
		const {att} = await import('../src/entity/att');
		await orm(c).insert(att).values({
			emailId: mailB.emailId, accountId: accountRow.accountId, userId: userRow.userId,
			key: 'filter-key', filename: 'a.txt', size: 10, mimeType: 'text/plain', type: 0, status: 0
		}).run();
		await orm(c).update(emailTable).set({unread: 0}).where(eq(emailTable.emailId, mailB.emailId)).run();
		await orm(c).update(emailTable).set({unread: 1}).where(eq(emailTable.emailId, mailA.emailId)).run();

		const withAtt = await emailService.list(c, {
			accountId: accountRow.accountId, type: 'receive', size: 20, full: 0, hasAttachment: 1
		}, userRow.userId);
		expect(withAtt.list.map(item => item.emailId)).toEqual([mailB.emailId]);

		const unread = await emailService.list(c, {
			accountId: accountRow.accountId, type: 'receive', size: 20, full: 0, unreadOnly: 1
		}, userRow.userId);
		expect(unread.list.map(item => item.emailId)).toEqual([mailB.emailId]);

		const all = await emailService.list(c, {
			accountId: accountRow.accountId, type: 'receive', size: 20, full: 0
		}, userRow.userId);
		expect(all.list.length).toBeGreaterThanOrEqual(2);
	});

	it('ignores mails owned by other users and deletes with relations', async () => {
		const label = (await labelService.list(c, userRow.userId))[0];
		// 别人的邮件 id 被过滤掉，不会绑定
		const bound = await labelService.bind(c, {labelId: label.labelId, emailIds: [mailB.emailId, 999999]}, userRow.userId);
		expect(bound).toBe(1);

		// 别人的标签不可操作
		await expect(labelService.bind(c, {labelId: label.labelId, emailIds: [mailB.emailId]}, 987654))
			.rejects.toThrow(/标签不存在|not found/);

		await labelService.delete(c, {labelId: label.labelId}, userRow.userId);
		expect((await labelService.list(c, userRow.userId)).length).toBe(0);
	});
});
