import BizError from '../error/biz-error';
import userService from './user-service';
import emailUtils from '../utils/email-utils';
import { isDel, settingConst, userConst } from '../const/entity-const';
import JwtUtils from '../utils/jwt-utils';
import { v4 as uuidv4 } from 'uuid';
import KvConst from '../const/kv-const';
import constant from '../const/constant';
import userContext from '../security/user-context';
import verifyUtils from '../utils/verify-utils';
import accountService from './account-service';
import settingService from './setting-service';
import saltHashUtils from '../utils/crypto-utils';
import cryptoUtils from '../utils/crypto-utils';
import turnstileService from './turnstile-service';
import roleService from './role-service';
import regKeyService from './reg-key-service';
import dayjs from 'dayjs';
import { toUtc } from '../utils/date-uitil';
import { t } from '../i18n/i18n.js';
import verifyRecordService from './verify-record-service';
import rateLimitService from './rate-limit-service';
import reqUtils from '../utils/req-utils';
import authService from './auth-service';
import pushService from './push-service';
import auditService from './audit-service';
import totpUtils from '../utils/totp-utils';

const loginService = {

	async register(c, params, oauth = false) {

		const { email, password, token, code } = params;

		let { regKey, register, registerVerify, regVerifyCount, minEmailPrefix, emailPrefixFilter } = await settingService.query(c)

		if (oauth) {
			registerVerify = settingConst.registerVerify.CLOSE;
			register = settingConst.register.OPEN;
		}

		if (register === settingConst.register.CLOSE) {
			throw new BizError(t('regDisabled'));
		}

		// 注册限流：同一 IP 每小时最多 N 次
		if (!oauth) {
			await rateLimitService.checkRegister(c, this.clientIp(c));
		}

		if (!verifyUtils.isEmail(email)) {
			throw new BizError(t('notEmail'));
		}

		if (emailUtils.getName(email).length < minEmailPrefix) {
			throw new BizError(t('minEmailPrefix', { msg: minEmailPrefix } ));
		}

		if (emailPrefixFilter.some(content => emailUtils.getName(email).includes(content)))  {
			throw new BizError(t('banEmailPrefix'));
		}

		if (emailUtils.getName(email).length > 64) {
			throw new BizError(t('emailLengthLimit'));
		}

		if (password.length > 30) {
			throw new BizError(t('pwdLengthLimit'));
		}

		if (password.length < 6) {
			throw new BizError(t('pwdMinLength'));
		}

		if (!c.env.domain.includes(emailUtils.getDomain(email))) {
			throw new BizError(t('notEmailDomain'));
		}

		let type = null;
		let regKeyId = 0

		if (regKey === settingConst.regKey.OPEN) {
			const result = await this.handleOpenRegKey(c, regKey, code)
			type = result?.type
			regKeyId = result?.regKeyId
		}

		if (regKey === settingConst.regKey.OPTIONAL) {
			const result = await this.handleOpenOptional(c, regKey, code)
			type = result?.type
			regKeyId = result?.regKeyId
		}

		const accountRow = await accountService.selectByEmailIncludeDel(c, email);

		if (accountRow && accountRow.isDel === isDel.DELETE) {
			throw new BizError(t('isDelUser'));
		}

		if (accountRow) {
			throw new BizError(t('isRegAccount'));
		}

		let defType = null

		if (!type) {
			const roleRow = await roleService.selectDefaultRole(c);
			defType = roleRow.roleId
		}


		const roleRow = await roleService.selectById(c, type || defType);

		if(!roleService.hasAvailDomainPerm(roleRow.availDomain, email)) {

			if (type) {
				throw new BizError(t('noDomainPermRegKey'),403)
			}

			if (defType) {
				throw new BizError(t('noDomainPermReg'),403)
			}

		}

		let regVerifyOpen = false

		if (registerVerify === settingConst.registerVerify.OPEN) {
			regVerifyOpen = true
			await turnstileService.verify(c,token)
		}

		if (registerVerify === settingConst.registerVerify.COUNT) {
			regVerifyOpen = await verifyRecordService.isOpenRegVerify(c, regVerifyCount);
			if (regVerifyOpen) {
				await turnstileService.verify(c,token)
			}
		}

		const { salt, hash } = await saltHashUtils.hashPassword(password);

		let consumedCode = null
		const usingRegKey = regKey !== settingConst.regKey.CLOSE && type

		if (usingRegKey && !await regKeyService.consumeCount(c, code)) {
			if (regKey === settingConst.regKey.OPEN) {
				throw new BizError(t('noRegKeyCount'))
			}
			type = null
			regKeyId = 0
			defType = await this.useDefaultRole(c, email)
		}

		if (usingRegKey && type) {
			consumedCode = code
		}

		let userId

		try {
			userId = await userService.insert(c, { email, regKeyId, password: hash, salt, type: type || defType });
			await accountService.insert(c, { userId: userId, email, name: emailUtils.getName(email) });
		} catch (error) {
			if (consumedCode) {
				await regKeyService.restoreCount(c, consumedCode)
			}
			throw error
		}

		await userService.updateUserInfo(c, userId, true);

		if (registerVerify === settingConst.registerVerify.COUNT && !regVerifyOpen) {
			const row = await verifyRecordService.increaseRegCount(c);
			return {regVerifyOpen: row.count >= regVerifyCount}
		}

		return {regVerifyOpen}

	},

	async registerVerify() {

	},

	async handleOpenRegKey(c, regKey, code) {

		if (!code) {
			throw new BizError(t('emptyRegKey'));
		}

		const regKeyRow = await regKeyService.selectByCode(c, code);

		if (!regKeyRow) {
			throw new BizError(t('notExistRegKey'));
		}

		if (regKeyRow.count <= 0) {
			throw new BizError(t('noRegKeyCount'));
		}

		if (!toUtc(regKeyRow.expireTime).isAfter(toUtc())) {
			throw new BizError(t('regKeyExpire'));
		}

		return { type: regKeyRow.roleId, regKeyId: regKeyRow.regKeyId };
	},

	async useDefaultRole(c, email) {
		const defaultRole = await roleService.selectDefaultRole(c)
		if (!roleService.hasAvailDomainPerm(defaultRole.availDomain, email)) {
			throw new BizError(t('noDomainPermReg'), 403)
		}
		return defaultRole.roleId
	},

	async handleOpenOptional(c, regKey, code) {

		if (!code) {
			return null
		}

		const regKeyRow = await regKeyService.selectByCode(c, code);

		if (!regKeyRow) {
			return null
		}

		if (regKeyRow.count <= 0 || !toUtc(regKeyRow.expireTime).isAfter(toUtc())) {
			return null
		}

		return { type: regKeyRow.roleId, regKeyId: regKeyRow.regKeyId };
	},

	// 记录密码错误次数，达到阈值后锁定 15 分钟
	async recordLoginFail(c, email) {
		const key = 'login_fail:' + String(email || '').toLowerCase();
		const current = Number(await c.env.kv.get(key)) || 0;
		const next = current + 1;
		const limit = Number(c.env.login_fail_limit) > 0 ? Number(c.env.login_fail_limit) : 5;

		await c.env.kv.put(key, String(next), {expirationTtl: 15 * 60});

		if (next >= limit) {
			await c.env.kv.put('login_lock:' + String(email || '').toLowerCase(),
				String(Date.now() + 15 * 60 * 1000), {expirationTtl: 16 * 60});
		}
	},

	// 新设备/新 IP 登录提醒：推送 + （可选）邮件；同一设备指纹只提醒一次
	async checkNewDevice(c, userRow) {
		const ua = reqUtils.getUserAgent(c);
		const ip = this.clientIp(c);
		const fingerprint = [ua.browser || '-', ua.os || '-', (ip || '').split('.').slice(0, 3).join('.')].join('|');
		const key = 'login_device:' + userRow.userId;

		const known = await c.env.kv.get(key, {type: 'json'});
		const list = Array.isArray(known) ? known : [];

		if (list.includes(fingerprint)) {
			return false;
		}

		list.push(fingerprint);
		await c.env.kv.put(key, JSON.stringify(list.slice(-50)), {expirationTtl: 365 * 24 * 60 * 60});

		// 首次登录（只有 1 个设备）不用提醒
		if (list.length <= 1) return false;

		const time = dayjs().format('YYYY-MM-DD HH:mm:ss');
		await pushService.notify(c, userRow.userId, {
			title: '新设备登录提醒',
			body: (ua.browser || '未知浏览器') + ' · ' + (ua.os || '未知系统') + ' · ' + ip + ' · ' + time,
			url: '/settings',
			tag: 'login-alert'
		}).catch(() => 0);

		await auditService.log(c, 'login:new-device', userRow.email, {browser: ua.browser, os: ua.os, ip},
			{userId: userRow.userId, email: userRow.email});

		return true;
	},

	// Cloudflare 下取真实客户端 IP
	clientIp(c) {
		return c.req.header('cf-connecting-ip')
			|| c.req.header('x-real-ip')
			|| (c.req.header('x-forwarded-for') || '').split(',')[0].trim()
			|| '-';
	},

	async login(c, params, noVerifyPwd = false) {

		const { email, password, token } = params;

		if ((!email || !password) && !noVerifyPwd) {
			throw new BizError(t('emailAndPwdEmpty'));
		}

		if (!noVerifyPwd) {
			// 登录限流：同一账号 + IP 5 分钟内最多 N 次，防密码爆破
			await rateLimitService.checkLogin(c, email, this.clientIp(c));

			const { loginVerify, loginVerifyCount = 1 } = await settingService.query(c);
			if (loginVerify === settingConst.loginVerify.OPEN ||
				(loginVerify === settingConst.loginVerify.COUNT && !await verifyRecordService.consumeLoginAttempt(c, loginVerifyCount))) {
				await turnstileService.verify(c, token);
			}
		}

		const userRow = await userService.selectByEmailIncludeDel(c, email);

		if (!userRow) {
			throw new BizError(t('notExistUser'));
		}

		if(userRow.isDel === isDel.DELETE) {
			throw new BizError(t('isDelUser'));
		}

		if(userRow.status === userConst.status.BAN) {
			throw new BizError(t('isBanUser'));
		}

		// 连续失败锁定：同一账号失败 N 次后锁一段时间，避免被慢慢试密码
		const lockKey = 'login_lock:' + String(email).toLowerCase();
		if (!noVerifyPwd) {
			const locked = await c.env.kv.get(lockKey);
			if (locked) {
				const left = Math.max(1, Math.ceil((Number(locked) - Date.now()) / 60000));
				await auditService.log(c, 'login:locked', String(email), {minutes: left}, {email: String(email)});
				throw new BizError(t('loginLocked', {minutes: left}), 403);
			}
		}

		if (!await cryptoUtils.verifyPassword(password, userRow.salt, userRow.password) && !noVerifyPwd) {
			await this.recordLoginFail(c, email);
			await auditService.log(c, 'login:fail', String(email), {reason: 'password'}, {email: String(email)});
			throw new BizError(t('IncorrectPwd'));
		}

		// 两步验证：密码通过后还要 TOTP 验证码
		if (!noVerifyPwd && Number(userRow.totpEnabled) === 1) {
			const totpCode = String(params.totpCode || '').replace(/\s+/g, '');

			if (!totpCode) {
				// 前端据此弹出验证码输入框
				return { needTotp: true };
			}

			const okTotp = await totpUtils.verify(userRow.totpSecret, totpCode);
			// 6 位以外的输入当作恢复码：验证通过后即作废
			const okRecovery = !okTotp && totpCode.length > 6
				? await authService.consumeRecoveryCode(c, userRow.userId, totpCode)
				: false;

			if (!okTotp && !okRecovery) {
				await auditService.log(c, 'login:totp-fail', String(email), '', {email: String(email)});
				throw new BizError(t('totpCodeInvalid'), 401);
			}

			if (okRecovery) {
				await auditService.log(c, 'login:recovery-code', String(email), '', {email: String(email)});
			}
		}

		const uuid = uuidv4();
		const jwt = await JwtUtils.generateToken(c,{ userId: userRow.userId, token: uuid, gen: constant.AUTH_GEN });

		let authInfo = await c.env.kv.get(KvConst.AUTH_INFO + userRow.userId, { type: 'json' });

		if (authInfo && (authInfo.user.email === userRow.email)) {

			if (authInfo.tokens.length > 10) {
				authInfo.tokens.shift();
			}

			authInfo.tokens.push(uuid);

		} else {

			authInfo = {
				tokens: [],
				user: userRow,
				refreshTime: dayjs().toISOString()
			};

			authInfo.tokens.push(uuid);

		}

		// 记录每个会话的来源信息，便于「登录设备」里识别与踢出。
		// 注意：必须从当前请求头解析，userRow 里的字段是上一次登录写的，登录这一刻还是旧值。
		if (!authInfo.sessions) authInfo.sessions = {};
		const ua = reqUtils.getUserAgent(c);
		const nowIso = dayjs().toISOString();
		authInfo.sessions[uuid] = {
			ip: this.clientIp(c),
			device: ua.device || '',
			browser: ua.browser || '',
			os: ua.os || '',
			time: nowIso,
			last: nowIso
		};

		await userService.updateUserInfo(c, userRow.userId);

		// 登录成功：清掉失败计数
		if (!noVerifyPwd) {
			await c.env.kv.delete('login_lock:' + String(email).toLowerCase());
			await c.env.kv.delete('login_fail:' + String(email).toLowerCase());
		}

		// 新设备登录提醒（同设备不重复打扰）
		await this.checkNewDevice(c, userRow).catch(e => console.warn('new device check failed: ' + (e?.message || e)));

		await auditService.log(c, 'login:success', String(email),
			{device: reqUtils.getUserAgent(c).browser},
			{userId: userRow.userId, email: String(email)});

		await c.env.kv.put(KvConst.AUTH_INFO + userRow.userId, JSON.stringify(authInfo), { expirationTtl: constant.TOKEN_EXPIRE });
		return { token: jwt };
	},

	async logout(c, userId) {
		const token = await userContext.getToken(c);
		const authInfo = await c.env.kv.get(KvConst.AUTH_INFO + userId, { type: 'json' });
		const index = authInfo.tokens.findIndex(item => item === token);
		if (index > -1) authInfo.tokens.splice(index, 1);
		if (authInfo.sessions) delete authInfo.sessions[token];
		await c.env.kv.put(KvConst.AUTH_INFO + userId, JSON.stringify(authInfo), { expirationTtl: constant.TOKEN_EXPIRE });
	}

};

export default loginService;
