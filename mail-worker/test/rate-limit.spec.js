import { env } from 'cloudflare:test';
import { describe, it, expect, beforeAll } from 'vitest';
import { dbInit } from '../src/init/init';
import rateLimitService from '../src/service/rate-limit-service';

function makeContext(extraEnv = {}) {
	const store = new Map();
	return {
		env: {...env, ...extraEnv},
		req: { param: () => env.jwt_secret, header: () => undefined, text: async () => '' },
		text: (v) => new Response(v), json: (v) => new Response(JSON.stringify(v)),
		get: (k) => store.get(k), set: (k, v) => store.set(k, v)
	};
}

describe('rate limit', () => {
	beforeAll(async () => {
		await dbInit.init(makeContext());
	});

	it('blocks after the limit within one window', async () => {
		const c = makeContext();
		const identity = 'user-' + Date.now();
		for (let i = 0; i < 3; i++) {
			const r = await rateLimitService.hit(c, 'test', identity, 3, 60);
			expect(r.ok).toBe(true);
		}
		const blocked = await rateLimitService.hit(c, 'test', identity, 3, 60);
		expect(blocked.ok).toBe(false);
		expect(blocked.retryAfter).toBeGreaterThan(0);
	});

	it('identities are isolated and 0 disables the limit', async () => {
		const c = makeContext();
		const a = 'iso-a-' + Date.now();
		const b = 'iso-b-' + Date.now();
		expect((await rateLimitService.hit(c, 'test', a, 1, 60)).ok).toBe(true);
		expect((await rateLimitService.hit(c, 'test', a, 1, 60)).ok).toBe(false);
		// 另一个身份不受影响
		expect((await rateLimitService.hit(c, 'test', b, 1, 60)).ok).toBe(true);
		// 限制为 0 表示关闭
		expect((await rateLimitService.hit(c, 'test', a, 0, 60)).ok).toBe(true);
	});

	it('check() throws a 429 BizError when exceeded', async () => {
		const c = makeContext();
		const identity = 'throw-' + Date.now();
		await rateLimitService.check(c, 'test', identity, 1, 60);
		await expect(rateLimitService.check(c, 'test', identity, 1, 60)).rejects.toThrow(/Too many requests|操作过于频繁/);
	});

	it('滑动窗口：当前窗口打满后仍然限制，且能返回重试秒数', async () => {
		const c = makeContext();
		const identity = 'slide-' + Date.now();

		for (let i = 0; i < 3; i++) {
			const r = await rateLimitService.hitSliding(c, 'slide', identity, 3, 60);
			expect(r.ok).toBe(true);
		}

		const blocked = await rateLimitService.hitSliding(c, 'slide', identity, 3, 60);
		expect(blocked.ok).toBe(false);
		expect(blocked.retryAfter).toBeGreaterThan(0);
		expect(blocked.retryAfter).toBeLessThanOrEqual(60);
	});

	it('reads limits from env vars', async () => {
		const c = makeContext({ send_rate_limit: '5', add_account_rate_limit: '2' });
		expect(rateLimitService.limit(c, 'send_rate_limit', 30)).toBe(5);
		expect(rateLimitService.limit(c, 'add_account_rate_limit', 10)).toBe(2);
		// 非法值回退到默认
		const bad = makeContext({ send_rate_limit: 'abc' });
		expect(rateLimitService.limit(bad, 'send_rate_limit', 30)).toBe(30);
	});
});
