import { env } from 'cloudflare:test';
import { describe, it, expect, beforeAll } from 'vitest';
import { dbInit } from '../src/init/init';
import constant from '../src/const/constant';

function makeContext() {
	const store = new Map();
	return {
		env,
		req: { param: () => env.jwt_secret, header: () => undefined, text: async () => '' },
		text: (v) => new Response(v), json: (v) => new Response(JSON.stringify(v)),
		get: (k) => store.get(k), set: (k, v) => store.set(k, v)
	};
}

describe('fts table config', () => {
	beforeAll(async () => {
		await dbInit.init(makeContext());
	});

	it('uses the trigram tokenizer and supports rowid delete', async () => {
		const sql = await env.db.prepare("select sql from sqlite_master where name = 'email_fts'").all();
		const ddl = String(sql.results?.[0]?.sql || '').toLowerCase();
		expect(ddl).toContain('trigram');
		expect(ddl).not.toContain('content=');

		await env.db.prepare('INSERT INTO email_fts(rowid, subject, text, send_email, name) VALUES (?, ?, ?, ?, ?)')
			.bind(987654, '季度发票汇总', '正文内容', 'a@b.com', ' 张三').run();
		const hit = await env.db.prepare('SELECT rowid FROM email_fts WHERE email_fts MATCH ?').bind('"季度发票"').all();
		expect((hit.results || []).length).toBe(1);
		// 普通表支持按 rowid 删除
		await env.db.prepare('DELETE FROM email_fts WHERE rowid = ?').bind(987654).run();
		const after = await env.db.prepare('SELECT rowid FROM email_fts WHERE email_fts MATCH ?').bind('"季度发票"').all();
		expect((after.results || []).length).toBe(0);
	});

	it('records the migration in the registry', async () => {
		const res = await env.db.prepare("select * from db_migration where name = 'v3_17DB'").all();
		expect((res.results || []).length).toBe(1);
		// 版本号跟随 constant，避免每次加迁移都要改断言
		const row = await env.db.prepare("select version from db_migration where name = 'v3_17DB'").all();
		expect(row.results?.[0]?.version).toBe(constant.DB_VERSION);
	});
});
