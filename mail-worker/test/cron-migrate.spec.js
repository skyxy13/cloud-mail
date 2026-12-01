import { env } from 'cloudflare:test';
import { describe, it, expect, beforeAll } from 'vitest';
import worker from '../src/index';
import { dbInit } from '../src/init/init';
import constant from '../src/const/constant';
import KvConst from '../src/const/kv-const';

function makeContext() {
	const store = new Map();
	return {
		env,
		req: { param: () => env.jwt_secret, header: () => undefined, text: async () => '' },
		text: (v) => new Response(v), json: (v) => new Response(JSON.stringify(v)),
		get: (k) => store.get(k), set: (k, v) => store.set(k, v)
	};
}

describe('cron auto migrate', () => {
	beforeAll(async () => {
		await dbInit.init(makeContext());
	});

	it('库版本落后时，定时任务会把迁移补齐（不依赖管理员登录 / 手工访问 init）', async () => {
		const setting = await env.kv.get(KvConst.SETTING, { type: 'json' });
		expect(setting.dbVersion).toBe(constant.DB_VERSION);

		// 人为把 KV 记录改旧，模拟「代码已更新、库还没迁移」
		await env.kv.put(KvConst.SETTING, JSON.stringify({ ...setting, dbVersion: 'v3.17' }));
		expect((await env.kv.get(KvConst.SETTING, { type: 'json' })).dbVersion).toBe('v3.17');

		await worker.scheduled({ cron: '0 * * * *' }, env, { waitUntil() {} });

		const after = await env.kv.get(KvConst.SETTING, { type: 'json' });
		expect(after.dbVersion).toBe(constant.DB_VERSION);

		// 结构确实补上了
		const tables = await env.db.prepare(
			"select name from sqlite_master where type='table' and name in ('email_template','api_key','email_rule','email_fts_short')"
		).all();
		expect((tables.results || []).length).toBe(4);
	});

	it('短词索引为空时定时任务会补建（保证 2 字中文能搜历史邮件）', async () => {
		const c = makeContext();
		// 造一封邮件并清空短词索引
		const userRow = await env.db.prepare("insert into user (email, password, salt, type) values ('cron-fts@example.com','x','s',1) returning user_id").first();
		await env.db.prepare(
			"insert into email (send_email, name, user_id, account_id, subject, text, content, recipient, cc, bcc, type, status, is_del, unread, create_time) " +
			"values ('a@outside-test.com','a',?,0,'季度合同','季度合同','<p>季度合同</p>','[]','[]','[]',0,0,0,0,'2026-01-01 00:00:00')"
		).bind(userRow.user_id).run();
		await env.db.prepare('delete from email_fts_short').run();
		// 清掉「已完成」标记与游标，模拟需要补建的状态
		await env.kv.delete('fts_short_done');
		await env.kv.delete('fts_rebuild_cursor');

		await worker.scheduled({ cron: '0 * * * *' }, env, { waitUntil() {} });

		const n = await env.db.prepare('select count(*) as n from email_fts_short').first();
		expect(Number(n.n)).toBeGreaterThan(0);
		expect(c).toBeTruthy();
	});

	it('重建索引支持分批续跑（返回 lastId，超大邮箱可继续推进）', async () => {
		const {default: emailFtsService} = await import('../src/service/email-fts-service');
		const c = makeContext();

		// 造 3 封邮件
		const userRow = await env.db.prepare("insert into user (email, password, salt, type) values ('fts-cursor@example.com','x','s',1) returning user_id").first();
		for (let i = 0; i < 3; i++) {
			await env.db.prepare(
				"insert into email (send_email, name, user_id, account_id, subject, text, content, recipient, cc, bcc, type, status, is_del, unread, create_time) " +
				"values ('a@outside-test.com','a',?,0,?,'x','<p>x</p>','[]','[]','[]',0,0,0,0,'2026-01-01 00:00:00')"
			).bind(userRow.user_id, '主题' + i).run();
		}

		const first = await emailFtsService.rebuildFrom(c, 0, 2);
		// maxRows 以页为单位生效（页大小 200），所以一次会多处理一些，但必须给出 lastId
		expect(first.handled).toBeGreaterThanOrEqual(2);
		expect(first.lastId).toBeGreaterThan(0);

		const second = await emailFtsService.rebuildFrom(c, first.lastId, 2000);
		expect(second.handled).toBe(0);
		expect(second.done).toBe(true);
	});

	it('未初始化（KV 无 setting）时不会自动建库，避免空密码管理员', async () => {
		const kvKey = KvConst.SETTING;
		const backup = await env.kv.get(kvKey, { type: 'json' });
		await env.kv.delete(kvKey);

		try {
			// 未初始化时其它 cron 任务本来就会报错（依赖 setting），这里只关心「不会自动建库」
			await worker.scheduled({ cron: '0 * * * *' }, env, { waitUntil() {} });
		} catch (e) {
			// 忽略
		}

		const after = await env.kv.get(kvKey, { type: 'json' });
		expect(after).toBeNull();

		// 恢复现场，避免影响后续用例
		if (backup) await env.kv.put(kvKey, JSON.stringify(backup));
	});

	it('版本一致时定时任务不会重复迁移', async () => {
		const before = await env.kv.get(KvConst.SETTING, { type: 'json' });
		await worker.scheduled({ cron: '0 * * * *' }, env, { waitUntil() {} });
		const after = await env.kv.get(KvConst.SETTING, { type: 'json' });
		expect(after.dbVersion).toBe(before.dbVersion);
	});
});
