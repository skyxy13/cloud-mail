import { env } from 'cloudflare:test';
import { describe, it, expect, beforeAll } from 'vitest';
import { dbInit } from '../src/init/init';
import auditService from '../src/service/audit-service';
import regKeyService from '../src/service/reg-key-service';

function makeContext(user = {userId: 1, email: 'admin@example.com'}) {
	const store = new Map();
	store.set('user', user);
	return {
		env,
		req: { param: () => env.jwt_secret, header: (name) => (String(name).toLowerCase() === 'cf-connecting-ip' ? '1.2.3.4' : undefined), text: async () => '' },
		text: (v) => new Response(v), json: (v) => new Response(JSON.stringify(v)),
		get: (k) => store.get(k), set: (k, v) => store.set(k, v)
	};
}

describe('audit log', () => {
	beforeAll(async () => {
		await dbInit.init(makeContext());
	});

	it('writes and paginates logs', async () => {
		const c = makeContext();
		await auditService.log(c, 'setting:set', '', {keys: ['title']});
		await auditService.log(c, 'role:add', '测试角色', {roleId: 9});

		const list = await auditService.list(c, {size: 10});
		expect(list.length).toBeGreaterThanOrEqual(2);
		expect(list[0].email).toBe('admin@example.com');
		expect(list[0].ip).toBe('1.2.3.4');

		// 按 action 前缀过滤
		const filtered = await auditService.list(c, {size: 10, action: 'role:'});
		expect(filtered.every(row => row.action.startsWith('role:'))).toBe(true);

		// 游标分页
		const first = await auditService.list(c, {size: 1});
		const next = await auditService.list(c, {size: 1, auditId: first[0].auditId});
		expect(next[0].auditId).toBeLessThan(first[0].auditId);
	});

	it('records regkey creation automatically', async () => {
		const c = makeContext();
		const code = 'AUDIT' + Math.floor(Math.random() * 100000);
		await regKeyService.add(c, {code, roleId: 1, count: 1, expireTime: '2030-01-01 00:00:00'}, 1);
		const logs = await auditService.list(c, {size: 10, action: 'regkey:'});
		expect(logs.some(item => item.target === code)).toBe(true);
	});

	it('记录显式传入的操作人（登录阶段还没有 c.get user）', async () => {
		const c = makeContext({});
		await auditService.log(c, 'login:success', 'someone@example.com', {device: 'Chrome'}, {userId: 42, email: 'someone@example.com'});

		const rows = await auditService.list(c, {size: 5, action: 'login:'});
		expect(rows[0].userId).toBe(42);
		expect(rows[0].email).toBe('someone@example.com');
	});

	it('never throws when logging fails', async () => {
		const broken = {...makeContext(), env: {}};
		await expect(auditService.log(broken, 'x:y', 'z')).resolves.toBeUndefined();
	});
});
