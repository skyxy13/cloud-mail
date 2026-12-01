import settingService from './setting-service';
import dashboardService from './dashboard-service';
import { t } from '../i18n/i18n';

const COOLDOWN_KEY = 'alert_cooldown:';
const DEFAULT_CONFIG = {
	enabled: 0,
	deliveredRateBelow: 0,
	bounceRateAbove: 0,
	failedAbove: 0,
	queueFailedAbove: 0,
	telegram: 0,
	cooldownMinutes: 60
};

// 告警：按阈值检查监控指标，命中时推 Webhook（可接 TG/钉钉/Slack）与 Telegram
const alertService = {

	config(settingRow) {
		let config = {};
		try {
			config = JSON.parse(settingRow?.alertConfig || '{}');
		} catch (e) {
			config = {};
		}
		return {...DEFAULT_CONFIG, ...config};
	},

	// 评估最近一天的数据，返回需要触发的告警项
	async evaluate(c) {
		const settingRow = await settingService.query(c);
		const config = this.config(settingRow);

		if (Number(config.enabled) !== 1) return [];

		const summary = await dashboardService.summary(c, 1);
		const alerts = [];

		if (summary.total >= 1 && Number(config.deliveredRateBelow) > 0 && summary.rates.delivered < Number(config.deliveredRateBelow)) {
			alerts.push({
				key: 'delivered-rate',
				message: t('alertDeliveredRate', {rate: summary.rates.delivered, threshold: config.deliveredRateBelow})
			});
		}

		if (Number(config.bounceRateAbove) > 0 && summary.rates.bounced > Number(config.bounceRateAbove)) {
			alerts.push({
				key: 'bounce-rate',
				message: t('alertBounceRate', {rate: summary.rates.bounced, threshold: config.bounceRateAbove})
			});
		}

		if (Number(config.failedAbove) > 0 && summary.status.failed > Number(config.failedAbove)) {
			alerts.push({
				key: 'failed',
				message: t('alertFailed', {count: summary.status.failed, threshold: config.failedAbove})
			});
		}

		if (Number(config.queueFailedAbove) > 0 && summary.queue.failed > Number(config.queueFailedAbove)) {
			alerts.push({
				key: 'queue-failed',
				message: t('alertQueueFailed', {count: summary.queue.failed, threshold: config.queueFailedAbove})
			});
		}

		return alerts.map(item => ({...item, config, summary}));
	},

	// 发送告警（带冷却，避免刷屏）
	async dispatch(c, alert) {
		const cooldown = Math.max(1, Number(alert.config.cooldownMinutes) || 60);
		const key = COOLDOWN_KEY + alert.key;

		if (await c.env.kv.get(key)) return false;
		await c.env.kv.put(key, '1', {expirationTtl: cooldown * 60});

		const lines = [
			'[Cloud Mail 告警]',
			alert.message,
			'发送 ' + alert.summary.total + ' / 投递率 ' + alert.summary.rates.delivered + '% / 退信率 ' + alert.summary.rates.bounced + '% / 失败 ' + alert.summary.status.failed,
			new Date().toISOString()
		];
		const text = lines.join('\n');

		const settingRow = await settingService.query(c);

		if (settingRow.alertWebhook) {
			try {
				await fetch(settingRow.alertWebhook, {
					method: 'POST',
					headers: {'content-type': 'application/json'},
					body: JSON.stringify({text, message: alert.message, source: 'cloud-mail', metrics: {
						total: alert.summary.total,
						rates: alert.summary.rates,
						status: alert.summary.status
					}})
				});
			} catch (e) {
				console.warn('alert webhook failed: ' + (e?.message || e));
			}
		}

		if (Number(alert.config.telegram) === 1 && settingRow.tgBotToken && settingRow.tgChatId) {
			try {
				const chatIds = String(settingRow.tgChatId).split(',').map(item => item.trim()).filter(Boolean);
				for (const chatId of chatIds) {
					await fetch('https://api.telegram.org/bot' + settingRow.tgBotToken + '/sendMessage', {
						method: 'POST',
						headers: {'content-type': 'application/json'},
						body: JSON.stringify({chat_id: chatId, text})
					});
				}
			} catch (e) {
				console.warn('alert telegram failed: ' + (e?.message || e));
			}
		}

		return true;
	},

	// 定时任务入口
	async run(c) {
		try {
			const alerts = await this.evaluate(c);
			let sent = 0;
			for (const alert of alerts) {
				if (await this.dispatch(c, alert)) sent++;
			}
			return sent;
		} catch (e) {
			console.warn('alert run failed: ' + (e?.message || e));
			return 0;
		}
	}
};

export default alertService;
