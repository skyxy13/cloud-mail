import app from './hono/webs';
import { email } from './email/email';
import userService from './service/user-service';
import verifyRecordService from './service/verify-record-service';
import emailService from './service/email-service';
import r2Service from './service/r2-service';
import oauthService from './service/oauth-service';
import analysisService from './service/analysis-service';
import { handleWsUpgrade } from './websocket/connect';
import proxyService from './service/proxy-service';
import scheduleService from './service/schedule-service';
import attService from './service/att-service';
import sendTaskService from './service/send-task-service';
import alertService from './service/alert-service';
import { dbInit } from './init/init';
import emailFtsService from './service/email-fts-service';
import constant from './const/constant';
import KvConst from './const/kv-const';
export { MailHub } from './websocket/hub'; // Durable Object 必须从 Worker 入口导出
export default {
	 async fetch(req, env, ctx) {

		const url = new URL(req.url)

		// WebSocket：浏览器连 /realtime，转到 MailHub Durable Object
		if (url.pathname === '/realtime') {
			return handleWsUpgrade(req, env);
		}

		// 邮件图片代理：校验链接签名后，由 Worker 代拉外链图。
		if (url.pathname === '/proxy') {
			return proxyService.fetchImage(env, url.searchParams);
		}

		if (url.pathname.startsWith('/api/')) {
			url.pathname = url.pathname.replace('/api', '')
			req = new Request(url.toString(), req)
			return app.fetch(req, env, ctx);
		}

		if (url.pathname.startsWith('/oss/')) {
			const key = url.pathname.slice('/oss/'.length);
			const resp = await r2Service.toObjResp({ env }, key);
			return resp || new Response('Not Found', { status: 404 });
		}

		 if (['/static/','/attachments/'].some(p => url.pathname.startsWith(p))) {
			 const resp = await r2Service.toObjResp({ env }, url.pathname.substring(1));
			 return resp || new Response('Not Found', { status: 404 });
		 }

		return env.assets.fetch(req);
	},
	email: email,
	async scheduled(c, env, ctx) {
		// 部署了比数据库结构更新的代码时，这里兜底把迁移补上（幂等、纯新增），
		// 这样升级不再依赖「管理员登录一次」或手工访问 /init
		try {
			const cachedSetting = await env.kv.get(KvConst.SETTING, { type: 'json' });
			// 只在「已经初始化过、但结构落后」时自动补迁移；
			// 全新安装仍然走 /init（需要显式设置管理员与初始配置）
			if (cachedSetting && cachedSetting.dbVersion !== constant.DB_VERSION) {
				const cronContext = {
					env,
					req: { param: () => env.jwt_secret, header: () => undefined, text: async () => '' },
					get: () => undefined,
					set: () => {}
				};
				await dbInit.migrate(cronContext);
				console.log('cron auto migrate done: ' + (cachedSetting?.dbVersion || 'unknown') + ' -> ' + constant.DB_VERSION);
			}
		} catch (e) {
			console.warn('cron auto migrate failed: ' + (e?.message || e));
		}

		// 短词（bigram）索引为空但库里有邮件时补建一次，保证 2 字中文也能搜到历史邮件
		try {
			const shortCount = await env.db.prepare('select count(*) as n from email_fts_short').first();
			if (Number(shortCount?.n) === 0) {
				const mailCount = await env.db.prepare('select count(*) as n from email').first();
				if (Number(mailCount?.n) > 0) {
					const handled = await emailFtsService.rebuild({ env }, 5000);
					console.log('cron fts short index rebuilt: ' + handled);
				}
			}
		} catch (e) {
			console.warn('cron fts short rebuild skipped: ' + (e?.message || e));
		}

		// 付费 plan 可配 */5 精确扫描；免费 plan cron 最小间隔 1 小时，
		// 分钟级精度由 Durable Object alarm 负责，小时任务里再做一次兜底
		if (c.cron === '*/5 * * * *') {
			await scheduleService.runDue({ env })

		// 发送队列兜底：即使 alarm 丢失，每小时也能推进一次
		try {
			await sendTaskService.runDue({ env })
		} catch (e) {
			console.warn('send task cron failed: ' + (e?.message || e))
		}
			return;
		}

		await scheduleService.runDue({ env })
		// 监控指标超阈值时推告警（Webhook / Telegram，带冷却）
		try {
			await alertService.run({ env })
		} catch (e) {
			console.warn('alert cron failed: ' + (e?.message || e))
		}

		// 清理 24 小时前上传但没发出去的临时附件
		await attService.cleanTemp({ env }, 24)
		await verifyRecordService.clearRecord({ env })
		await userService.resetDaySendCount({ env })
		await emailService.completeReceiveAll({ env })
		await emailService.autoClean({ env })
		await analysisService.refreshEchartsCache({ env })
		await oauthService.clearNoBindOathUser({ env })
	},
};
