import BizError from '../error/biz-error';
import constant from '../const/constant';
import jwtUtils from '../utils/jwt-utils';
import KvConst from '../const/kv-const';
import dayjs from 'dayjs';
import userService from '../service/user-service';
import reqUtils from '../utils/req-utils';
import permService from '../service/perm-service';
import { t } from '../i18n/i18n'
import app from '../hono/hono';

const exclude = [
	'/login',
	// 对外发信 API 用 X-API-Key 校验，不走登录态
	'/public/send',
	'/register',
	'/oss',
	'/setting/websiteConfig',
	'/webhooks',
	'/init',
	'/public/genToken',
	'/telegram',
	'/test',
	'/oauth'
];

const requirePerms = [
	'/email/send',
	'/email/schedule',
	'/email/resend',
	'/email/task',
	'/att/upload',
	'/suppression/list',
	'/suppression/add',
	'/suppression/delete',
	'/email/delete',
	'/account/list',
	'/account/storage',
	'/account/storage/top',
	'/account/storage/clean',
	'/account/delete',
	'/account/add',
	'/my/delete',
	'/analysis/echarts',
	'/analysis/dashboard',
	'/role/add',
	'/role/list',
	'/role/delete',
	'/role/tree',
	'/role/set',
	'/role/setDefault',
	'/allEmail/list',
	'/allEmail/delete',
	'/allEmail/batchDelete',
	'/allEmail/latest',
	'/setting/setBackground',
	'/setting/deleteBackground',
	'/setting/set',
	'/setting/query',
	'/setting/setBlacklist',
	'/user/delete',
	'/user/setPwd',
	'/user/setStatus',
	'/user/setType',
	'/user/list',
	'/user/restore',
	'/user/resetSendCount',
	'/user/add',
	'/user/deleteAccount',
	'/user/allAccount',
	'/regKey/add',
	'/regKey/list',
	'/regKey/delete',
	'/regKey/clearNotUse',
	'/regKey/history',
	'/domain/stat',
	'/audit/list'
];

const premKey = {
	'email:delete': ['/email/delete'],
	'email:send': ['/email/send', '/email/schedule', '/email/resend', '/att/upload', '/email/task'],
	'account:add': ['/account/add'],
	'account:query': ['/account/list', '/account/storage', '/account/storage/top', '/account/storage/clean'],
	'account:delete': ['/account/delete'],
	'my:delete': ['/my/delete'],
	'role:add': ['/role/add'],
	'role:set': ['/role/set','/role/setDefault'],
	'role:query': ['/role/list', '/role/tree'],
	'role:delete': ['/role/delete'],
	'user:query': ['/user/list','/user/allAccount'],
	'user:add': ['/user/add'],
	'user:reset-send': ['/user/resetSendCount'],
	'user:set-pwd': ['/user/setPwd'],
	'user:set-status': ['/user/setStatus', '/user/restore'],
	'user:set-type': ['/user/setType'],
	'user:delete': ['/user/delete','/user/deleteAccount'],
	'all-email:query': ['/allEmail/list','/allEmail/latest'],
	'all-email:delete': ['/allEmail/delete','/allEmail/batchDelete'],
	'setting:query': ['/setting/query', '/suppression/list'],
	'setting:set': ['/setting/set', '/setting/setBackground','/setting/deleteBackground','/setting/setBlacklist', '/suppression/add', '/suppression/delete'],
	'analysis:query': ['/analysis/echarts', '/analysis/dashboard'],
	'reg-key:add': ['/regKey/add'],
	'reg-key:query': ['/regKey/list','/regKey/history'],
	'reg-key:delete': ['/regKey/delete','/regKey/clearNotUse'],
	'domain:query': ['/domain/stat'],
	'audit:query': ['/audit/list'],
};

