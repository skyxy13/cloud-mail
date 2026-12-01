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
	const needUpgrade = !setting || dbVersion !== constant.DB_VERSION;

	// 顺手体检：列出 v3.18 需要的表 / 字段是否就位，方便升级前确认影响面（只返回结构名，无数据）
	let schema = null;
	if (needUpgrade) {
		try {
			schema = await checkSchema(c);
		} catch (e) {
			schema = { error: e?.message || String(e) };
		}
	}

	return c.json(result.ok({
		initialized: !!setting,
		dbVersion,
		requiredVersion: constant.DB_VERSION,
		needUpgrade,
		schema
	}));
});

// 检查 v3.18 新增结构是否存在（只读，不鉴权，不含任何业务数据）
async function checkSchema(c) {
	const tables = ['email_label', 'email_label_rel', 'email_template', 'email_signature',
		'contact', 'email_rule', 'api_key', 'push_subscription', 'send_task',
		'audit_log', 'email_fts', 'email_fts_short'];

	const found = await c.env.db.prepare(
		"select name from sqlite_master where type = 'table'"
	).all();

	const existing = new Set((found.results || []).map(row => row.name));
	const missingTables = tables.filter(name => !existing.has(name));

	const columns = {
		user: ['totp_secret', 'totp_enabled', 'recovery_codes'],
		email: [],
		setting: ['alert_webhook', 'alert_config']
	};

	const missingColumns = [];
	for (const [table, expected] of Object.entries(columns)) {
		if (expected.length === 0 || !existing.has(table)) continue;
		try {
			const info = await c.env.db.prepare('PRAGMA table_info(' + table + ')').all();
			const have = new Set((info.results || []).map(row => row.name));
			for (const col of expected) {
				if (!have.has(col)) missingColumns.push(table + '.' + col);
			}
		} catch (e) {
			// 忽略
		}
	}

	return {missingTables, missingColumns};
}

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
