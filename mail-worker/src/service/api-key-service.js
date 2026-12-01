import { and, desc, eq } from 'drizzle-orm';
import orm from '../entity/orm';
import apiKey from '../entity/api-key';
import BizError from '../error/biz-error';
import { t } from '../i18n/i18n';
import dayjs from 'dayjs';

const KEY_PREFIX = 'cm_';

async function sha256Hex(value) {
	const data = new TextEncoder().encode(String(value));
	const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
	return [...digest].map(b => b.toString(16).padStart(2, '0')).join('');
}

// 对外发信 API Key：只在创建时返回明文，库里存 sha256
const apiKeyService = {

	async list(c, userId) {
		const rows = await orm(c).select().from(apiKey)
			.where(eq(apiKey.userId, userId))
			.orderBy(desc(apiKey.keyId))
			.all();

		return rows.map(row => ({
			keyId: row.keyId,
			name: row.name,
			keyPrefix: row.keyPrefix,
			domain: row.domain,
			dailyLimit: row.dailyLimit,
			usedToday: row.usedDay === dayjs().format('YYYY-MM-DD') ? row.usedToday : 0,
			enabled: row.enabled,
			lastUsed: row.lastUsed,
			createTime: row.createTime
		}));
	},

	async create(c, params, userId) {
		const name = String(params.name || '').trim();
		if (!name) throw new BizError(t('apiKeyNameEmpty'));

		const bytes = crypto.getRandomValues(new Uint8Array(24));
		const secret = KEY_PREFIX + [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
		const keyHash = await sha256Hex(secret);

		const row = await orm(c).insert(apiKey).values({
			userId,
			name: name.slice(0, 50),
			keyPrefix: secret.slice(0, KEY_PREFIX.length + 6),
			keyHash,
			domain: String(params.domain || '').trim().toLowerCase().slice(0, 100),
			dailyLimit: Math.max(0, Number(params.dailyLimit) || 0),
			enabled: 1
		}).returning().get();

		// 明文只返回这一次
		return {keyId: row.keyId, key: secret, name: row.name};
	},

	async set(c, params, userId) {
		const row = await orm(c).select().from(apiKey)
			.where(and(eq(apiKey.keyId, Number(params.keyId)), eq(apiKey.userId, userId))).get();
		if (!row) throw new BizError(t('apiKeyNotExist'));

		const data = {
			name: params.name === undefined ? row.name : (String(params.name || '').trim().slice(0, 50) || row.name),
			domain: params.domain === undefined ? row.domain : String(params.domain || '').trim().toLowerCase().slice(0, 100),
			dailyLimit: params.dailyLimit === undefined ? row.dailyLimit : Math.max(0, Number(params.dailyLimit) || 0),
			enabled: params.enabled === undefined ? row.enabled : (Number(params.enabled) === 0 ? 0 : 1)
		};

		await orm(c).update(apiKey).set(data).where(eq(apiKey.keyId, row.keyId)).run();
		return {...row, ...data};
	},

	async remove(c, params, userId) {
		await orm(c).delete(apiKey)
			.where(and(eq(apiKey.keyId, Number(params.keyId)), eq(apiKey.userId, userId))).run();
		return true;
	},

	// 校验 Key：返回 key 行，同时检查启用状态与每日限额
	async verify(c, secret) {
		const value = String(secret || '').trim();
		if (!value) throw new BizError(t('apiKeyInvalid'), 401);

		const keyHash = await sha256Hex(value);
		const row = await orm(c).select().from(apiKey).where(eq(apiKey.keyHash, keyHash)).get();

		if (!row) throw new BizError(t('apiKeyInvalid'), 401);
		if (Number(row.enabled) !== 1) throw new BizError(t('apiKeyDisabled'), 403);

		const today = dayjs().format('YYYY-MM-DD');
		const usedToday = row.usedDay === today ? row.usedToday : 0;

		if (Number(row.dailyLimit) > 0 && usedToday >= Number(row.dailyLimit)) {
			throw new BizError(t('apiKeyLimitReached', {limit: row.dailyLimit}), 429);
		}

		return {row, usedToday, today};
	},

	// 记录一次调用（顺带按天重置计数）
	async touch(c, row, today, usedToday) {
		await orm(c).update(apiKey).set({
			usedToday: usedToday + 1,
			usedDay: today,
			lastUsed: dayjs().format('YYYY-MM-DD HH:mm:ss')
		}).where(eq(apiKey.keyId, row.keyId)).run();
	}
};

export default apiKeyService;
