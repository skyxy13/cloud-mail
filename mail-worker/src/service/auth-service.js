import KvConst from '../const/kv-const';
import constant from '../const/constant';
import BizError from '../error/biz-error';
import { t } from '../i18n/i18n';
import totpUtils from '../utils/totp-utils';
import userService from './user-service';
import cryptoUtils from '../utils/crypto-utils';
import userContext from '../security/user-context';

const authService = {

	// ===== 登录设备（多端会话） =====

	async sessionList(c, userId) {
		const authInfo = await c.env.kv.get(KvConst.AUTH_INFO + userId, { type: 'json' });
		if (!authInfo) return [];

		const currentToken = await userContext.getToken(c);
		const sessions = authInfo.sessions || {};

		return (authInfo.tokens || []).map(token => {
			const meta = sessions[token] || {};
			return {
				// 只回传脱敏后的 token 指纹，前端用来踢人
				tokenFingerprint: token.slice(0, 8),
				current: token === currentToken,
				device: meta.device || '',
				browser: meta.browser || '',
				os: meta.os || '',
				ip: meta.ip || '',
				loginTime: meta.time || authInfo.refreshTime || '',
				token
			};
		}).map(({ token, ...rest }) => ({ ...rest, token: token }));
	},

	async kickSession(c, userId, targetToken) {
		const authInfo = await c.env.kv.get(KvConst.AUTH_INFO + userId, { type: 'json' });
		if (!authInfo) throw new BizError(t('authExpired'), 401);

		const index = (authInfo.tokens || []).indexOf(String(targetToken || ''));
		if (index === -1) throw new BizError(t('sessionNotExist'));

		authInfo.tokens.splice(index, 1);
		if (authInfo.sessions) delete authInfo.sessions[targetToken];

		await c.env.kv.put(KvConst.AUTH_INFO + userId, JSON.stringify(authInfo), { expirationTtl: constant.TOKEN_EXPIRE });
		return true;
	},

	async kickOthers(c, userId) {
		const authInfo = await c.env.kv.get(KvConst.AUTH_INFO + userId, { type: 'json' });
		if (!authInfo) throw new BizError(t('authExpired'), 401);

		const currentToken = await userContext.getToken(c);
		authInfo.tokens = (authInfo.tokens || []).filter(token => token === currentToken);

		if (authInfo.sessions) {
			const nextSessions = {};
			if (authInfo.sessions[currentToken]) nextSessions[currentToken] = authInfo.sessions[currentToken];
			authInfo.sessions = nextSessions;
		}

		await c.env.kv.put(KvConst.AUTH_INFO + userId, JSON.stringify(authInfo), { expirationTtl: constant.TOKEN_EXPIRE });
		return true;
	},

	// ===== 两步验证（TOTP） =====

	async totpStatus(c, userId) {
		const userRow = await userService.selectById(c, userId);
		return {
			enabled: Number(userRow?.totpEnabled) === 1,
			secret: Number(userRow?.totpEnabled) === 1 ? '' : ''
		};
	},

	// 生成密钥（不落库），前端拿去扫码/手动输入，确认后再提交启用
	async setupTotp(c, userId) {
		const userRow = await userService.selectById(c, userId);
		if (!userRow) throw new BizError(t('notExistUser'));

		const secret = totpUtils.generateSecret();
		return {
			secret,
			otpauth: totpUtils.otpauthUri(secret, userRow.email),
			issuer: 'Cloud Mail'
		};
	},

	async enableTotp(c, params, userId) {
		const userRow = await userService.selectById(c, userId);
		if (!userRow) throw new BizError(t('notExistUser'));

		const secret = String(params.secret || '').toUpperCase().replace(/\s+/g, '');
		if (!secret) throw new BizError(t('totpSecretEmpty'));

		if (!await totpUtils.verify(secret, params.code)) {
			throw new BizError(t('totpCodeInvalid'));
		}

		await userService.setTotp(c, userId, secret, 1);
		return true;
	},

	async disableTotp(c, params, userId) {
		const userRow = await userService.selectById(c, userId);
		if (!userRow) throw new BizError(t('notExistUser'));

		if (Number(userRow.totpEnabled) === 1) {
			// 关闭时要求输入密码或当前验证码，避免别人拿手机就能关
			const passwordOk = params.password
				? await cryptoUtils.verifyPassword(params.password, userRow.salt, userRow.password)
				: false;
			const codeOk = params.code ? await totpUtils.verify(userRow.totpSecret, params.code) : false;

			if (!passwordOk && !codeOk) {
				throw new BizError(t('totpDisableVerifyFail'));
			}
		}

		await userService.setTotp(c, userId, '', 0);
		return true;
	}
};

export default authService;
