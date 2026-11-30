import { env } from 'cloudflare:test';
import { describe, it, expect, beforeAll } from 'vitest';
import { dbInit } from '../src/init/init';
import orm from '../src/entity/orm';
import setting from '../src/entity/setting';
import account from '../src/entity/account';
import user from '../src/entity/user';
import role from '../src/entity/role';
import { eq } from 'drizzle-orm';
import settingService from '../src/service/setting-service';
import domainService from '../src/service/domain-service';
import KvConst from '../src/const/kv-const';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';

dayjs.extend(utc);

// settingService.query 会把结果缓存到上下文里，每个用例用新上下文避免读到旧设置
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

describe('domain stat', () => {
	beforeAll(async () => {
		await dbInit.init(makeContext());
	});

	it('summarises configured and addable domains', async () => {
		const setup = makeContext();
		await orm(setup).update(setting).set({
			sendProviders: JSON.stringify({ 'example.com': { provider: 'resend', token: 're_test_token' } }),
			domainDailyQuota: JSON.stringify({ 'example.com': 100 })
		}).run();
		await settingService.refresh(setup);

		const inserted = await orm(setup).insert(user).values({
			email: 'domain-stat@example.com', password: 'x', salt: 's', type: 1
		}).returning().get();
		const userId = inserted.userId;
		await orm(setup).insert(account).values([
			{ email: 'domain-stat@example.com', name: 'domain-stat', userId, status: 0, allReceive: 0, sort: 0, isDel: 0 },
			{ email: 'alias@example2.com', name: 'alias', userId, status: 0, allReceive: 0, sort: 0, isDel: 0 }
		]).run();

		const date = dayjs.utc().format('YYYY-MM-DD');
		await env.kv.put(KvConst.DOMAIN_SEND_DAY_COUNT + 'example.com:' + date, '7');

		const stat = await domainService.stat(makeContext(), userId);
		const byDomain = Object.fromEntries(stat.domains.map(item => [item.domain, item]));

		expect(byDomain['example.com']).toMatchObject({
			configured: true,
			inConfig: true,
			provider: 'resend',
			providerName: 'Resend',
			dailyQuota: 100,
			usedToday: 7,
			accountCount: 1,
			addable: true
		});
		expect(byDomain['example2.com']).toMatchObject({
			configured: false,
			inConfig: true,
			accountCount: 1,
			addable: true
		});
		expect(stat.summary).toMatchObject({
			totalDomains: 2,
			configDomains: 2,
			configuredDomains: 1,
			unconfiguredDomains: 1,
			sentToday: 7,
			accounts: 2
		});
		expect(stat.providers).toEqual([{ provider: 'resend', name: 'Resend', domains: 1 }]);
	});

	it('ignores role mailbox limit for the admin account', async () => {
		const ctx = makeContext();
		// 管理员账号：邮箱数量远超角色上限，也应该允许继续添加
		const admin = await orm(ctx).insert(user).values({
			email: env.admin, password: 'x', salt: 's', type: 1
		}).returning().get();

		const roleRow = await orm(ctx).select().from(role).where(eq(role.roleId, 1)).get();
		await orm(ctx).update(role).set({ accountCount: 2 }).where(eq(role.roleId, roleRow.roleId)).run();
		await orm(ctx).insert(account).values([
			{ email: 'admin1@example.com', name: 'admin1', userId: admin.userId, status: 0, allReceive: 0, sort: 0, isDel: 0 },
			{ email: 'admin2@example.com', name: 'admin2', userId: admin.userId, status: 0, allReceive: 0, sort: 0, isDel: 0 },
			{ email: 'admin3@example.com', name: 'admin3', userId: admin.userId, status: 0, allReceive: 0, sort: 0, isDel: 0 }
		]).run();

		const stat = await domainService.stat(makeContext(), admin.userId);
		const byDomain = Object.fromEntries(stat.domains.map(item => [item.domain, item]));

		expect(stat.summary.isAdmin).toBe(true);
		expect(stat.summary.accountLimit).toBe(0);
		expect(byDomain['example.com'].addable).toBe(true);
		expect(byDomain['example2.com'].addable).toBe(true);

		// 还原角色上限
		await orm(ctx).update(role).set({ accountCount: roleRow.accountCount }).where(eq(role.roleId, roleRow.roleId)).run();
	});

	it('marks domains outside role availDomain as not addable', async () => {
		const ctx = makeContext();
		const roleRow = await orm(ctx).select().from(role).where(eq(role.roleId, 1)).get();
		const userRow = await orm(ctx).select().from(user).where(eq(user.email, 'domain-stat@example.com')).get();

		await orm(ctx).update(role).set({ availDomain: 'example.com' }).where(eq(role.roleId, roleRow.roleId)).run();

		const stat = await domainService.stat(makeContext(), userRow.userId);
		const byDomain = Object.fromEntries(stat.domains.map(item => [item.domain, item]));

		expect(byDomain['example.com'].addable).toBe(true);
		expect(byDomain['example2.com']).toMatchObject({ addable: false, reason: 'domainNotAllowed' });

		await orm(ctx).update(role).set({ availDomain: roleRow.availDomain || '' }).where(eq(role.roleId, roleRow.roleId)).run();
	});
});
