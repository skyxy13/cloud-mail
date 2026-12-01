import { t } from '../i18n/i18n';
import BizError from '../error/biz-error';

// 基于 KV 的固定窗口限流（近似即可，用于防滥用/防刷）
// KV 是最终一致的，计数会有少量偏差，但足以挡住脚本刷量
const rateLimitService = {

	// 从环境变量读限制，未配置时用默认值；0 表示关闭该类限流
	limit(c, key, fallback) {
		const raw = c.env?.[key];
		if (raw === undefined || raw === null || raw === '') return fallback;
		const num = Number(raw);
		if (!Number.isFinite(num) || num < 0) return fallback;
		return Math.floor(num);
	},

	// 滑动窗口：当前窗口 + 上一窗口计数按时间加权，减少固定窗口的边界突刺
	async hitSliding(c, name, identity, limit, windowSeconds) {
		if (!limit || limit <= 0 || !identity) return {ok: true, remaining: limit};

		const nowMs = Date.now();
		const now = Math.floor(nowMs / 1000);
		const bucket = Math.floor(now / windowSeconds);
		const elapsed = (nowMs % (windowSeconds * 1000)) / (windowSeconds * 1000);

		const currentKey = 'rate:' + name + ':' + identity + ':' + bucket;
		const prevKey = 'rate:' + name + ':' + identity + ':' + (bucket - 1);

		const current = Number(await c.env.kv.get(currentKey)) || 0;
		const previous = Number(await c.env.kv.get(prevKey)) || 0;

		// 上一窗口的权重随时间线性衰减
		const weighted = previous * (1 - elapsed) + current;
		const retryAfter = Math.max(1, Math.ceil(windowSeconds * (1 - elapsed)));

		if (weighted >= limit) {
			return {ok: false, current, retryAfter};
		}

		await c.env.kv.put(currentKey, String(current + 1), {expirationTtl: Math.max(windowSeconds * 2, 60)});
		return {ok: true, current: current + 1, remaining: Math.max(0, Math.floor(limit - weighted - 1))};
	},

	async checkSliding(c, name, identity, limit, windowSeconds) {
		const result = await this.hitSliding(c, name, identity, limit, windowSeconds);
		if (!result.ok) {
			throw new BizError(t('rateLimited', {seconds: result.retryAfter}), 429);
		}
		return result;
	},

	async hit(c, name, identity, limit, windowSeconds) {
		if (!limit || limit <= 0 || !identity) return { ok: true, remaining: limit };

		const now = Math.floor(Date.now() / 1000);
		const bucket = Math.floor(now / windowSeconds);
		const kvKey = 'rate:' + name + ':' + identity + ':' + bucket;
		const retryAfter = windowSeconds - (now % windowSeconds);

		const current = Number(await c.env.kv.get(kvKey)) || 0;
		if (current >= limit) {
			return { ok: false, current, retryAfter };
		}

		await c.env.kv.put(kvKey, String(current + 1), { expirationTtl: Math.max(windowSeconds * 2, 60) });
		return { ok: true, current: current + 1, remaining: Math.max(0, limit - current - 1) };
	},

	// 命中限制时抛业务异常
	async check(c, name, identity, limit, windowSeconds) {
		const result = await this.hit(c, name, identity, limit, windowSeconds);
		if (!result.ok) {
			throw new BizError(t('rateLimited', { seconds: result.retryAfter }), 429);
		}
		return result;
	},

	// 发信：按邮箱和用户两层限流（次数/分钟）
	async checkSend(c, accountEmail, userId) {
		const perAccount = this.limit(c, 'send_rate_limit', 30);
		const perUser = this.limit(c, 'send_rate_limit_user', 120);

		if (perAccount > 0) {
			await this.checkSliding(c, 'send-account', String(accountEmail || '').toLowerCase(), perAccount, 60);
		}
		if (perUser > 0) {
			await this.checkSliding(c, 'send-user', String(userId), perUser, 60);
		}
	},

	// 添加邮箱：每个用户每分钟 N 次
	async checkAddAccount(c, userId) {
		const limit = this.limit(c, 'add_account_rate_limit', 10);
		await this.check(c, 'add-account', String(userId), limit, 60);
	},

	// 登录：按 账号+IP，5 分钟内最多 N 次（防爆破）
	async checkLogin(c, email, ip) {
		const limit = this.limit(c, 'login_rate_limit', 10);
		await this.checkSliding(c, 'login', String(email || '').toLowerCase() + '|' + (ip || '-'), limit, 300);
	},

	// 注册：按 IP 每小时 N 次
	async checkRegister(c, ip) {
		const limit = this.limit(c, 'register_rate_limit', 10);
		await this.check(c, 'register', String(ip || '-'), limit, 3600);
	}
};

export default rateLimitService;
