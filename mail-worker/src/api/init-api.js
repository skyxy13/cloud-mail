import app from '../hono/hono';
import result from '../model/result';
import { dbInit } from '../init/init';
import emailFtsService from '../service/email-fts-service';
import constant from '../const/constant';
import KvConst from '../const/kv-const';

// 前端启动时查询数据库状态，用来提示需要初始化/升级（无需鉴权）
// 注意：必须注册在 /init/:secret 之前，否则会被当成 secret 参数
app.get('/init/status', async (c) => {
	let setting = null;
	try {
		setting = await c.env.kv.get(KvConst.SETTING, { type: 'json' });
	} catch (e) {
		setting = null;
	}

	const dbVersion = setting?.dbVersion || '';

	return c.json(result.ok({
		initialized: !!setting,
		dbVersion,
		requiredVersion: constant.DB_VERSION,
		needUpgrade: !setting || dbVersion !== constant.DB_VERSION
	}));
});

app.get('/init/:secret', async (c) => {
	const response = await dbInit.init(c);

	// 初始化/升级完成后顺带重建全文索引（分页推进，失败不影响迁移结果）
	try {
		if (c.req.param('secret') === c.env.jwt_secret) {
			await emailFtsService.rebuild(c, 2000);
		}
	} catch (e) {
		console.warn('fts rebuild after init failed: ' + (e?.message || e));
	}

	return response;
})
