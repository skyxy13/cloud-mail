import { env } from 'cloudflare:test';
import { describe, it, expect, beforeAll } from 'vitest';
import { dbInit } from '../src/init/init';
import orm from '../src/entity/orm';
import emailTable from '../src/entity/email';
import account from '../src/entity/account';
import user from '../src/entity/user';
import dashboardService from '../src/service/dashboard-service';
import dayjs from 'dayjs';

function makeContext() {
	const store = new Map();
	return {
		env,
		req: { param: () => env.jwt_secret, header: () => undefined, text: async () => '' },
		text: (v) => new Response(v), json: (v) => new Response(JSON.stringify(v)),
		get: (k) => store.get(k), set: (k, v) => store.set(k, v)
	};
}

describe('dashboard summary', () => {
	beforeAll(async () => {
		const c = makeContext();
		await dbInit.init(c);

		const userRow = await orm(c).insert(user).values({ email: 'dash-user@example.com', password: 'x', salt: 's', type: 1 }).returning().get();
		const accountRow = await orm(c).insert(account).values({
			email: 'dash-box@example.com', name: 'box', userId: userRow.userId, status: 0, allReceive: 0, sort: 0, isDel: 0
		}).returning().get();

		const now = dayjs().format('YYYY-MM-DD HH:mm:ss');
		const rows = [
			{status: 2, provider: 'dash-resend'},
			{status: 2, provider: 'dash-resend'},
			{status: 1, provider: 'dash-sendflare'},
			{status: 3, provider: 'dash-sendflare'},
			{status: 8, provider: 'dash-resend'}
		].map(item => ({
			sendEmail: accountRow.email, name: 'box', accountId: accountRow.accountId, userId: userRow.userId,
			subject: 'dash', text: 'x', content: '<p>x</p>', recipient: '[]', cc: '[]', bcc: '[]',
			type: 1, status: item.status, provider: item.provider, isDel: 0, createTime: now
		}));

		// 一条条插入，避免触发 D1 的 SQL 变量上限
		for (const row of rows) {
			await orm(c).insert(emailTable).values(row).run();
		}
	});

	it('aggregates totals, rates, providers and daily series', async () => {
		const data = await dashboardService.summary(makeContext(), 30);

		// 同一个库里有其它用例造的邮件，这里只断言自己插入的部分
		expect(data.total).toBeGreaterThanOrEqual(5);
		expect(data.status.delivered).toBeGreaterThanOrEqual(2);
		expect(data.status.bounced).toBeGreaterThanOrEqual(1);
		expect(data.status.failed).toBeGreaterThanOrEqual(1);
		expect(typeof data.rates.delivered).toBe('number');

		const providers = Object.fromEntries(data.providers.map(item => [item.provider, item.num]));
		expect(providers['dash-resend']).toBe(3);
		expect(providers['dash-sendflare']).toBe(2);

		// 每日趋势固定 14 天，最后一天包含今天的统计
		expect(data.daily.length).toBe(14);
		const today = data.daily[data.daily.length - 1];
		expect(today.total).toBeGreaterThanOrEqual(5);
		expect(today.delivered).toBeGreaterThanOrEqual(2);
		expect(typeof data.queue.pending).toBe('number');
	});
});
