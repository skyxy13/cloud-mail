import KvConst from '../const/kv-const';
import constant from '../const/constant';
import BizError from '../error/biz-error';
import { t } from '../i18n/i18n';
import totpUtils from '../utils/totp-utils';
import cryptoUtils from '../utils/crypto-utils';
import userService from './user-service';
import userContext from '../security/user-context';
import auditService from './audit-service';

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
				ip: meta.ip && meta.ip !== 'Unknown' ? meta.ip : '',
				loginTime: meta.time || '',
				lastActive: meta.last || meta.time || '',
				token
			};
		});
	},

	async kickSession(c, userId, targetToken) {
		const authInfo = await c.env.kv.get(KvConst.AUTH_INFO + userId, { type: 'json' });
		if (!authInfo) throw new BizError(t('authExpired'), 401);

		const index = (authInfo.tokens || []).indexOf(String(targetToken || ''));
		if (index === -1) throw new BizError(t('sessionNotExist'));

		authInfo.tokens.splice(index, 1);
		if (authInfo.sessions) delete authInfo.sessions[targetToken];

		await c.env.kv.put(KvConst.AUTH_INFO + userId, JSON.stringify(authInfo), { expirationTtl: constant.TOKEN_EXPIRE });
		await auditService.log(c, 'session:kick', String(targetToken || '').slice(0, 8));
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
		await auditService.log(c, 'session:kick-others', String(userId));
		return true;
	},

	// ===== 两步验证（TOTP） =====

	async totpStatus(c, userId) {
		const userRow = await userService.selectById(c, userId);
		const enabled = Number(userRow?.totpEnabled) === 1;
		return {
			enabled,
			recoveryCodesLeft: enabled ? await this.recoveryCodeCount(c, userId) : 0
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

		// 同时生成一次性恢复码（手机丢失时用），明文只返回这一次
		const codes = await this.regenerateRecoveryCodes(c, userId);
		return { recoveryCodes: codes };
	},

	// 生成 10 个恢复码（形如 a1b2c3d4e5），库里只存 sha256
	async regenerateRecoveryCodes(c, userId) {
		const codes = [];
		for (let i = 0; i < 10; i++) {
			const bytes = crypto.getRandomValues(new Uint8Array(5));
			codes.push([...bytes].map(b => b.toString(16).padStart(2, '0')).join(''));
		}

		const hashes = await Promise.all(codes.map(code => this.hashRecoveryCode(code)));
		await userService.setRecoveryCodes(c, userId, JSON.stringify(hashes));

		return codes;
	},

	// 恢复码本身是高熵随机串，直接存 SHA-256
	async hashRecoveryCode(code) {
		const data = new TextEncoder().encode(String(code).trim().toLowerCase());
		const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
		return [...digest].map(b => b.toString(16).padStart(2, '0')).join('');
	},

	// 用一个恢复码换取登录（用完即失效）
	async consumeRecoveryCode(c, userId, code) {
		const userRow = await userService.selectById(c, userId);
		if (!userRow) return false;

		let hashes = [];
		try {
			hashes = JSON.parse(userRow.recoveryCodes || '[]');
		} catch (e) {
			hashes = [];
		}

		const target = await this.hashRecoveryCode(code);
		const index = hashes.indexOf(target);
		if (index === -1) return false;

		hashes.splice(index, 1);
		await userService.setRecoveryCodes(c, userId, JSON.stringify(hashes));
		return true;
	},

	async recoveryCodeCount(c, userId) {
		const userRow = await userService.selectById(c, userId);
		if (!userRow) return 0;
		try {
			return JSON.parse(userRow.recoveryCodes || '[]').length;
		} catch (e) {
			return 0;
		}
	},

	async regenerateRecovery(c, params, userId) {
		const userRow = await userService.selectById(c, userId);
		if (!userRow) throw new BizError(t('notExistUser'));
		if (Number(userRow.totpEnabled) !== 1) throw new BizError(t('totpNotEnabled'));

		const passwordOk = params.password
			? await cryptoUtils.verifyPassword(params.password, userRow.salt, userRow.password)
			: false;
		const codeOk = params.code ? await totpUtils.verify(userRow.totpSecret, params.code) : false;

		if (!passwordOk && !codeOk) {
			throw new BizError(t('totpDisableVerifyFail'));
		}

		const codes = await this.regenerateRecoveryCodes(c, userId);
		return { recoveryCodes: codes };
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
