import { env } from 'cloudflare:test';
import { describe, it, expect, beforeAll } from 'vitest';
import { dbInit } from '../src/init/init';
import orm from '../src/entity/orm';
import { att } from '../src/entity/att';
import account from '../src/entity/account';
import user from '../src/entity/user';
import settingService from '../src/service/setting-service';
import storageService from '../src/service/storage-service';
import { eq } from 'drizzle-orm';
import emailService from '../src/service/email-service';

function makeContext() {
	const store = new Map();
	return {
		env,
		req: { param: () => env.jwt_secret, header: () => undefined, text: async () => '' },
		text: (value) => new Response(value),
		json: (value) => new Response(JSON.stringify(value)),
		get: (key) => store.get(key),
		set: (key, value) => store.set(key, value)
	};
}

const MB = 1024 * 1024;

describe('account storage limit', () => {
	beforeAll(async () => {
		await dbInit.init(makeContext());
	});

	it('defaults to 100MB and sums attachment bytes per account', async () => {
		const c = makeContext();
		const setting = await settingService.query(c);
		expect(setting.accountStorageLimit).toBe(100);
		expect(storageService.limitBytes(setting)).toBe(100 * MB);

		const inserted = await orm(c).insert(user).values({
			email: 'storage@example.com', password: 'x', salt: 's', type: 1
		}).returning().get();
		const accountRow = await orm(c).insert(account).values({
			email: 'storage@example.com', name: 'storage', userId: inserted.userId,
			status: 0, allReceive: 0, sort: 0, isDel: 0
		}).returning().get();

		await orm(c).insert(att).values([
			{ userId: inserted.userId, accountId: accountRow.accountId, emailId: 1, key: 'attachments/a', filename: 'a.txt', size: 1 * MB },
			{ userId: inserted.userId, accountId: accountRow.accountId, emailId: 1, key: 'attachments/b', filename: 'b.txt', size: 2 * MB }
		]).run();

		expect(await storageService.usedBytes(c, accountRow.accountId)).toBe(3 * MB);

		// 已用 3MB，再加 98MB 就超过 100MB
		await expect(storageService.checkSpace(c, setting, accountRow.accountId, 98 * MB))
			.rejects.toThrow(/storage is full|容量不足/);
		// 再加 97MB 正好 100MB，允许
		await expect(storageService.checkSpace(c, setting, accountRow.accountId, 97 * MB)).resolves.toBeUndefined();

		const stat = await storageService.stat(c, setting, accountRow.accountId, inserted.userId);
		expect(stat).toMatchObject({ usedBytes: 3 * MB, limitBytes: 100 * MB, unlimited: false });
		expect(stat.percent).toBe(3);

		// 0 表示不限
		const unlimited = { ...setting, accountStorageLimit: 0 };
		expect(storageService.limitBytes(unlimited)).toBe(0);
		await expect(storageService.checkSpace(c, unlimited, accountRow.accountId, 500 * MB)).resolves.toBeUndefined();
	});

	it('sends a mail through emailService with attachments (smoke test for storage guard)', async () => {
		const c = makeContext();
		// 用管理员账号发信，绕开角色发件限制（与管理端真实行为一致）
		let userRow = await orm(c).select().from(user).where(eq(user.email, env.admin)).get();
		if (!userRow) {
			userRow = await orm(c).insert(user).values({ email: env.admin, password: 'x', salt: 's', type: 1 }).returning().get();
		}
		let accountRow = await orm(c).select().from(account).where(eq(account.userId, userRow.userId)).get();
		if (!accountRow) {
			accountRow = await orm(c).insert(account).values({
				email: 'smoke@example.com', name: 'smoke', userId: userRow.userId, status: 0, allReceive: 0, sort: 0, isDel: 0
			}).returning().get();
		}

		const rows = await emailService.send(c, {
			accountId: accountRow.accountId,
			name: 'storage',
			receiveEmail: ['someone@example2.com'],
			ccEmail: [],
			bccEmail: [],
			subject: 'storage smoke',
			content: '<p>hi</p>',
			text: 'hi',
			manyType: 'together',
			attachments: [{filename: 'a.txt', content: Buffer.from('hello').toString('base64'), type: 'text/plain'}]
		}, userRow.userId);

		const list = Array.isArray(rows) ? rows : [rows];
		expect(list.length).toBeGreaterThan(0);
		expect(list[0].subject).toBe('storage smoke');
	});

	it('rejects another user reading the usage', async () => {
		const c = makeContext();
		const setting = await settingService.query(c);
		const accountRow = await orm(c).select().from(account).where(undefined).get();
		await expect(storageService.stat(c, setting, accountRow.accountId, 999999))
			.rejects.toThrow();
	});
});
