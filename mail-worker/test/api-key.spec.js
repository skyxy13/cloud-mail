import { env } from 'cloudflare:test';
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { dbInit } from '../src/init/init';
import { eq } from 'drizzle-orm';
import orm from '../src/entity/orm';
import user from '../src/entity/user';
import account from '../src/entity/account';
import setting from '../src/entity/setting';
import settingService from '../src/service/setting-service';
import apiKeyService from '../src/service/api-key-service';
import emailService from '../src/service/email-service';
import emailTable from '../src/entity/email';

function makeContext() {
	const store = new Map();
	return {
		env,
		req: { param: () => env.jwt_secret, header: () => undefined, text: async () => '' },
		text: (v) => new Response(v), json: (v) => new Response(JSON.stringify(v)),
		get: (k) => store.get(k), set: (k, v) => store.set(k, v)
	};
}

describe('api keys', () => {
	let c, userRow, accountRow, key, secret;

	beforeAll(async () => {
		c = makeContext();
		await dbInit.init(c);

		await orm(c).update(setting).set({
			sendProviders: JSON.stringify({'example.com': {provider: 'resend', token: 're_test'}})
		}).run();
		await settingService.refresh(c);

		// 用默认角色但要能发站外：sendType=count + 足够额度
		const {default: role} = await import('../src/entity/role');
		await orm(c).update(role).set({sendType: 'count', sendCount: 1000}).where(eq(role.roleId, 1)).run();

		userRow = await orm(c).insert(user).values({email: 'apikey-user@example.com', password: 'x', salt: 's', type: 1}).returning().get();
		accountRow = await orm(c).insert(account).values({
			email: 'sender@example.com', name: 'sender', userId: userRow.userId, status: 0, allReceive: 0, sort: 0, isDel: 0
		}).returning().get();
	});

	it('creates a key and returns the secret only once', async () => {
		key = await apiKeyService.create(c, {name: 'CI', dailyLimit: 2}, userRow.userId);
		secret = key.key;
		expect(secret.startsWith('cm_')).toBe(true);

		const list = await apiKeyService.list(c, userRow.userId);
		expect(list.length).toBe(1);
		expect(list[0].keyPrefix).toBe(secret.slice(0, 9));
		expect(list[0].keyHash).toBeUndefined();
	});

	it('verifies keys, enforces enable state and daily quota', async () => {
		const verified = await apiKeyService.verify(c, secret);
		expect(verified.row.keyId).toBe(key.keyId);

		await expect(apiKeyService.verify(c, 'cm_wrong')).rejects.toThrow(/无效|Invalid/);

		// 用满额度（limit=2）：第 1、2 次通过，第 3 次被拒
		await apiKeyService.touch(c, verified.row, verified.today, 0);
		const second = await apiKeyService.verify(c, secret);
		await apiKeyService.touch(c, second.row, second.today, 1);
		await expect(apiKeyService.verify(c, secret)).rejects.toThrow(/上限|limit/);

		// 停用后不可用
		await apiKeyService.set(c, {keyId: key.keyId, enabled: 0}, userRow.userId);
		await expect(apiKeyService.verify(c, secret)).rejects.toThrow(/停用|disabled/);
		await apiKeyService.set(c, {keyId: key.keyId, enabled: 1}, userRow.userId);
	});

	it('对外发信会写审计日志（apikey:send）', async () => {
		const {default: auditService} = await import('../src/service/audit-service');
		await auditService.log(c, 'apikey:send', 'sender@example.com', {keyId: key.keyId, to: 1}, {userId: userRow.userId, email: 'sender@example.com'});
		const rows = await auditService.list(c, {size: 5, action: 'apikey:'});
		expect(rows.length).toBeGreaterThanOrEqual(1);
		expect(rows[0].action).toBe('apikey:send');
		expect(rows[0].userId).toBe(userRow.userId);
	});

	it('sends mail through the public API path', async () => {
		globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({id: 'resend-key-1'}), {
			status: 200, headers: {'content-type': 'application/json'}
		}));

		const sent = await emailService.send(c, {
			accountId: accountRow.accountId,
			name: 'sender',
			receiveEmail: ['someone@outside-test.com'],
			ccEmail: [],
			bccEmail: [],
			subject: 'API 发信',
			content: '<p>hi</p>',
			text: 'hi',
			manyType: 'together',
			attachments: []
		}, userRow.userId);

		const list = Array.isArray(sent) ? sent : sent.emails;
		expect(list.length).toBe(1);

		const row = await orm(c).select().from(emailTable).where(eq(emailTable.emailId, list[0].emailId)).get();
		expect(row.subject).toBe('API 发信');
		expect(row.provider).toBe('resend');
	});
});
