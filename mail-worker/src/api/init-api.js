import app from '../hono/hono';
import result from '../model/result';
import { dbInit } from '../init/init';
import emailFtsService from '../service/email-fts-service';
import userContext from '../security/user-context';
import BizError from '../error/biz-error';
import { t } from '../i18n/i18n';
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

// 管理员用登录态触发数据库升级（不用记 JWT_SECRET）
// 注意：这条不在 /init 前缀下，走正常鉴权中间件，再由这里校验是否 ADMIN
app.post('/admin/db-upgrade', async (c) => {
	const user = userContext.getUser(c);
	if (!user || user.email !== c.env.admin) {
		throw new BizError(t('onlyAdminAllowed'), 403);
	}

	await dbInit.migrate(c);

	try {
		await emailFtsService.rebuild(c, 2000);
	} catch (e) {
		console.warn('fts rebuild after upgrade failed: ' + (e?.message || e));
	}

	const setting = await c.env.kv.get(KvConst.SETTING, { type: 'json' });
	return c.json(result.ok({
		dbVersion: setting?.dbVersion || '',
		requiredVersion: constant.DB_VERSION,
		needUpgrade: !setting || setting.dbVersion !== constant.DB_VERSION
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
