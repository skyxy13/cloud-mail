import { env } from 'cloudflare:test';
import { describe, it, expect, beforeAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { dbInit } from '../src/init/init';
import orm from '../src/entity/orm';
import sendTask from '../src/entity/send-task';
import sendTaskService from '../src/service/send-task-service';

function makeContext() {
	const store = new Map();
	return {
		env,
		req: { param: () => env.jwt_secret, header: () => undefined, text: async () => '' },
		text: (v) => new Response(v), json: (v) => new Response(JSON.stringify(v)),
		get: (k) => store.get(k), set: (k, v) => store.set(k, v)
	};
}

const past = () => new Date(Date.now() - 60 * 1000).toISOString().slice(0, 19).replace('T', ' ');

describe('send task queue', () => {
	beforeAll(async () => {
		await dbInit.init(makeContext());
	});

	it('站外发信失败时自动入队，并抛出服务商错误（回归 saveParams undefined）', async () => {
		const c = makeContext();
		const {default: settingService} = await import('../src/service/setting-service');
		const {default: setting} = await import('../src/entity/setting');
		const {default: account} = await import('../src/entity/account');
		const {default: user} = await import('../src/entity/user');
		const {default: role} = await import('../src/entity/role');
		const {default: emailService} = await import('../src/service/email-service');

		await orm(c).update(setting).set({
			sendProviders: JSON.stringify({'example.com': {provider: 'resend', token: 're_invalid'}})
		}).run();
		await settingService.refresh(c);
		await orm(c).update(role).set({sendType: 'count', sendCount: 1000}).where(eq(role.roleId, 1)).run();

		const userRow = await orm(c).insert(user).values({email: 'fail-user@example.com', password: 'x', salt: 's', type: 1}).returning().get();
		const accountRow = await orm(c).insert(account).values({
			email: 'fail-box@example.com', name: 'box', userId: userRow.userId, status: 0, allReceive: 0, sort: 0, isDel: 0
		}).returning().get();

		globalThis.fetch = async () => new Response(JSON.stringify({message: 'invalid api key'}), {
			status: 401, headers: {'content-type': 'application/json'}
		});

		let error = null;
		try {
			await emailService.send(c, {
				accountId: accountRow.accountId, name: 'box',
				receiveEmail: ['someone@outside-test.com'], ccEmail: [], bccEmail: [],
				subject: '失败入队', content: '<p>x</p>', text: 'x',
				manyType: 'together', attachments: []
			}, userRow.userId);
		} catch (e) {
			error = e;
		}

		expect(String(error?.message || '')).not.toContain('saveParams');
		expect(error).toBeTruthy();

		const rows = await orm(c).select().from(sendTask).all();
		const mine = rows.filter(row => String(row.payload).includes('失败入队'));
		expect(mine.length).toBe(1);
		expect(Number(mine[0].status)).toBe(0);
	});

	it('enqueues a task and exposes the next due time', async () => {
		const c = makeContext();
		const row = await sendTaskService.enqueue(c, {
			userId: 5,
			accountId: 1,
			params: { receiveEmail: ['a@outside-test.com'], subject: 'queued', content: '<p>x</p>', text: 'x' },
			error: 'provider timeout'
		});

		expect(row).toBeTruthy();
		expect(row.status).toBe(0);
		const next = await sendTaskService.nextDueTime(c);
		expect(next).toBeTruthy();
	});

	it('refuses to queue base64 attachments', async () => {
		const c = makeContext();
		const row = await sendTaskService.enqueue(c, {
			userId: 5, accountId: 1,
			params: { receiveEmail: ['a@outside-test.com'], subject: 'base64', content: 'x', attachments: [{filename: 'a.txt', content: 'QUJD'}] },
			error: 'boom'
		});
		expect(row).toBeNull();
	});

	it('大群发分批评测：成功一批后失败计数清零', async () => {
		const c = makeContext();
		const {default: settingService} = await import('../src/service/setting-service');
		const {default: setting} = await import('../src/entity/setting');
		const {default: account} = await import('../src/entity/account');
		const {default: user} = await import('../src/entity/user');
		const {default: role} = await import('../src/entity/role');

		await orm(c).update(setting).set({
			sendProviders: JSON.stringify({'example.com': {provider: 'resend', token: 're_ok'}})
		}).run();
		await settingService.refresh(c);
		await orm(c).update(role).set({sendType: 'count', sendCount: 1000}).where(eq(role.roleId, 1)).run();

		const userRow = await orm(c).insert(user).values({email: 'bulk-user@example.com', password: 'x', salt: 's', type: 1}).returning().get();
		const accountRow = await orm(c).insert(account).values({
			email: 'bulk-box@example.com', name: 'box', userId: userRow.userId, status: 0, allReceive: 0, sort: 0, isDel: 0
		}).returning().get();

		const recipients = Array.from({length: 25}, (_, i) => 'b' + i + '@outside-test.com');
		const row = await sendTaskService.enqueueBulk(c, {
			userId: userRow.userId,
			accountId: accountRow.accountId,
			params: {receiveEmail: recipients, subject: '批量推进', content: '<p>x</p>', text: 'x'}
		});

		// 手动把 attempts 设成 2，再让这一批成功
		await orm(c).update(sendTask).set({attempts: 2, nextTime: past()}).where(eq(sendTask.taskId, row.taskId)).run();
		globalThis.fetch = async () => new Response(JSON.stringify({id: 'ok-1'}), {status: 200, headers: {'content-type': 'application/json'}});

		await sendTaskService.runDue(c);
		const updated = await orm(c).select().from(sendTask).where(eq(sendTask.taskId, row.taskId)).get();
		expect(Number(updated.status)).toBe(0);   // 还有剩余收件人，继续排队
		expect(Number(updated.attempts)).toBe(0); // 成功一批后清零
		const payload = JSON.parse(updated.payload);
		expect(payload.receiveEmail.length).toBe(5);
		expect(payload.sent).toBe(20);
	});

	it('retries, backs off, then marks the task failed after max attempts', async () => {
		const c = makeContext();
		const row = await sendTaskService.enqueue(c, {
			userId: 5, accountId: 999999,
			params: { receiveEmail: ['b@outside-test.com'], subject: 'will fail', content: '<p>y</p>', text: 'y' },
			error: 'first failure'
		});
		// 立刻到期
		await orm(c).update(sendTask).set({ nextTime: past() }).where(eq(sendTask.taskId, row.taskId)).run();

		await sendTaskService.runDue(c);
		let updated = await orm(c).select().from(sendTask).where(eq(sendTask.taskId, row.taskId)).get();
		expect(updated.status).toBe(0);
		expect(updated.attempts).toBe(1);
		expect(updated.error.length).toBeGreaterThan(0);

		// 调到第 3 次失败 -> 置为失败
		await orm(c).update(sendTask).set({ attempts: 2, nextTime: past() }).where(eq(sendTask.taskId, row.taskId)).run();
		await sendTaskService.runDue(c);
		updated = await orm(c).select().from(sendTask).where(eq(sendTask.taskId, row.taskId)).get();
		expect(updated.attempts).toBe(3);
		expect(updated.status).toBe(3);
	});
});
