import { env } from 'cloudflare:test';
import { describe, it, expect, beforeAll } from 'vitest';
import { dbInit } from '../src/init/init';
import mailToolsService from '../src/service/mail-tools-service';
import orm from '../src/entity/orm';
import user from '../src/entity/user';

function makeContext() {
	const store = new Map();
	return {
		env,
		req: { param: () => env.jwt_secret, header: () => undefined, text: async () => '' },
		text: (v) => new Response(v), json: (v) => new Response(JSON.stringify(v)),
		get: (k) => store.get(k), set: (k, v) => store.set(k, v)
	};
}

describe('mail tools', () => {
	let c, userA, userB;

	beforeAll(async () => {
		c = makeContext();
		await dbInit.init(c);

		userA = await orm(c).insert(user).values({email: 'tools-a@example.com', password: 'x', salt: 's', type: 1}).returning().get();
		userB = await orm(c).insert(user).values({email: 'tools-b@example.com', password: 'x', salt: 's', type: 1}).returning().get();
	});

	it('manages templates per user', async () => {
		const row = await mailToolsService.templateAdd(c, {name: '欢迎', subject: 'Hi', content: '<p>hello</p>'}, userA.userId);
		expect(row.name).toBe('欢迎');

		await expect(mailToolsService.templateAdd(c, {name: ''}, userA.userId)).rejects.toThrow();

		const listA = await mailToolsService.templateList(c, userA.userId);
		const listB = await mailToolsService.templateList(c, userB.userId);
		expect(listA.length).toBe(1);
		expect(listB.length).toBe(0);

		const updated = await mailToolsService.templateSet(c, {templateId: row.templateId, name: '欢迎2'}, userA.userId);
		expect(updated.name).toBe('欢迎2');

		await mailToolsService.templateDelete(c, {templateId: row.templateId}, userA.userId);
		expect((await mailToolsService.templateList(c, userA.userId)).length).toBe(0);
	});

	it('CSV 导入保留分组与备注，表头不计入 skipped', async () => {
		const c = makeContext();
		const csv = [
			'name,email,group,remark',
			'分组甲,grouptest-1@example.net,同事,老客户',
			'分组乙,grouptest-2@example.org,客户,'
		].join('\n');

		const result = await mailToolsService.contactImport(c, {content: csv}, userA.userId);
		expect(result.added).toBe(2);
		expect(result.skipped).toBe(0);

		const list = await mailToolsService.contactList(c, userA.userId, {size: 50});
		const zhang = list.find(item => item.email === 'grouptest-1@example.net');
		expect(zhang.groupName).toBe('同事');
		expect(zhang.remark).toBe('老客户');
		expect(zhang.name).toBe('分组甲');

		// 导出后分组仍在（导入导出可往返）
		const csvOut = await mailToolsService.contactExport(c, userA.userId);
		expect(csvOut).toContain('同事');
		expect(csvOut).toContain('grouptest-1@example.net');
	});

	it('picks signature by domain then default', async () => {
		const def = await mailToolsService.signatureAdd(c, {name: '默认', content: '<p>D</p>', isDefault: 1}, userA.userId);
		const byDomain = await mailToolsService.signatureAdd(c, {name: '域名专用', content: '<p>X</p>', domain: 'skyxy.ink'}, userA.userId);

		const forSkyxy = await mailToolsService.signatureFor(c, userA.userId, 'me@skyxy.ink');
		expect(forSkyxy.signatureId).toBe(byDomain.signatureId);

		const forOther = await mailToolsService.signatureFor(c, userA.userId, 'me@other.com');
		expect(forOther.signatureId).toBe(def.signatureId);

		// 新建默认签名会把旧的取消
		const next = await mailToolsService.signatureAdd(c, {name: '新默认', content: '<p>N</p>', isDefault: 1}, userA.userId);
		const list = await mailToolsService.signatureList(c, userA.userId);
		expect(list.filter(item => Number(item.isDefault) === 1).map(item => item.signatureId)).toEqual([next.signatureId]);
	});

	it('域名默认签名互不影响，其他域名回退全局默认（不再被误清空）', async () => {
		// 清理上一用例留下的签名
		const old = await mailToolsService.signatureList(c, userA.userId);
		for (const item of old) {
			await mailToolsService.signatureDelete(c, {signatureId: item.signatureId}, userA.userId);
		}

		const globalDef = await mailToolsService.signatureAdd(c, {name: '全局默认', content: '<p>G</p>', isDefault: 1, domain: ''}, userA.userId);
		const e2Def = await mailToolsService.signatureAdd(c, {name: 'e2 默认', content: '<p>E2</p>', isDefault: 1, domain: 'example2.com'}, userA.userId);

		// 两个域名各自保留自己的默认
		const list = await mailToolsService.signatureList(c, userA.userId);
		expect(Number(list.find(item => item.signatureId === globalDef.signatureId).isDefault)).toBe(1);
		expect(Number(list.find(item => item.signatureId === e2Def.signatureId).isDefault)).toBe(1);

		// example2.com 用自己的，example.com 回退全局默认（修复前会错用 example2 的签名）
		expect((await mailToolsService.signatureFor(c, userA.userId, 'me@example2.com')).signatureId).toBe(e2Def.signatureId);
		expect((await mailToolsService.signatureFor(c, userA.userId, 'me@example.com')).signatureId).toBe(globalDef.signatureId);
	});

	it('imports, lists and exports contacts', async () => {
		const result = await mailToolsService.contactImport(c, {
			content: '张三,zhangsan@example.com,同事\nzhangsan@example.com\n李四,lisi@example.com'
		}, userA.userId);

		expect(result.added).toBe(2);
		expect(result.skipped).toBe(1);

		const list = await mailToolsService.contactList(c, userA.userId, {keyword: '李四'});
		expect(list.length).toBe(1);
		expect(list[0].email).toBe('lisi@example.com');

		const csv = await mailToolsService.contactExport(c, userA.userId);
		expect(csv.split('\n')[0]).toBe('name,email,group,remark');
		expect(csv).toContain('lisi@example.com');

		// 其它用户看不到
		expect((await mailToolsService.contactList(c, userB.userId)).length).toBe(0);
	});
});
