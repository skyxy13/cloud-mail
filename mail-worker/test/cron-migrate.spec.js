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

	it('版本一致时定时任务不会重复迁移', async () => {
		const before = await env.kv.get(KvConst.SETTING, { type: 'json' });
		await worker.scheduled({ cron: '0 * * * *' }, env, { waitUntil() {} });
		const after = await env.kv.get(KvConst.SETTING, { type: 'json' });
		expect(after.dbVersion).toBe(before.dbVersion);
	});
});
