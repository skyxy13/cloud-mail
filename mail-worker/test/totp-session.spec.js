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

	it('记录设备信息、登录时间与最近活动，并给老会话补设备', async () => {
		const store = new Map();
		const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
		const c = makeContext(store, {'user-agent': ua, 'cf-connecting-ip': '203.0.113.7'});

		const email = 'device-user@example.com';
		await userService.add(c, {email, type: 1, password: 'secret123'});
		const result = await loginService.login(c, {email, password: 'secret123'});
		expect(typeof result.token).toBe('string');

		const userRow = await userService.selectByEmail(c, email);
		const sessions = await authService.sessionList(c, userRow.userId);
		expect(sessions.length).toBe(1);
		expect(sessions[0].browser).toContain('Chrome');
		expect(sessions[0].os).toContain('Windows');
		expect(sessions[0].ip).toBe('203.0.113.7');
		expect(sessions[0].loginTime).toMatch(/^\d{4}-\d{2}-\d{2}T/);
		expect(sessions[0].lastActive).toMatch(/^\d{4}-\d{2}-\d{2}T/);

		// 老会话：手动抹掉设备信息，sessionList 不再返回误导性的统一登录时间
		const authInfo = await env.kv.get(KvConst.AUTH_INFO + userRow.userId, {type: 'json'});
		const token = authInfo.tokens[0];
		authInfo.sessions = {};
		await env.kv.put(KvConst.AUTH_INFO + userRow.userId, JSON.stringify(authInfo));
		const legacy = await authService.sessionList(c, userRow.userId);
		expect(legacy[0].browser).toBe('');
		expect(legacy[0].loginTime).toBe('');
	});

	it('enableTotp 返回值包含 10 个恢复码（前端展示用）', async () => {
		const c = makeContext();
		const email = 'enable-return@example.com';
		await userService.add(c, {email, type: 1, password: 'secret123'});
		const userRow = await userService.selectByEmail(c, email);

		const setup = await authService.setupTotp(c, userRow.userId);
		const keyBytes = totpUtils.base32Decode(setup.secret);
		const code = await totpUtils.hotp(keyBytes, Math.floor(Date.now() / 1000 / 30));
		const result = await authService.enableTotp(c, {secret: setup.secret, code}, userRow.userId);

		expect(Array.isArray(result.recoveryCodes)).toBe(true);
		expect(result.recoveryCodes.length).toBe(10);
		expect(result.recoveryCodes.every(item => /^[0-9a-f]{10}$/.test(item))).toBe(true);
	});

	it('生成恢复码并可用其中一个登录（用后失效）', async () => {
		const c = makeContext();
		const email = 'recovery-user@example.com';
		await userService.add(c, {email, type: 1, password: 'secret123'});
		const userRow = await userService.selectByEmail(c, email);

		const setup = await authService.setupTotp(c, userRow.userId);
		const keyBytes = totpUtils.base32Decode(setup.secret);
		const code = await totpUtils.hotp(keyBytes, Math.floor(Date.now() / 1000 / 30));

		const enabled = await authService.enableTotp(c, {secret: setup.secret, code}, userRow.userId);
		expect(enabled.recoveryCodes.length).toBe(10);
		expect((await authService.totpStatus(c, userRow.userId)).recoveryCodesLeft).toBe(10);

		// 用恢复码登录
		const recovery = enabled.recoveryCodes[0];
		const result = await loginService.login(c, {email, password: 'secret123', totpCode: recovery});
		expect(typeof result.token).toBe('string');
		expect((await authService.totpStatus(c, userRow.userId)).recoveryCodesLeft).toBe(9);

		// 同一个恢复码不能再用
		await expect(loginService.login(c, {email, password: 'secret123', totpCode: recovery}))
			.rejects.toThrow(/验证码|verification code/);

		// 重新生成需要密码
		await expect(authService.regenerateRecovery(c, {password: 'wrong'}, userRow.userId)).rejects.toThrow();
		const regenerated = await authService.regenerateRecovery(c, {password: 'secret123'}, userRow.userId);
		expect(regenerated.recoveryCodes.length).toBe(10);
	});

	it('连续密码错误会锁定账号', async () => {
		const c = makeContext();
		const email = 'lock-user@example.com';
		await userService.add(c, {email, type: 1, password: 'secret123'});

		for (let i = 0; i < 5; i++) {
			await expect(loginService.login(c, {email, password: 'bad-' + i})).rejects.toThrow();
		}

		// 第 6 次即使密码正确也要被锁
		await expect(loginService.login(c, {email, password: 'secret123'}))
			.rejects.toThrow(/次数过多|too many/i);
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
