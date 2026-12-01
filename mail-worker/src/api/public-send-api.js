import app from '../hono/hono';
import result from '../model/result';
import apiKeyService from '../service/api-key-service';
import emailService from '../service/email-service';
import accountService from '../service/account-service';
import BizError from '../error/biz-error';
import { t } from '../i18n/i18n';
import emailUtils from '../utils/email-utils';
import rateLimitService from '../service/rate-limit-service';
import auditService from '../service/audit-service';

// POST /public/send —— 用 API Key 发信（Header: X-API-Key: cm_xxx）
app.post('/public/send', async (c) => {
	const secret = c.req.header('x-api-key') || (c.req.header('authorization') || '').replace(/^Bearer\s+/i, '');
	const {row, usedToday, today} = await apiKeyService.verify(c, secret);

	// 对外接口另外做一层每分钟限流（每日额度之外），避免单个 Key 短时间内刷爆服务商
	const perMinute = rateLimitService.limit(c, 'api_key_rate_limit', 60);
	await rateLimitService.checkSliding(c, 'apikey-send', String(row.keyId), perMinute, 60);

	const params = await c.req.json();
	const from = String(params.from || '').trim().toLowerCase();
	if (!from || !from.includes('@')) throw new BizError(t('notEmail'));

	// Key 限定了域名时必须匹配
	if (row.domain && emailUtils.getDomain(from) !== row.domain) {
		throw new BizError(t('apiKeyDomainDenied', {domain: row.domain}), 403);
	}

	// 发件邮箱必须属于 Key 的所有者
	const accountRow = await accountService.selectByEmailIncludeDel(c, from);
	if (!accountRow || accountRow.userId !== row.userId || Number(accountRow.isDel) === 1) {
		throw new BizError(t('apiKeyFromNotOwned'), 403);
	}

	const to = Array.isArray(params.to) ? params.to : [params.to].filter(Boolean);
	if (to.length === 0) throw new BizError(t('emptyEmail'));

	const sent = await emailService.send(c, {
		accountId: accountRow.accountId,
		name: params.name || accountRow.name || '',
		sendEmail: from,
		receiveEmail: to.map(item => String(item).trim()),
		ccEmail: Array.isArray(params.cc) ? params.cc : [],
		bccEmail: Array.isArray(params.bcc) ? params.bcc : [],
		subject: String(params.subject || '').slice(0, 200),
		content: String(params.html || params.content || ''),
		text: String(params.text || ''),
		replyTo: String(params.replyTo || ''),
		manyType: 'together',
		attachments: []
	}, row.userId);

	await apiKeyService.touch(c, row, today, usedToday);

	// 外部调用留痕（谁用哪个 Key、发给谁、多少封）
	await auditService.log(c, 'apikey:send', from, {
		keyId: row.keyId,
		keyName: row.name,
		to: to.length,
		subject: String(params.subject || '').slice(0, 100)
	}, {userId: row.userId, email: from});

	const list = Array.isArray(sent) ? sent : (sent?.emails || []);
	return c.json(result.ok({
		sent: list.length,
		emailIds: list.map(item => item.emailId)
	}));
});
