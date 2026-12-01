import { env } from 'cloudflare:test';
import { describe, it, expect, beforeAll } from 'vitest';
import { dbInit } from '../src/init/init';
import alertService from '../src/service/alert-service';
import settingService from '../src/service/setting-service';

function makeContext(extraEnv = {}) {
	const store = new Map();
	return {
		env: {...env, ...extraEnv},
		req: { param: () => env.jwt_secret, header: () => undefined, text: async () => '' },
		text: (v) => new Response(v), json: (v) => new Response(JSON.stringify(v)),
		get: (k) => store.get(k), set: (k, v) => store.set(k, v)
	};
}

describe('alert service', () => {
	beforeAll(async () => {
		await dbInit.init(makeContext());
	});

	it('normalizes config and stays quiet when disabled', async () => {
		const c = makeContext();
		await settingService.set(c, {alertConfig: {enabled: 0, deliveredRateBelow: 0}, alertWebhook: ''});
		const alerts = await alertService.evaluate(c);
		expect(alerts).toEqual([]);
	});

	it('fires a webhook once and respects the cooldown', async () => {
		const c = makeContext();
		// 阈值设成必然触发（投递率低于 100，且没有收件记录时 total=0 不触发）
		await settingService.set(c, {
			alertConfig: {enabled: 1, deliveredRateBelow: 100, cooldownMinutes: 60},
			alertWebhook: 'https://alerts.example.com/hook'
		});

		// 造一封已发送但未投递的记录，让 total>=1 且投递率 0
		const {default: orm} = await import('../src/entity/orm');
		const {default: emailTable} = await import('../src/entity/email');
		const {default: account} = await import('../src/entity/account');
		const {default: user} = await import('../src/entity/user');
		const userRow = await orm(c).insert(user).values({email: 'alert-user@example.com', password: 'x', salt: 's', type: 1}).returning().get();
		const accountRow = await orm(c).insert(account).values({
			email: 'alert-box@example.com', name: 'box', userId: userRow.userId, status: 0, allReceive: 0, sort: 0, isDel: 0
		}).returning().get();
		await orm(c).insert(emailTable).values({
			sendEmail: accountRow.email, name: 'box', accountId: accountRow.accountId, userId: userRow.userId,
			subject: 'alert', text: 'x', content: '<p>x</p>', recipient: '[]', cc: '[]', bcc: '[]',
			type: 1, status: 1, provider: 'resend', isDel: 0, createTime: new Date().toISOString().slice(0, 19).replace('T', ' ')
		}).run();

		const calls = [];
		globalThis.fetch = async (url, init) => {
			calls.push({url: String(url), body: init?.body});
			return new Response('ok', {status: 200});
		};

		const sent = await alertService.run(c);
		expect(sent).toBeGreaterThanOrEqual(1);
		expect(calls.length).toBeGreaterThanOrEqual(1);
		expect(JSON.parse(calls[0].body).source).toBe('cloud-mail');

		// 冷却期内不重复推送
		const second = await alertService.run(c);
		expect(second).toBe(0);
	});
});