app.use('*', async (c, next) => {

	const path = c.req.path;

	const index = exclude.findIndex(item => {
		return path.startsWith(item);
	});

	if (index > -1) {
		return await next();
	}

	if (path.startsWith('/public')) {

		const userPublicToken = await c.env.kv.get(KvConst.PUBLIC_KEY);
		const publicToken = c.req.header(constant.TOKEN_HEADER);
		if (publicToken !== userPublicToken) {
			throw new BizError(t('publicTokenFail'), 401);
		}
		return await next();
	}


	const jwt = c.req.header(constant.TOKEN_HEADER);

	const result = await jwtUtils.verifyToken(c, jwt);

	if (!result || result.gen !== constant.AUTH_GEN) {
		throw new BizError(t('authExpired'), 401);
	}

	const { userId, token } = result;
	const authInfo = await c.env.kv.get(KvConst.AUTH_INFO + userId, { type: 'json' });

	if (!authInfo) {
		throw new BizError(t('authExpired'), 401);
	}

	if (!authInfo.tokens.includes(token)) {
		throw new BizError(t('authExpired'), 401);
	}

	// 老会话（「登录设备」上线前登录的 token）没有设备信息，这里补一次
	try {
		if (!authInfo.sessions) authInfo.sessions = {};
		const meta = authInfo.sessions[token];
		const nowIso = dayjs().toISOString();

		// 缺设备信息时补一次；否则最多每 10 分钟刷新一次 last，避免每个请求都写 KV
		const stale = !meta || !meta.last || (Date.now() - Date.parse(meta.last) > 10 * 60 * 1000);

		if (!meta || !meta.browser || stale) {
			const ua = meta && meta.browser ? null : reqUtils.getUserAgent(c);
			authInfo.sessions[token] = {
				ip: (meta && meta.ip) || reqUtils.getIp(c),
				device: ua ? ua.device : (meta.device || ''),
				browser: ua ? ua.browser : (meta.browser || ''),
				os: ua ? ua.os : (meta.os || ''),
				time: (meta && meta.time) || authInfo.refreshTime || nowIso,
				last: nowIso
			};
			await c.env.kv.put(KvConst.AUTH_INFO + userId, JSON.stringify(authInfo), { expirationTtl: constant.TOKEN_EXPIRE });
		}
	} catch (e) {
		console.warn('backfill session meta failed: ' + (e?.message || e));
	}

	const permIndex = requirePerms.findIndex(item => {
		return path.startsWith(item);
	});

	if (permIndex > -1) {

		const permKeys = await permService.userPermKeys(c, authInfo.user.userId);

		const userPaths = permKeyToPaths(permKeys);

		const userPermIndex = userPaths.findIndex(item => {
			return path.startsWith(item);
		});

		if (userPermIndex === -1 && authInfo.user.email !== c.env.admin) {
			throw new BizError(t('unauthorized'), 403);
		}

	}

	const refreshTime = dayjs(authInfo.refreshTime).startOf('day');
	const nowTime = dayjs().startOf('day')

	if (!nowTime.isSame(refreshTime)) {
		authInfo.refreshTime = dayjs().toISOString();
		await userService.updateUserInfo(c, authInfo.user.userId);
		await c.env.kv.put(KvConst.AUTH_INFO + userId, JSON.stringify(authInfo), { expirationTtl: constant.TOKEN_EXPIRE });
	}

	c.set('user',authInfo.user)

	// 自愈式升级：管理员任何一条已登录请求都会触发（不依赖业务接口是否读 setting）。
	// 失败进 5 分钟冷却，避免每条请求反复重试。
	if (authInfo.user.email === c.env.admin) {
		try {
			const cached = await c.env.kv.get(KvConst.SETTING, { type: 'json' });
			const outdated = !cached || cached.dbVersion !== constant.DB_VERSION;

			if (outdated && !(await c.env.kv.get('db_upgrade_cooldown'))) {
				const { dbInit } = await import('../init/init');
				await dbInit.migrate(c);
				console.log('auto db upgrade done by admin request');
			}
		} catch (e) {
			console.warn('auto db upgrade failed: ' + (e?.message || e));
			try {
				await c.env.kv.put('db_upgrade_cooldown', '1', { expirationTtl: 300 });
			} catch (err) {
				// ignore
			}
		}
	}

	return await next();
});

function permKeyToPaths(permKeys) {

	const paths = [];

	for (const key of permKeys) {
		const routeList = premKey[key];
		if (routeList && Array.isArray(routeList)) {
			paths.push(...routeList);
		}
	}
	return paths;
}
