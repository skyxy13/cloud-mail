import { and, eq } from 'drizzle-orm';
import orm from '../entity/orm';
import pushSubscription from '../entity/push-subscription';
import BizError from '../error/biz-error';
import { t } from '../i18n/i18n';
import webpushUtils from '../utils/webpush-utils';
import reqUtils from '../utils/req-utils';

const VAPID_KEY = 'push_vapid';

// 浏览器端新邮件推送：VAPID 密钥持久在 KV，订阅存 D1
const pushService = {

	async vapidKeys(c) {
		const cached = await c.env.kv.get(VAPID_KEY, { type: 'json' });
		if (cached && cached.privateJwk && cached.publicKey) return cached;

		const keys = await webpushUtils.generateVapidKeys();
		await c.env.kv.put(VAPID_KEY, JSON.stringify(keys));
		return keys;
	},

	async publicKey(c) {
		const keys = await this.vapidKeys(c);
		return keys.publicKey;
	},

	async subscribe(c, params, userId) {
		const endpoint = String(params.endpoint || '').trim();
		const p256dh = String(params.p256dh || '').trim();
		const auth = String(params.auth || '').trim();

		if (!endpoint || !p256dh || !auth) {
			throw new BizError(t('pushSubscribeInvalid'));
		}

		// 同一个 endpoint 只保留一条（换账号登录时转移归属）
		const exist = await orm(c).select().from(pushSubscription)
			.where(eq(pushSubscription.endpoint, endpoint)).get();

		if (exist) {
			await orm(c).update(pushSubscription)
				.set({userId, p256dh, auth, ua: reqUtils.getUserAgent(c).device || ''})
				.where(eq(pushSubscription.subId, exist.subId)).run();
			return exist.subId;
		}

		const row = await orm(c).insert(pushSubscription).values({
			userId, endpoint, p256dh, auth, ua: reqUtils.getUserAgent(c).device || ''
		}).returning().get();

		return row.subId;
	},

	async unsubscribe(c, params, userId) {
		const endpoint = String(params.endpoint || '').trim();
		if (endpoint) {
			await orm(c).delete(pushSubscription)
				.where(and(eq(pushSubscription.userId, userId), eq(pushSubscription.endpoint, endpoint))).run();
			return true;
		}

		await orm(c).delete(pushSubscription).where(eq(pushSubscription.userId, userId)).run();
		return true;
	},

	async count(c, userId) {
		const rows = await orm(c).select().from(pushSubscription).where(eq(pushSubscription.userId, userId)).all();
		return rows.length;
	},

	// 推送一条通知给某个用户的所有设备；失效订阅自动清理
	async notify(c, userId, payload) {
		try {
			const rows = await orm(c).select().from(pushSubscription).where(eq(pushSubscription.userId, userId)).all();
			if (rows.length === 0) return 0;

			const keys = await this.vapidKeys(c);
			const subject = 'mailto:' + (c.env.admin || 'admin@example.com');
			const body = JSON.stringify(payload);

			let sent = 0;
			for (const row of rows) {
				try {
					const result = await webpushUtils.send(row, body, keys, subject);
					if (result.gone) {
						await orm(c).delete(pushSubscription).where(eq(pushSubscription.subId, row.subId)).run();
					} else if (result.ok) {
						sent++;
					} else {
						console.warn('push failed: ' + result.status);
					}
				} catch (e) {
					console.warn('push send failed: ' + (e?.message || e));
				}
			}

			return sent;
		} catch (e) {
			console.warn('push notify failed: ' + (e?.message || e));
			return 0;
		}
	},

	// 新邮件到达时的推送内容
	async notifyNewMail(c, emailRow) {
		if (!emailRow || !emailRow.userId) return 0;
		// 只推收到的信（自己发的不用提醒）
		if (Number(emailRow.type) !== 0) return 0;

		const subject = String(emailRow.subject || '').slice(0, 80) || t('noSubject');
		const from = emailRow.name || emailRow.sendEmail || '';
		const text = String(emailRow.text || '').replace(/\s+/g, ' ').slice(0, 120);

		return this.notify(c, emailRow.userId, {
			title: from ? from + '：' + subject : subject,
			body: text || t('pushNewMailBody'),
			url: '/inbox',
			tag: 'mail-' + emailRow.emailId
		});
	}
};

export default pushService;
