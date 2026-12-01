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
