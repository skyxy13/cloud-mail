import { env } from 'cloudflare:test';
import { describe, it, expect, beforeAll } from 'vitest';
import { dbInit } from '../src/init/init';
import totpUtils from '../src/utils/totp-utils';
import authService from '../src/service/auth-service';
import loginService from '../src/service/login-service';
import userService from '../src/service/user-service';
import KvConst from '../src/const/kv-const';

function makeContext(store = new Map(), headers = {}) {
	return {
		env,
		req: {
			param: () => env.jwt_secret,
			header: (name) => headers[String(name).toLowerCase()],
			text: async () => ''
		},
		text: (v) => new Response(v), json: (v) => new Response(JSON.stringify(v)),
		get: (k) => store.get(k), set: (k, v) => store.set(k, v)
	};
}

describe('totp + sessions', () => {
	beforeAll(async () => {
		await dbInit.init(makeContext());
	});

	it('verifies a generated code and rejects a wrong one', async () => {
		const secret = totpUtils.generateSecret();
		const keyBytes = totpUtils.base32Decode(secret);
		const counter = Math.floor(Date.now() / 1000 / 30);
		const code = await totpUtils.hotp(keyBytes, counter);

		expect(await totpUtils.verify(secret, code)).toBe(true);
		expect(await totpUtils.verify(secret, '000000')).toBe(false);
		expect(await totpUtils.verify(secret, 'abc')).toBe(false);
		// 时间窗容错：上一个窗口的码也接受
		const previous = await totpUtils.hotp(keyBytes, counter - 1);
		expect(await totpUtils.verify(secret, previous)).toBe(true);
		// 太旧的码不接受
		const stale = await totpUtils.hotp(keyBytes, counter - 10);
		expect(await totpUtils.verify(secret, stale)).toBe(false);
	});

	it('enables totp, requires the code on login, and disables with password', async () => {
		const c = makeContext();
		const email = 'totp-user@example.com';
		await userService.add(c, {email, type: 1, password: 'secret123'});
		const userRow = await userService.selectByEmail(c, email);

		const setup = await authService.setupTotp(c, userRow.userId);
		expect(setup.secret.length).toBeGreaterThan(10);
		expect(setup.otpauth.startsWith('otpauth://totp/')).toBe(true);

		const keyBytes = totpUtils.base32Decode(setup.secret);
		const code = await totpUtils.hotp(keyBytes, Math.floor(Date.now() / 1000 / 30));

		// 错误验证码不能启用
		await expect(authService.enableTotp(c, {secret: setup.secret, code: '000000'}, userRow.userId)).rejects.toThrow();
		await authService.enableTotp(c, {secret: setup.secret, code}, userRow.userId);

		const status = await authService.totpStatus(c, userRow.userId);
		expect(status.enabled).toBe(true);

		// 登录：不带验证码 -> needTotp
		const needTotp = await loginService.login(c, {email, password: 'secret123'});
		expect(needTotp.needTotp).toBe(true);

		// 错误验证码登录失败
		await expect(loginService.login(c, {email, password: 'secret123', totpCode: '000000'}))
			.rejects.toThrow(/验证码|verification code/);

		// 正确验证码可以登录
		const codeNow = await totpUtils.hotp(keyBytes, Math.floor(Date.now() / 1000 / 30));
		const result = await loginService.login(c, {email, password: 'secret123', totpCode: codeNow});
		expect(typeof result.token).toBe('string');
		expect(result.token.split('.').length).toBe(3);

		// 关闭需要密码或验证码
		await expect(authService.disableTotp(c, {password: 'wrong'}, userRow.userId)).rejects.toThrow();
		await authService.disableTotp(c, {password: 'secret123'}, userRow.userId);
		expect((await authService.totpStatus(c, userRow.userId)).enabled).toBe(false);
	});

	it('lists sessions and kicks others', async () => {
		const store = new Map();
		const c = makeContext(store);
		const email = 'session-user@example.com';
		await userService.add(c, {email, type: 1, password: 'secret123'});

		const first = await loginService.login(c, {email, password: 'secret123'});
		const second = await loginService.login(c, {email, password: 'secret123'});
		expect(first.token).not.toBe(second.token);

		const userRow = await userService.selectByEmail(c, email);
		const all = await authService.sessionList(c, userRow.userId);
		expect(all.length).toBe(2);

		// 只有一个会话被标为 current（这里没带 token 头，所以都不是 current）
		expect(all.filter(item => item.current).length).toBeLessThanOrEqual(1);

		await authService.kickSession(c, userRow.userId, all[0].token);
		expect((await authService.sessionList(c, userRow.userId)).length).toBe(1);

		// kick-others：当前请求不带 token，会把所有会话踢掉
		await authService.kickOthers(c, userRow.userId);
		expect((await authService.sessionList(c, userRow.userId)).length).toBe(0);
	});
});
