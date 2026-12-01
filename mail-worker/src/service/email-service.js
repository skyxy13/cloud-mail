import orm from '../entity/orm';
import email from '../entity/email';
import { emailListColumns, emailBriefColumns, EMAIL_LIST_TEXT_LEN } from '../lib/email-list-columns';
import { attConst, emailConst, isDel, settingConst } from '../const/entity-const';
import { and, desc, eq, gt, inArray, notInArray, lt, count, asc, sql, ne, or, like, lte, gte } from 'drizzle-orm';
import { star } from '../entity/star';
import settingService from './setting-service';
import accountService from './account-service';
import BizError from '../error/biz-error';
import emailUtils from '../utils/email-utils';
import fileUtils from '../utils/file-utils';
import { Resend } from 'resend';
import sendProviderService, { sendProviderConst } from './send-provider-service';
import storageService from './storage-service';
import attService from './att-service';
import { parseHTML } from 'linkedom';
import userService from './user-service';
import roleService from './role-service';
import user from '../entity/user';
import starService from './star-service';
import dayjs from 'dayjs';
import kvConst from '../const/kv-const';
import { t } from '../i18n/i18n'
import domainUtils from '../utils/domain-uitls';
import account from "../entity/account";
import { att } from '../entity/att';
import telegramService from './telegram-service';
import webhookService from './webhook-service';
import forwardMime from '../utils/forward-mime';
import verifyUtils from '../utils/verify-utils';
import { notifyMailWsFromContext } from '../websocket/notify';
import proxyService from './proxy-service';
import suppressionService from './suppression-service';
import r2Service from './r2-service';
import rateLimitService from './rate-limit-service';
import sendTaskService from './send-task-service';
import emailFtsService from './email-fts-service';
import labelService from './label-service';
import pushService from './push-service';
import ruleService from './rule-service';

// 发件渠道标识，写入 email.provider，便于统计与回调校验
const PROVIDER_INTERNAL = 'internal';
const PROVIDER_CLOUDFLARE = 'cloudflare';
// 分开发送时同时提交的请求数
const SEND_CONCURRENCY = 3;

const emailService = {

	async list(c, params, userId) {

		let {
			emailId,
			type,
			accountId,
			size,
			timeSort,
			allReceive,
			full,
			text,
			searchType,
			startDate,
			endDate,
			labelId,
			hasAttachment,
			unreadOnly,
		} = params;

		size = Number(size);
		type = Number(type);
		emailId = Number(emailId) || 0;
		timeSort = Number(timeSort);
		accountId = Number(accountId);
		allReceive = Number(allReceive);
		full = Number(full);

		if (isNaN(type)) {
			type = 0;
		}

		if (isNaN(accountId)) {
			throw new BizError(t('emptyAccountId'));
		}

		if (isNaN(size)) {
			size = 10;
		}

		if (isNaN(full)) {
			full = 1;
		}

		full = full === 1;

		if (size > 50) {
			size = 50;
		}

		if (isNaN(allReceive)) {
			let accountRow = await accountService.selectById(c, accountId);
			allReceive = accountRow.allReceive;
		}

		const filters = this.emailListFilters({
			userId,
			accountId,
			type,
			allReceive,
			emailId,
			timeSort,
			text,
			searchType,
			startDate,
			endDate,
			labelId,
			hasAttachment,
			unreadOnly,
		});
		const countFilters = this.emailListFilters({
			userId,
			accountId,
			type,
			allReceive,
			withCursor: false,
			text,
			searchType,
			startDate,
			endDate,
			labelId,
			hasAttachment,
			unreadOnly,
		});
		const columns = full ? emailListColumns : emailBriefColumns;

		const query = orm(c)
			.select({
				...columns,
				starId: star.starId
			})
			.from(email)
			.leftJoin(
				star,
				and(
					eq(star.emailId, email.emailId),
					eq(star.userId, userId)
				)
			)
			.innerJoin(
				account,
				eq(account.accountId, email.accountId)
			)
			.where(and(...filters));

		if (timeSort) {
			query.orderBy(asc(email.emailId));
		} else {
			query.orderBy(desc(email.emailId));
		}

		const listQuery = query.limit(size).all();

		const totalQuery = orm(c).select({ total: count() }).from(email)
			.innerJoin(
				account,
				eq(account.accountId, email.accountId)
			)
			.where(and(...countFilters))
			.get();

		const latestEmailQuery = orm(c).select({
			emailId: email.emailId,
			accountId: email.accountId,
			userId: email.userId,
		}).from(email).where(
			and(
				eq(email.userId, userId),
				eq(email.type, type),
				eq(email.isDel, isDel.NORMAL),
				allReceive ? undefined : eq(email.accountId, accountId)
			))
			.orderBy(desc(email.emailId)).limit(1).get();

		let [list, totalRow, latestEmail] = await Promise.all([listQuery, totalQuery, latestEmailQuery]);

		list = list.map(item => ({
			...item,
			isStar: item.starId != null ? 1 : 0
		}));

		if (full) {
			await this.emailAddAtt(c, list);
		} else {
			this.applyListText(list);
		}

		// 回填每封邮件的标签，供列表展示
		try {
			const labelMap = await labelService.mapByEmailIds(c, userId, list.map(item => item.emailId));
			list.forEach(item => {
				item.labels = labelMap[item.emailId] || [];
			});
		} catch (e) {
			console.warn('attach labels failed: ' + (e?.message || e));
		}

		if (!latestEmail) {
			latestEmail = {
				emailId: 0,
				accountId: accountId,
				userId: userId,
			}
		}

		return { list, total: totalRow.total, latestEmail };
	},

	toListText(item) {
		const raw = emailUtils.formatText(item.text) || emailUtils.htmlToText(item.content);
		return raw.replace(/\s+/g, ' ').trim().slice(0, EMAIL_LIST_TEXT_LEN);
	},

	applyListText(list) {
		for (const item of list) {
			item.listText = this.toListText(item);
			delete item.text;
			delete item.content;
		}
		return list;
	},

	// 时间范围先通过窄索引筛出 ID，避免逐行读取大字段之后的 create_time。
	createTimeCondition({ startDate, endDate, userId }) {
		if (!startDate && !endDate) return null;
		const parts = [];
		if (userId) parts.push(sql`e.user_id = ${userId}`);
		if (startDate) parts.push(sql`e.create_time >= ${startDate}`);
		if (endDate) parts.push(sql`e.create_time <= ${endDate}`);
		return sql`${email.emailId} IN (SELECT e.email_id FROM email AS e WHERE ${sql.join(parts, sql` AND `)})`;
	},

	// 两个地址分别扫描各自的索引；UNION 去重，避免同时命中时重复计数。
	// 显式指定索引，避免 D1 为 UNION 合并排序而改用表扫描。
	emailAddressCondition(pattern) {
		return sql`${email.emailId} IN (
			SELECT e.email_id FROM email AS e INDEXED BY idx_email_to_email_nocase WHERE e.to_email COLLATE NOCASE LIKE ${pattern}
			UNION
			SELECT e.email_id FROM email AS e INDEXED BY idx_email_send_email_nocase WHERE e.send_email COLLATE NOCASE LIKE ${pattern}
		)`;
	},

	emailListFilters({
		userId,
		accountId,
		type,
		allReceive,
		emailId,
		timeSort,
		withCursor = true,
		text,
		searchType,
		startDate,
		endDate,
		labelId,
		hasAttachment,
		unreadOnly,
	}) {
		const conditions = [
			eq(email.userId, userId),
			eq(email.type, type),
			eq(email.isDel, isDel.NORMAL),
			eq(account.isDel, isDel.NORMAL),
		];
		if (!allReceive) {
			conditions.push(eq(email.accountId, accountId));
		}
		if (withCursor && emailId) {
			conditions.push(timeSort ? gt(email.emailId, emailId) : lt(email.emailId, emailId));
		}

		if (text?.trim() && searchType) {
			const searchText = `%${text.trim()}%`;

			if (searchType === 'subject') {
				conditions.push(sql`${email.subject} COLLATE NOCASE LIKE ${searchText}`);
			}

			if (searchType === 'content') {
				conditions.push(
					or(
						sql`${email.text} COLLATE NOCASE LIKE ${searchText}`,
						sql`${email.content} COLLATE NOCASE LIKE ${searchText}`,
					)
				);
			}

			if (searchType === 'sender') {
				conditions.push(sql`${email.name} COLLATE NOCASE LIKE ${searchText}`);
			}

			if (searchType === 'senderAddress') {
				conditions.push(sql`${email.sendEmail} COLLATE NOCASE LIKE ${searchText}`);
			}

			if (searchType === 'recipientAddress') {
				conditions.push(sql`${email.toEmail} COLLATE NOCASE LIKE ${searchText}`);
			}

			if (searchType === 'full') {
				const fts = emailFtsService.matchSql(text);
				const shortFts = fts ? null : emailFtsService.matchShortSql(text);

				if (fts) {
					// 主题/正文/收发人一起搜，命中走 FTS 索引
					conditions.push(sql`${email.emailId} IN (SELECT rowid FROM email_fts WHERE email_fts MATCH ${fts.query})`);
				} else if (shortFts) {
					// 2 字以内的短词走 bigram 索引
					conditions.push(sql`${email.emailId} IN (SELECT rowid FROM email_fts_short WHERE email_fts_short MATCH ${shortFts.query})`);
				} else {
					conditions.push(or(
						sql`${email.subject} COLLATE NOCASE LIKE ${searchText}`,
						sql`${email.text} COLLATE NOCASE LIKE ${searchText}`
					));
				}
			}
		}

		// 只显示有附件的邮件
		if (Number(hasAttachment) === 1) {
			conditions.push(sql`${email.emailId} IN (SELECT email_id FROM attachments)`);
		}

		// 只看未读
		if (Number(unreadOnly) === 1) {
			conditions.push(eq(email.unread, 0));
		}

		// 按标签过滤
		if (Number(labelId) > 0) {
			conditions.push(sql`${email.emailId} IN (SELECT email_id FROM email_label_rel WHERE label_id = ${Number(labelId)} AND user_id = ${userId})`);
		}

		const timeCond = this.createTimeCondition({ startDate, endDate, userId });
		if (timeCond) conditions.push(timeCond);

		return conditions;
	},

	allEmailListFilters({ emailId, name, subject, accountEmail, userEmail, type, timeSort, withCursor = true, text, searchType, startDate, endDate }) {
		const conditions = [
			ne(email.status, emailConst.status.SAVING)
		];

		if (type === 'send') {
			conditions.push(eq(email.type, emailConst.type.SEND));
		}

		if (type === 'receive') {
			conditions.push(eq(email.type, emailConst.type.RECEIVE));
		}

		if (type === 'delete') {
			conditions.push(eq(email.isDel, isDel.DELETE));
		}

		if (type === 'noone') {
			conditions.push(eq(email.status, emailConst.status.NOONE));
		}

		if (userEmail) {
			conditions.push(sql`${user.email} COLLATE NOCASE LIKE ${userEmail + '%'}`);
		}

		if (accountEmail) {
			conditions.push(this.emailAddressCondition(accountEmail + '%'));
		}

		if (name) {
			conditions.push(sql`${email.name} COLLATE NOCASE LIKE ${name + '%'}`);
		}

		if (subject) {
			conditions.push(sql`${email.subject} COLLATE NOCASE LIKE ${subject + '%'}`);
		}

		if (text?.trim() && searchType) {
			const searchText = `%${text.trim()}%`;

			if (searchType === 'subject') {
				conditions.push(sql`${email.subject} COLLATE NOCASE LIKE ${searchText}`);
			}

			if (searchType === 'sender') {
				conditions.push(sql`${email.name} COLLATE NOCASE LIKE ${searchText}`);
			}

			if (searchType === 'senderAddress') {
				conditions.push(sql`${email.sendEmail} COLLATE NOCASE LIKE ${searchText}`);
			}

			if (searchType === 'user') {
				conditions.push(sql`${user.email} COLLATE NOCASE LIKE ${searchText}`);
			}

			if (searchType === 'account') {
				conditions.push(this.emailAddressCondition(searchText));
			}

			if (searchType === 'full') {
				const fts = emailFtsService.matchSql(text);
				if (fts) {
					conditions.push(sql`${email.emailId} IN (SELECT rowid FROM email_fts WHERE email_fts MATCH ${fts.query})`);
				} else {
					conditions.push(or(
						sql`${email.subject} COLLATE NOCASE LIKE ${searchText}`,
						sql`${email.text} COLLATE NOCASE LIKE ${searchText}`
					));
				}
			}
		}

		const timeCond = this.createTimeCondition({ startDate, endDate });
		if (timeCond) conditions.push(timeCond);

		if (withCursor && emailId) {
			conditions.push(timeSort ? gt(email.emailId, emailId) : lt(email.emailId, emailId));
		}

		return conditions;
	},

	async delete(c, params, userId) {
		const { emailIds } = params;
		const emailIdList = emailIds.split(',').map(Number);
		const { syncDelete } = await settingService.query(c);

		if (syncDelete === settingConst.syncDelete.OPEN) {
			const owned = await orm(c).select({ emailId: email.emailId }).from(email)
				.where(and(eq(email.userId, userId), inArray(email.emailId, emailIdList)))
				.all();
			const ownedIds = owned.map(row => row.emailId);
			if (ownedIds.length) {
				await this.physicsDelete(c, { emailIds: ownedIds.join(',') });
			}
			return;
		}

		await orm(c).update(email).set({ isDel: isDel.DELETE }).where(
			and(
				eq(email.userId, userId),
				inArray(email.emailId, emailIdList)))
			.run();
	},

	async receive(c, params, cidAttList, r2domain, options = {}) {
		params.content = this.imgReplace(params.content, cidAttList, r2domain)
		const emailRow = await orm(c).insert(email).values({ ...params }).returning().get();
		await emailFtsService.index(c, emailRow);

		// 收信规则：打标签 / 标已读 / 加星标（附件由调用方在落库后保存，这里用调用方给的真实值）
		await ruleService.applyOnReceive(c, emailRow, options.hasAttachment);

		// 浏览器推送：站外来信到达时提醒用户
		this.pushNewMail(c, emailRow);

		return emailRow;
	},

	// 推送失败不影响主流程，有 waitUntil 就挂着执行
	pushNewMail(c, emailRow) {
		const promise = pushService.notifyNewMail(c, emailRow).catch(e => {
			console.warn('push new mail failed: ' + (e?.message || e));
		});

		try {
			if (c.executionCtx?.waitUntil) {
				c.executionCtx.waitUntil(promise);
			}
		} catch (e) {
			// 忽略：没有 executionCtx 时后台跑
		}
	},

	normalizeAddressList(value) {
		if (value == null || value === '') {
			return [];
		}
		const list = Array.isArray(value) ? value : [value];
		const result = [];
		const seen = new Set();
		for (const item of list) {
			const address = String(item ?? '').trim();
			if (!address) {
				continue;
			}
			if (!verifyUtils.isEmail(address)) {
				throw new BizError(t('notEmail'));
			}
			const key = address.toLowerCase();
			if (seen.has(key)) {
				continue;
			}
			seen.add(key);
			result.push(address);
		}
		return result;
	},

	// 发送入口：公共校验、参数准备、渠道选择和结果汇总。
	// 重发：把某条已发送记录按原参数重新投递一次（附件从存储读回）
	async resend(c, emailId, userId) {

		const emailRow = await this.selectById(c, emailId);

		if (!emailRow) {
			throw new BizError(t('notExistEmail'));
		}

		if (emailRow.userId !== userId) {
			throw new BizError(t('noUserEmail'), 403);
		}

		if (emailRow.type !== emailConst.type.SEND) {
			throw new BizError(t('resendOnlySent'));
		}

		const setting = await settingService.query(c);
		const { sendProviders, send } = setting;
		// refresh 写进上下文的副本里没有 domainList，这里兜底
		const domainList = Array.isArray(setting.domainList) && setting.domainList.length > 0
			? setting.domainList
			: (c.env.domain || []).map(item => '@' + item);

		if (send === settingConst.send.CLOSE) {
			throw new BizError(t('disabledSend'), 403);
		}

		const accountRow = await accountService.selectById(c, emailRow.accountId);
		if (!accountRow || accountRow.userId !== userId) {
			throw new BizError(t('noUserAccount'), 403);
		}

		// 重发同样计入发信限流
		await rateLimitService.checkSend(c, accountRow.email, userId);

		const receiveEmail = this.parseAddressList(emailRow.recipient);
		if (receiveEmail.length === 0) {
			throw new BizError(t('emptyEmail'));
		}
		const ccEmail = this.normalizeAddressList(this.parseAddressList(emailRow.cc));
		const bccEmail = this.normalizeAddressList(this.parseAddressList(emailRow.bcc));

		const domain = emailUtils.getDomain(accountRow.email);
		const providerConfig = sendProviders[domain];
		const useCloudflareEmail = !!c.env.email;
		const allInternal = [...receiveEmail, ...ccEmail, ...bccEmail].every(item => {
			return domainList.includes('@' + emailUtils.getDomain(item));
		});

		if (!allInternal) {
			await this.checkSuppression(c, [...receiveEmail, ...ccEmail, ...bccEmail]);
			await this.checkDomainQuota(c, domain, receiveEmail.length + ccEmail.length + bccEmail.length);
		}

		if (!useCloudflareEmail && !providerConfig && !allInternal) {
			throw new BizError(t('noSendProvider'));
		}

		// 附件：从 attachments 表 + 存储读回 base64
		const attachments = [];
		const attRows = await attService.selectByEmailIds(c, [emailId]);
		for (const item of attRows) {
			const obj = await r2Service.getObj(c, item.key);
			if (!obj) continue;
			const buffer = await obj.arrayBuffer();
			attachments.push({
				filename: item.filename,
				content: this.bytesToBase64(new Uint8Array(buffer)),
				type: item.mimeType || 'application/octet-stream'
			});
		}

		const sendParams = {
			name: emailRow.name,
			accountEmail: accountRow.email,
			receiveEmail,
			ccEmail,
			bccEmail,
			subject: emailRow.subject,
			text: emailRow.text,
			html: emailRow.content,
			replyTo: emailRow.replyTo || '',
			attachments,
			sendType: '',
			messageId: null
		};

		const headers = this.replyHeaders(sendParams);
		const providerAttachments = await this.toProviderAttachments(attachments);

		const groups = receiveEmail.map(address => [address]);
		let providerEmailId = null;
		let firstError = null;

		for (const group of groups) {
			try {
				const result = await sendProviderService.send(providerConfig || {}, {
					from: { email: accountRow.email, name: sendParams.name },
					to: group,
					cc: ccEmail,
					bcc: bccEmail,
					subject: sendParams.subject,
					text: sendParams.text,
					html: sendParams.html,
					replyTo: sendParams.replyTo,
					headers,
					attachments: providerAttachments
				});
				providerEmailId = providerEmailId || result.id || null;
			} catch (error) {
				firstError = error;
				break;
			}
		}

		if (firstError) {
			await orm(c).update(email).set({
				status: emailConst.status.FAILED,
				message: firstError.message || String(firstError)
			}).where(eq(email.emailId, emailId)).run();
			throw new BizError(firstError.message || String(firstError));
		}

		await orm(c).update(email).set({
			status: emailConst.status.SENT,
			message: null,
			provider: providerConfig?.provider || (useCloudflareEmail ? 'cloudflare' : emailRow.provider),
			providerEmailId,
			createTime: sql`CURRENT_TIMESTAMP`
		}).where(eq(email.emailId, emailId)).run();

		await this.addDomainQuotaUsage(c, domain, receiveEmail.length);

		const updated = await this.selectById(c, emailId);
		return updated || emailRow;
	},

	// 把直传的临时附件读回成 base64（只允许读自己上传的目录）
	async loadAttachmentKeys(c, userId, keys) {
		const list = [];

		for (const item of keys) {
			const key = String(item?.key || '');
			if (!key.startsWith('attachments/tmp/' + userId + '/')) {
				throw new BizError(t('invalidAttachment'));
			}

			const obj = await r2Service.getObj(c, key);
			if (!obj) continue;

			const bytes = new Uint8Array(await obj.arrayBuffer());
			if (bytes.length === 0) continue;

			list.push({
				filename: item.filename || key.split('/').pop(),
				content: this.bytesToBase64(bytes),
				size: bytes.length,
				contentType: item.contentType || obj.httpMetadata?.contentType || 'application/octet-stream'
			});
		}

		return list;
	},

	// 分块转 base64，避免大附件把调用栈打爆
	bytesToBase64(bytes) {
		let binary = '';
		const chunk = 0x8000;
		for (let i = 0; i < bytes.length; i += chunk) {
			binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
		}
		return btoa(binary);
	},

	// recipient/cc/bcc 在库里是 JSON 字符串
	parseAddressList(value) {
		if (!value) return [];
		if (Array.isArray(value)) return value.map(item => typeof item === 'string' ? item : item?.address).filter(Boolean);
		try {
			const parsed = JSON.parse(value);
			if (!Array.isArray(parsed)) return [];
			return parsed.map(item => typeof item === 'string' ? item : item?.address).filter(Boolean);
		} catch (e) {
			return String(value).split(',').map(item => item.trim()).filter(Boolean);
		}
	},

	async send(c, params, userId) {
		let {
			accountId, //发送账号id
			name, //发件人名字
			sendType, //发件类型
			emailId, //邮件id，如果是回复邮件会带
			receiveEmail, //收件人邮箱
			ccEmail, //抄送
			bccEmail, //密送
			text, //邮件纯文本
			content, //邮件内容
			subject, //邮件标题
			replyTo, //独立回复地址（Reply-To）
			attachments = [], //附件（base64，兼容旧前端）
			attachmentKeys = [] //直传的附件 key（新前端）
		} = params;

		replyTo = this.normalizeReplyTo(replyTo);

		ccEmail = this.normalizeAddressList(ccEmail);
		bccEmail = this.normalizeAddressList(bccEmail);
		const takenAddress = new Set((receiveEmail || []).map(item => String(item).toLowerCase()));
		ccEmail = ccEmail.filter(address => !takenAddress.has(address.toLowerCase()));
		ccEmail.forEach(address => takenAddress.add(address.toLowerCase()));
		bccEmail = bccEmail.filter(address => !takenAddress.has(address.toLowerCase()));

		const setting = await settingService.query(c);
		const { sendProviders, r2Domain, send } = setting;
		// refresh() 写进上下文的副本里没有 domainList，这里兜底
		const domainList = Array.isArray(setting.domainList) && setting.domainList.length > 0
			? setting.domainList
			: (c.env.domain || []).map(item => '@' + item);

		// 直传附件：按 key 从存储读回，转成和 base64 一致的内部结构
		if (Array.isArray(attachmentKeys) && attachmentKeys.length > 0) {
			attachments = [...await this.loadAttachmentKeys(c, userId, attachmentKeys), ...attachments];
		}

		// 引用正文里的 /proxy?url= 还原成原始外链再发。
		content = proxyService.restoreHtml(content);
		let { imageDataList, html } = await attService.toImageUrlHtml(c, content);

		//判断是否关闭发件功能
		if (send === settingConst.send.CLOSE) {
			throw new BizError(t('disabledSend'), 403);
		}

		const userRow = await userService.selectById(c, userId);
		const roleRow = await roleService.selectById(c, userRow.type);

		// 分开发送不带抄送和密送。
		const separate = params.manyType === 'divide';
		if (separate) {
			ccEmail = [];
			bccEmail = [];
		}
		const copyCount = ccEmail.length + bccEmail.length;
		const quotaCount = receiveEmail.length + copyCount;

		//判断接收方是不是全部为站内邮箱
		const allInternal = [...receiveEmail, ...ccEmail, ...bccEmail].every(email => {
			const domain = '@' + emailUtils.getDomain(email);
			return domainList.includes(domain);
		});

		if (c.env.admin !== userRow.email) {

			//发件被禁用
			if (roleRow.sendType === 'ban') {
				throw new BizError(t('bannedSend'), 403);
			}

			//发件被禁用
			if (roleRow.sendType === 'internal' && !allInternal) {
				throw new BizError(t('onlyInternalSend'), 403);
			}

		}

		//如果不是管理员，权限设置了发送次数
		if (c.env.admin !== userRow.email && roleRow.sendCount) {

			if (userRow.sendCount >= roleRow.sendCount) {
				if (roleRow.sendType === 'day') throw new BizError(t('daySendLimit'), 403);
				if (roleRow.sendType === 'count') throw new BizError(t('totalSendLimit'), 403);
			}

			if (userRow.sendCount + quotaCount > roleRow.sendCount) {
				if (roleRow.sendType === 'day') throw new BizError(t('daySendLack'), 403);
				if (roleRow.sendType === 'count') throw new BizError(t('totalSendLack'), 403);
			}

		}

		const accountRow = await accountService.selectById(c, accountId);

		if (!accountRow) {
			throw new BizError(t('senderAccountNotExist'));
		}

		// 管理员可以代任意邮箱发信：记录归属该邮箱所有者，方便在其「已发送」里看到
		const isAdmin = c.env.admin === userRow.email;
		if (accountRow.userId !== userId) {
			if (!isAdmin) {
				throw new BizError(t('sendEmailNotCurUser'));
			}
			userId = accountRow.userId;
		}

		if (c.env.admin !== userRow.email) {
			//用户没有这个域名的使用权限
			if(!roleService.hasAvailDomainPerm(roleRow.availDomain, accountRow.email)) {
				throw new BizError(t('noDomainPermSend'),403)
			}

		}

		const domain = emailUtils.getDomain(accountRow.email);
		// 发信限流：按邮箱每分钟、按用户每分钟各一层，防脚本刷量
		await rateLimitService.checkSend(c, accountRow.email, userId);

		// 域名对应的发件服务配置，provider 为 resend / mailtrap / ahasend / plunk
		const providerConfig = sendProviders[domain];
		const useCloudflareEmail = !!c.env.email;

		//如果接收方存在站外邮箱，又没有发信服务
		if (!useCloudflareEmail && !providerConfig && !allInternal) {
			throw new BizError(t('noSendProvider'));
		}

		// 退信抑制名单：站外收件人命中过永久退信/投诉就不再发送
		if (!allInternal) {
			const externalRecipients = [...receiveEmail, ...ccEmail, ...bccEmail].filter(address => {
				return !domainList.includes('@' + emailUtils.getDomain(address));
			});
			await this.checkSuppression(c, externalRecipients);
		}

		// 域名每日发件配额
		await this.checkDomainQuota(c, domain, quotaCount);

		//没有发件人名字自动截取
		if (!name) {
			name = emailUtils.getName(accountRow.email);
		}

		let emailRow = {
			messageId: null
		};

		//如果是回复邮件
		if (sendType === 'reply') {

			emailRow = await this.selectById(c, emailId);

			if (!emailRow) {
				throw new BizError(t('notExistEmailReply'));
			}

		}

		const sendParams = {
			name,
			accountEmail: accountRow.email,
			receiveEmail,
			ccEmail,
			bccEmail,
			subject,
			text,
			html,
			replyTo,
			attachments: [...imageDataList, ...attachments],
			sendType,
			messageId: emailRow.messageId
		};

		if (imageDataList.length > 10) {
			throw new BizError(t('imageAttLimit'));
		}
		if (attachments.length > 10) {
			throw new BizError(t('attLimit'));
		}

		// 账户容量限制：发出去的附件也计入该邮箱容量
		const outboundBytes = sendParams.attachments.reduce((sum, item) => sum + this.attachmentBytes(item), 0);
		await storageService.checkSpace(c, setting, accountId, outboundBytes);

		if (!allInternal) {
			const perMessageCount = (separate ? 1 : receiveEmail.length) + copyCount;
			if (perMessageCount > 50) {
				throw new BizError(t('recipientLimit'));
			}

			// 服务商对单封邮件体积有硬限制，先做本地校验，避免上传后才发现超限
			if (!useCloudflareEmail) {
				this.checkAttachLimit(providerConfig, sendParams);
			}
		}

		// sendParams 用于渠道请求，saveParams 保留保存记录所需的账号、权限和附件数据。
		const context = {
			separate, allInternal, useCloudflareEmail, providerConfig, sendParams,
			saveParams: {
				accountId, userId, name, subject, text, html,
				sendEmail: accountRow.email,
				ccEmail, bccEmail,
				messageId: emailRow.messageId,
				replyTo,
				sendType, useCloudflareEmail, roleRow, r2Domain,
				imageDataList, attachments
			}
		};

		// 全部站内收件人走本地投递；存在站外收件人时优先 CF，其次域名配置的发件服务。
		let deliveries;
		if (allInternal) {
			deliveries = this.sendInternal(c, context);
		} else if (useCloudflareEmail) {
			deliveries = this.sendCloudflare(c, context);
		} else {
			deliveries = this.sendProvider(c, context);
		}

		const emailResults = [];
		let sendError = '';

		// 渠道每完成一组发送并保存记录后返回结果，后续发送失败仍保留已完成部分。
		// 注意：一起发送时渠道内部可能直接 throw（不再走 yield {error}），统一收进 sendError，
		// 否则会绕过下面的自动入队逻辑。
		try {
			for await (const delivery of deliveries) {
				if (delivery.error) {
					sendError = delivery.error.message;
					break;
				}

				emailResults.push(...delivery.emails);
			}
		} catch (error) {
			sendError = error?.message || String(error);
		}

		if (!separate) {
			if (sendError) {
				// 一起发送失败：整封入队重试（附件必须是直传 key）
				if (!allInternal && !params.fromQueue) {
					await sendTaskService.enqueue(c, {
						userId,
						accountId,
						params: {
							name, receiveEmail, ccEmail, bccEmail,
							subject, content: html, text, replyTo,
							attachments, attachmentKeys
						},
						error: sendError
					});
				}
				throw new BizError(sendError);
			}
			return emailResults;
		}

		// 分开发送只返回尚未完成的收件人，供前端保留并重试。
		const sentRecipients = emailResults.flatMap(item =>
			JSON.parse(item.recipient).map(recipient => recipient.address)
		);
		const failedRecipients = sendParams.receiveEmail.filter(address => !sentRecipients.includes(address));

		// 站外发件失败自动入队重试（断点续发）；队列里的任务不会再入队
		if (sendError && failedRecipients.length > 0 && !allInternal && !params.fromQueue) {
			await sendTaskService.enqueue(c, {
				userId,
				accountId,
				params: {
					name, receiveEmail: failedRecipients, ccEmail, bccEmail,
					subject, content: html, text, replyTo,
					attachments, attachmentKeys
				},
				error: sendError
			});
		}

		return {
			emails: emailResults,
			failedRecipients,
			error: sendError
		};
	},

	// 站内发送：普通发送共用一条发件记录，分开发送则每人一条，再写入站内收件箱。
	async *sendInternal(c, { separate, sendParams, saveParams }) {
		const recipientGroups = separate
			? sendParams.receiveEmail.map(address => [address])
			: [sendParams.receiveEmail];
		for (const receiveEmail of recipientGroups) {
			const emailResult = await this.saveSentEmail(c, { ...saveParams, receiveEmail, provider: PROVIDER_INTERNAL });
			const inboxAddresses = [...receiveEmail, ...sendParams.ccEmail, ...sendParams.bccEmail];
			const emailRowList = await this.HandleOnSiteEmail(c, inboxAddresses, emailResult, emailResult.attList);
			await this.forwardOnSiteEmail(c, emailRowList, { sendParams: { ...sendParams, receiveEmail } });
			yield { emails: [emailResult] };
		}
	},

	// CF 发送：普通发送一次提交所有收件人，分开发送逐人调用并保存结果。
	async *sendCloudflare(c, { separate, sendParams, saveParams }) {
		const recipientGroups = separate
			? sendParams.receiveEmail.map(address => [address])
			: [sendParams.receiveEmail];
		for (const receiveEmail of recipientGroups) {
			let result;
			try {
				result = await this.sendByCloudflareEmail(c, { ...sendParams, receiveEmail });
			} catch (error) {
				if (!separate) throw error;
				// 分开发送遇到渠道错误即停止，已成功的记录由入口汇总。
				yield { error: { message: error.message } };
				return;
			}
			const emailResult = await this.saveSentEmail(c, {
				...saveParams, receiveEmail, providerId: result.data.id, provider: PROVIDER_CLOUDFLARE
			});
			yield { emails: [emailResult] };
		}
	},

	// 站外发件：交给域名配置的服务商（Resend / Mailtrap / AhaSend / Plunk），分开发送时逐人提交。
	async *sendProvider(c, { separate, providerConfig, sendParams, saveParams }) {
		// Resend 提供批量接口，分开发送时一次提交可以减少请求数。
		if (separate && providerConfig.provider === sendProviderConst.RESEND) {
			if (sendParams.receiveEmail.length > 100) {
				throw new BizError(t('resendRecipientLimit'));
			}
			// 批量接口不支持附件，包含正文转换得到的内嵌附件。
			if (sendParams.attachments.length > 0) {
				throw new BizError(t('resendSeparateAttachments'));
			}
			let result;
			try {
				result = await this.sendBatchByResend(providerConfig.token, sendParams);
			} catch (error) {
				yield { error: { message: error.message } };
				return;
			}
			if (result.error) {
				yield { error: result.error };
				return;
			}
			// 严格校验模式下，批量返回的邮件 ID 按提交顺序对应各收件人。
			const batchItems = sendParams.receiveEmail.map((address, index) => ({
				receiveEmail: [address], id: result.data.data[index]?.id
			}));
			const batchEmails = [];
			for (const item of batchItems) {
				batchEmails.push(await this.saveSentEmail(c, {
					...saveParams, receiveEmail: item.receiveEmail, providerId: item.id,
					provider: sendProviderConst.RESEND
				}));
			}
			yield { emails: batchEmails };
			return;
		}

		const recipientGroups = separate
			? sendParams.receiveEmail.map(address => [address])
			: [sendParams.receiveEmail];
		// 附件只做一次 base64 转换，分开发送时各收件人复用
		const attachments = await this.toProviderAttachments(sendParams.attachments);
		const headers = this.replyHeaders(sendParams);
		// 分开发送时并发提交，避免上百封串行等待超时；普通发送只有一个分组
		const batchSize = separate ? SEND_CONCURRENCY : 1;

		for (let start = 0; start < recipientGroups.length; start += batchSize) {
			const groups = recipientGroups.slice(start, start + batchSize);
			const results = await Promise.all(groups.map(async receiveEmail => {
				try {
					const result = await sendProviderService.send(providerConfig, {
						from: { email: sendParams.accountEmail, name: sendParams.name },
						to: receiveEmail,
						cc: sendParams.ccEmail,
						bcc: sendParams.bccEmail,
						subject: sendParams.subject,
						text: sendParams.text,
						html: sendParams.html,
						replyTo: sendParams.replyTo,
						headers,
						attachments
					});
					return { receiveEmail, result };
				} catch (error) {
					return { receiveEmail, error };
				}
			}));

			const emails = [];
			let failure = null;
			for (const item of results) {
				if (item.error) {
					failure = failure || item.error;
					continue;
				}
				emails.push(await this.saveSentEmail(c, {
					...saveParams, receiveEmail: item.receiveEmail,
					providerId: item.result?.id, provider: item.result?.provider
				}));
			}

			if (emails.length > 0) yield { emails };
			if (failure) {
				// 已成功的记录先交给入口保存，再把错误抛给前端重试失败收件人
				if (!separate) throw failure;
				yield { error: { message: failure.message } };
				return;
			}
		}
	},

	// 三个渠道共用的发件记录保存：恢复正文图片 URL、保存附件并更新发送计数。
	async saveSentEmail(c, params) {
		const {
			accountId, userId, name, subject, text, html, sendEmail, receiveEmail,
			ccEmail = [], bccEmail = [], replyTo = '',
			providerId, messageId, sendType, useCloudflareEmail,
			roleRow, r2Domain, attachments, provider
		} = params;
		const imageDataList = params.imageDataList.map(item => ({
			...item, contentId: `<${item.contentId.replace(/^<|>$/g, '')}>`
		}));
		const emailData = {
			sendEmail, name, subject, text, accountId, userId,
			replyTo: replyTo || '',
			content: this.imgReplace(html, imageDataList, r2Domain),
			status: useCloudflareEmail ? emailConst.status.DELIVERED : emailConst.status.SENT,
			type: emailConst.type.SEND,
			// 各服务商返回的邮件 ID 统一存这里，供 webhook 回调更新投递状态
			providerEmailId: providerId,
			// 实际发出这封邮件的渠道，便于统计和校验回调来源
			provider: provider || PROVIDER_INTERNAL,
			recipient: JSON.stringify(receiveEmail.map(address => ({ address, name: '' }))),
			cc: JSON.stringify(ccEmail.map(address => ({ address, name: '' }))),
			bcc: JSON.stringify(bccEmail.map(address => ({ address, name: '' })))
		};
		if (sendType === 'reply') {
			emailData.inReplyTo = messageId;
			emailData.relation = messageId;
		}
		const deliveredCount = receiveEmail.length + ccEmail.length + bccEmail.length;
		if (roleRow.sendCount && roleRow.sendType !== 'internal') {
			await userService.incrUserSendCount(c, deliveredCount, userId);
		}
		await this.addDomainQuotaUsage(c, emailUtils.getDomain(sendEmail), deliveredCount);

		const emailResult = await orm(c).insert(email).values(emailData).returning().get();
		await emailFtsService.index(c, emailResult);

		if (imageDataList.length > 0) {
			await attService.saveArticleAtt(c, imageDataList, userId, accountId, emailResult.emailId);
		}

		if (attachments?.length > 0) {
			await attService.saveSendAtt(c, attachments, userId, accountId, emailResult.emailId);
		}

		const attList = await attService.selectByEmailIds(c, [emailResult.emailId]);
		emailResult.attList = attList;

		const dateStr = dayjs().format('YYYY-MM-DD');
		let daySendTotal = await c.env.kv.get(kvConst.SEND_DAY_COUNT + dateStr);

		//记录每天发件次数统计
		if (!daySendTotal) {
			await c.env.kv.put(kvConst.SEND_DAY_COUNT + dateStr, JSON.stringify(deliveredCount), { expirationTtl: 60 * 60 * 24 });
		} else  {
			daySendTotal = Number(daySendTotal) + deliveredCount
			await c.env.kv.put(kvConst.SEND_DAY_COUNT + dateStr, JSON.stringify(daySendTotal), { expirationTtl: 60 * 60 * 24 });
		}

		return emailResult;
	},

	// 附件已在 Resend 处理器中校验，批量接口为每位收件人构造独立邮件。
	async sendBatchByResend(resendToken, params) {
		const resend = new Resend(resendToken);
		const sendForm = {
			from: `${params.name} <${params.accountEmail}>`,
			subject: params.subject,
			text: params.text,
			html: params.html
		};
		if (params.sendType === 'reply' && params.messageId) {
			sendForm.headers = {
				'in-reply-to': params.messageId,
				'references': params.messageId
			};
		}
		return resend.batch.send(params.receiveEmail.map(address => ({
			...sendForm,
			to: [address],
			...(params.ccEmail.length > 0 ? { cc: params.ccEmail } : {}),
			...(params.bccEmail.length > 0 ? { bcc: params.bccEmail } : {})
		})), { batchValidation: 'strict' });
	},

	async sendByCloudflareEmail(c, params) {
		const sendForm = {
			from: { email: params.accountEmail, name: params.name },
			to: [...params.receiveEmail],
			subject: params.subject
		};

		if (params.ccEmail.length > 0) {
			sendForm.cc = [...params.ccEmail];
		}

		if (params.bccEmail.length > 0) {
			sendForm.bcc = [...params.bccEmail];
		}

		if (params.text) {
			sendForm.text = params.text;
		}

		if (params.html) {
			sendForm.html = params.html;
		}

		if (params.replyTo) {
			sendForm.reply_to = params.replyTo;
		}

		const attachments = await this.toCloudflareAttachments(params.attachments);
		if (attachments.length > 0) {
			sendForm.attachments = attachments;
		}

		if (params.sendType === 'reply' && params.messageId) {
			sendForm.headers = {
				'in-reply-to': params.messageId,
				'references': params.messageId
			};
		}

		const result = await c.env.email.send(sendForm);

		return {
			data: {
				id: result.messageId
			}
		};
	},

	// 回复邮件带上原始 Message-ID，各服务商都通过自定义头透传
	replyHeaders(params) {
		if (params.sendType !== 'reply' || !params.messageId) {
			return {};
		}
		return {
			'in-reply-to': params.messageId,
			'references': params.messageId
		};
	},

	// 统一附件结构：base64 内容、文件名、MIME 类型和内嵌 Content-ID
	async toProviderAttachments(attachments = []) {
		const result = [];

		for (const attachment of attachments) {
			const content = await this.toAttachmentBase64(attachment);
			if (!content) {
				continue;
			}

			result.push({
				filename: attachment.filename || attachment.name || 'attachment',
				content,
				contentType: attachment.contentType || attachment.mimeType || attachment.type || 'application/octet-stream',
				contentId: attachment.contentId || null
			});
		}

		return result;
	},

	normalizeReplyTo(replyTo) {
		if (!replyTo) return '';
		const value = String(replyTo).trim();
		if (!value) return '';
		if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value)) {
			throw new BizError(t('notEmail'));
		}
		return value;
	},

	// 退信抑制名单：命中说明该地址曾永久退信或被投诉
	async checkSuppression(c, emailList) {
		if (!emailList || emailList.length === 0) return;
		const blocked = await suppressionService.blocked(c, emailList);
		if (blocked.length === 0) return;
		throw new BizError(t('recipientSuppressed', {
			emails: blocked.map(item => item.email).join(', ')
		}), 403);
	},

	// 域名每日配额：limit 为 0 表示不限
	async checkDomainQuota(c, domain, count) {
		const { domainDailyQuota } = await settingService.query(c);
		const limit = Number(domainDailyQuota?.[domain]) || 0;
		if (!limit) return;

		const used = await this.domainUsedToday(c, domain);
		if (used + count > limit) {
			throw new BizError(t('domainQuotaLimit', { domain, limit, used }), 403);
		}
	},

	async domainUsedToday(c, domain) {
		const key = kvConst.DOMAIN_SEND_DAY_COUNT + domain + ':' + dayjs.utc().format('YYYY-MM-DD');
		return Number(await c.env.kv.get(key)) || 0;
	},

	async addDomainQuotaUsage(c, domain, count) {
		if (!domain || !count) return;
		const key = kvConst.DOMAIN_SEND_DAY_COUNT + domain + ':' + dayjs.utc().format('YYYY-MM-DD');
		const used = Number(await c.env.kv.get(key)) || 0;
		await c.env.kv.put(key, String(used + count), { expirationTtl: 60 * 60 * 48 });
	},

	// 单封邮件体积校验：正文 + 附件（未编码前的字节数）不能超过服务商限制
	checkAttachLimit(providerConfig, sendParams) {
		const limit = sendProviderService.limits(providerConfig.provider);
		const count = sendParams.attachments.length;

		if (count > limit.maxAttachments) {
			throw new BizError(t('attachCountLimit', { provider: limit.name, count: limit.maxAttachments }));
		}

		const total = this.textBytes(sendParams.html) + this.textBytes(sendParams.text)
			+ sendParams.attachments.reduce((sum, item) => sum + this.attachmentBytes(item), 0);

		if (total > limit.maxTotalBytes) {
			throw new BizError(t('attachSizeLimit', {
				provider: limit.name,
				size: limit.maxTotalText,
				current: sendProviderService.formatSize(total)
			}));
		}
	},

	textBytes(text) {
		if (!text) return 0;
		// UTF-8 下中文最多 3 字节，这里按字节上限估算即可
		return new TextEncoder().encode(text).byteLength;
	},

	attachmentBytes(attachment) {
		const content = attachment?.content;
		if (typeof content === 'string') {
			if (content.startsWith('data:')) {
				const base64 = content.slice(content.indexOf(',') + 1);
				return Math.floor(base64.length * 3 / 4);
			}
			// 纯 base64 字符串
			return Math.floor(content.length * 3 / 4);
		}
		if (content?.byteLength) return content.byteLength;
		return Number(attachment?.size) || 0;
	},

	async toCloudflareAttachments(attachments) {
		const arrayBufferAttachments = await this.toArrayBufferAttachments(attachments);

		return arrayBufferAttachments.map(attachment => {
			const item = {
				content: attachment.content,
				filename: attachment.filename,
				type: attachment.mimeType || attachment.contentType || attachment.type || 'application/octet-stream',
				disposition: attachment.contentId ? 'inline' : 'attachment'
			};

			if (attachment.contentId) {
				item.contentId = attachment.contentId.replace(/^<|>$/g, '');
			}

			return item;
		});
	},

	async toArrayBufferAttachments(attachments = []) {
		const result = [];

		for (const attachment of attachments) {
			const content = await this.toAttachmentArrayBuffer(attachment);
			if (!content) {
				continue;
			}

			result.push({ ...attachment, content });
		}

		return result;
	},

	async toAttachmentBase64(attachment) {
		let content = attachment.content;

		if (!content) {
			return null;
		}

		if (typeof content === 'string') {
			if (content.startsWith('data:')) {
				content = content.split(',')[1] || content;
			}
			return content.replace(/\s+/g, '');
		}

		const arrayBuffer = await this.toAttachmentArrayBuffer(attachment);
		if (!arrayBuffer) {
			return null;
		}

		const bytes = new Uint8Array(arrayBuffer);
		let binary = '';

		for (let i = 0; i < bytes.length; i += 0x8000) {
			binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
		}

		return btoa(binary);
	},

	async toAttachmentArrayBuffer(attachment) {
		let content = attachment.content;

		if (!content) {
			return null;
		}

		if (content instanceof ArrayBuffer) {
			return content;
		}

		if (content instanceof Uint8Array) {
			return content.buffer.slice(content.byteOffset, content.byteOffset + content.byteLength);
		}

		if (typeof content === 'string') {
			if (content.startsWith('data:')) {
				content = content.split(',')[1] || content;
			}
			return fileUtils.base64ToUint8Array(content.replace(/\s+/g, '')).buffer;
		}

		return content;
	},

	//处理站内邮件发送
	async HandleOnSiteEmail(c, receiveEmail, sendEmailData, attList) {

		const { noRecipient  } = await settingService.query(c);

		//查询所有收件人账号信息
		let accountList = await orm(c).select().from(account).where(inArray(sql`${account.email} COLLATE NOCASE`, receiveEmail)).all();

		// 对于含+未精确匹配的收件人，获取基础地址账号
		const plusEmails = receiveEmail.filter(
			e => e.includes('+') && !accountList.some(a => a.email.toLowerCase() === e.toLowerCase())
		);
		const baseAccounts = [];
		if (plusEmails.length > 0) {
			const baseEmails = [...new Set(
				plusEmails.map(e => emailUtils.getBaseEmail(e)).filter(Boolean)
			)];
			const existing = new Set(accountList.map(a => a.email.toLowerCase()));
			const needed = baseEmails.filter(e => !existing.has(e.toLowerCase()));
			if (needed.length > 0) {
				const rows = await orm(c).select().from(account)
					.where(inArray(sql`${account.email} COLLATE NOCASE`, needed)).all();
				baseAccounts.push(...rows);
			}
		}

		// 合并精确匹配和基础地址匹配的账号用于权限查询
		const allAccounts = [...accountList, ...baseAccounts];

		//查询所有收件人权限身份
		const userIds = allAccounts.map(accountRow => accountRow.userId);
		let roleList = await roleService.selectByUserIds(c, userIds);

		//封装数据库准备保存到数据库
		const emailDataList = [];

		for (const email of receiveEmail) {

			//把发件人邮件改成收件
			const emailValues = {...sendEmailData}
			emailValues.bcc = '[]';
			emailValues.status = emailConst.status.RECEIVE;
			emailValues.type = emailConst.type.RECEIVE;
			emailValues.toEmail = email;
			emailValues.toName = emailUtils.getName(email);
			emailValues.emailId = null;

			let accountRow = allAccounts.find(accountRow => accountRow.email.toLowerCase() === email.toLowerCase());

			// 精确匹配不到时回退到主地址（去掉 +tag）
			if (!accountRow && email.includes('+')) {
				const baseEmail = emailUtils.getBaseEmail(email);
				accountRow = allAccounts.find(accountRow => accountRow.email.toLowerCase() === baseEmail.toLowerCase());
			}

			//如果收件人存在就把邮件信息改成收件人的
			if (accountRow) {

				//设置给收件人保存
				emailValues.userId = accountRow.userId;
				emailValues.accountId = accountRow.accountId;
				emailValues.type = emailConst.type.RECEIVE;
				emailValues.status = emailConst.status.RECEIVE;

				const roleRow = roleList.find(roleRow => roleRow.userId === accountRow.userId);

				let { banEmail, availDomain } = roleRow;

				//如果收件人没有这个域名的使用权限和有邮件拦截，就把邮件改为拒收状态
				if (email !== c.env.admin) {

					if (!roleService.hasAvailDomainPerm(availDomain, email)) {
						emailValues.status = emailConst.status.BOUNCED;
						emailValues.message = `The recipient <${email}> is not authorized to use this domain.`;
					} else if(roleService.isBanEmail(banEmail, sendEmailData.sendEmail)) {
						emailValues.status = emailConst.status.BOUNCED;
						emailValues.message = `The recipient <${email}> is disabled from receiving emails.`;
					}

				}

				emailDataList.push(emailValues);

			} else {

				//设置无收件人邮件信息
				emailValues.userId = 0;
				emailValues.accountId = 0;
				emailValues.type = emailConst.type.RECEIVE;
				emailValues.status = emailConst.status.NOONE;

				//如果无人收件关闭改为拒收
				if (noRecipient === settingConst.noRecipient.CLOSE) {
					emailValues.status = emailConst.status.BOUNCED;
					emailValues.message = `Recipient not found: <${email}>`;
				}

				emailDataList.push(emailValues);

			}

		}

		//保存邮件
		const receiveEmailList = emailDataList.filter(emailRow => emailRow.status === emailConst.status.RECEIVE || emailRow.status === emailConst.status.NOONE);
		const emailRowList = [];

		for (const emailData of receiveEmailList) {

			const emailRow = await orm(c).insert(email).values(emailData).returning().get();
			await emailFtsService.index(c, emailRow);

			//设置附件保存（必须在跑收信规则之前，否则「是否有附件」条件永远不成立）
			for (const attRow of attList) {
				const attValues = {...attRow};
				attValues.emailId = emailRow.emailId;
				attValues.accountId = emailRow.accountId;
				attValues.userId = emailRow.userId;
				attValues.attId = null;
				await orm(c).insert(att).values(attValues).run();
			}

			await ruleService.applyOnReceive(c, emailRow, attList.length > 0);
			this.pushNewMail(c, emailRow);
			emailRowList.push(emailRow);
			// 站内信同样：有 userId 推收件箱，无人收件只推全部邮件。
			notifyMailWsFromContext(c, emailRow);

		}

		const bouncedEmail = emailDataList.find(emailRow => emailRow.status === emailConst.status.BOUNCED);


		let status = emailConst.status.DELIVERED;
		let message = ''
		//如果有拒收邮件，就把发件人的邮件改成拒收
		if (bouncedEmail) {
			const messageJson = { message: bouncedEmail.message };
			message = JSON.stringify(messageJson);
			status = emailConst.status.BOUNCED;
		}

		await orm(c).update(email).set({ status, message: message }).where(eq(email.emailId, sendEmailData.emailId)).run();

		return emailRowList;
	},

	// 规则转发：只按所属用户登录邮箱匹配，名单仍存在 rule_email。
	matchForwardRule({ ruleEmail, userEmail }) {
		const users = String(ruleEmail || '').split(',').map(item => item.trim().toLowerCase()).filter(Boolean);
		return !!(userEmail && users.includes(String(userEmail).toLowerCase()));
	},

	//站内邮件不经过 email 事件，在这里按转发规则推送
	async forwardOnSiteEmail(c, emailRowList, { sendParams }) {

		const { tgBotStatus, tgChatId, forwardStatus, forwardEmail, webhookStatus, webhookUrl, webhookRetry, webhookSecret, ruleEmail, ruleType } = await settingService.query(c);

		if (ruleType === settingConst.ruleType.RULE) {
			const userIds = [...new Set(emailRowList.map(row => row.userId).filter(Boolean))];
			const userRows = userIds.length
				? await orm(c).select({ userId: user.userId, email: user.email }).from(user).where(inArray(user.userId, userIds)).all()
				: [];
			const userEmailById = Object.fromEntries(userRows.map(row => [row.userId, row.email]));
			emailRowList = emailRowList.filter(emailRow => this.matchForwardRule({
				ruleEmail,
				userEmail: userEmailById[emailRow.userId]
			}));
		}

		for (const emailRow of emailRowList) {

			//转发到TG
			if (tgBotStatus === settingConst.tgBotStatus.OPEN && tgChatId) {
				await telegramService.sendEmailToBot(c, emailRow);
			}

			//转发到 Webhook
			if (webhookStatus === settingConst.webhookStatus.OPEN && webhookUrl) {
				await webhookService.sendEmail(c, emailRow, webhookUrl, webhookRetry, webhookSecret);
			}

		}

		//转发到其他邮箱。发件人用站内实际发件人，信头收件人保留原收件人，信封送到已验证地址。
		if (forwardStatus === settingConst.forwardStatus.OPEN && forwardEmail && emailRowList.length > 0) {

			const addresses = forwardEmail.split(',').map(address => address.trim()).filter(Boolean);
			const params = {
				...sendParams,
				attachments: await this.toCloudflareAttachments(sendParams.attachments || []),
				receiveEmail: emailRowList.map(row => ({ address: row.toEmail, name: row.toName || '' })).filter(item => item.address)
			};

			await Promise.all(addresses.map(async address => {

				try {
					const result = await forwardMime.send(c.env.forward, params, address);
					if (result?.error) {
						console.error(`转发邮箱 ${address} 失败：`, result.error);
					}
				} catch (e) {
					console.error(`转发邮箱 ${address} 失败：`, e);
				}

			}));

		}

	},

	imgReplace(content, cidAttList, r2domain) {

		if (!content) {
			return ''
		}

		const { document } = parseHTML(content);

		const images = Array.from(document.querySelectorAll('img'));

		const useAtts = []

		for (const img of images) {

			const src = img.getAttribute('src');
			if (src && src.startsWith('cid:') && cidAttList) {

				const cid = src.replace(/^cid:/, '');
				const attCidIndex = cidAttList.findIndex(cidAtt => cidAtt.contentId.replace(/^<|>$/g, '') === cid);

				if (attCidIndex > -1) {
					const cidAtt = cidAttList[attCidIndex];
					img.setAttribute('src', '{{domain}}' + cidAtt.key);
					useAtts.push(cidAtt)
				}

			}

			r2domain = domainUtils.toOssDomain(r2domain)

			if (src && src.startsWith(r2domain + '/')) {
				img.setAttribute('src', src.replace(r2domain + '/', '{{domain}}'));
			}

		}

		useAtts.forEach(att => {
			att.type = attConst.type.EMBED
		})

		return document.toString();
	},

	selectById(c, emailId) {
		return orm(c).select().from(email).where(
			and(eq(email.emailId, emailId),
				eq(email.isDel, isDel.NORMAL)))
			.get();
	},

	async latest(c, params, userId) {
		let { emailId, accountId, allReceive } = params;
		allReceive = Number(allReceive);

		if (isNaN(allReceive)) {
			let accountRow = await accountService.selectById(c, accountId);
			allReceive = accountRow.allReceive;
		}

		const list = await orm(c).select({ ...emailListColumns }).from(email)
			.innerJoin(
				account,
				eq(account.accountId, email.accountId)
			)
			.where(
				and(
					gt(email.emailId, emailId),
					eq(email.userId, userId),
					eq(email.isDel, isDel.NORMAL),
					eq(account.isDel, isDel.NORMAL),
					allReceive ? undefined : eq(email.accountId, accountId),
					eq(email.type, emailConst.type.RECEIVE)
				))
			.orderBy(desc(email.emailId))
			.limit(50);

		await this.emailAddAtt(c, list);
		for (const item of list) {
			item.listText = this.toListText(item);
		}
		return list;
	},

	async physicsDelete(c, params) {
		let { emailIds } = params;
		emailIds = emailIds.split(',').map(Number);
		await attService.removeByEmailIds(c, emailIds);
		await starService.removeByEmailIds(c, emailIds);
		await orm(c).delete(email).where(inArray(email.emailId, emailIds)).run();
	},

	async physicsDeleteUserIds(c, userIds) {
		await attService.removeByUserIds(c, userIds);
		await orm(c).delete(email).where(inArray(email.userId, userIds)).run();
	},

	// fromStatuses 用于状态机保护：只允许从这些状态升级，避免乱序回调把终态改回去
	updateEmailStatus(c, params) {
		const { status, providerEmailId, message, fromStatuses, provider } = params;
		const where = [eq(email.providerEmailId, providerEmailId)];
		if (Array.isArray(fromStatuses)) {
			where.push(inArray(email.status, fromStatuses));
		}
		// 只允许发出这封邮件的服务商回调（老数据 provider 为空时放行）
		if (provider) {
			where.push(or(eq(email.provider, ''), eq(email.provider, provider)));
		}

		return orm(c).update(email).set({
			status: status,
			message: message
		}).where(and(...where)).returning().get();
	},

	async selectByProviderEmailId(c, providerEmailIdList) {
		return orm(c)
			.select({ emailId: email.emailId, status: email.status, provider: email.provider })
			.from(email)
			.where(inArray(email.providerEmailId, providerEmailIdList))
			.get();
	},

	async selectUserEmailCountList(c, userIds, type, del = isDel.NORMAL) {
		const result = await orm(c)
			.select({
				userId: email.userId,
				count: count(email.emailId)
			})
			.from(email)
			.where(and(
				inArray(email.userId, userIds),
				eq(email.type, type),
				eq(email.isDel, del),
				ne(email.status, emailConst.status.SAVING),
			))
			.groupBy(email.userId);
		return result;
	},

	async allList(c, params) {

		let { emailId, size, name, subject, accountEmail, userEmail, type, timeSort, full, text, searchType, startDate, endDate } = params;

		size = Number(size);
		emailId = Number(emailId) || 0;
		timeSort = Number(timeSort);
		full = Number(full);

		if (type === undefined) {
			type = 'receive';
		}

		if (isNaN(size)) {
			size = 10;
		}

		if (size > 50) {
			size = 50;
		}

		if (isNaN(full)) {
			full = 1;
		}

		full = full === 1;

		const filters = this.allEmailListFilters({ emailId, name, subject, accountEmail, userEmail, type, timeSort, text, searchType, startDate, endDate });
		const countFilters = this.allEmailListFilters({ emailId, name, subject, accountEmail, userEmail, type, timeSort, text, searchType, startDate, endDate, withCursor: false });
		const searchUser = Boolean(text?.trim() && searchType === 'user');
		const columns = full ? emailListColumns : emailBriefColumns;

		const listWhere = and(...filters);
		const countWhere = and(...countFilters);
		const query = orm(c).select({ ...columns, userEmail: user.email })
			.from(email)
			.leftJoin(user, eq(email.userId, user.userId));
		if (listWhere) query.where(listWhere);

		// count 不搜用户时无需 join user
		const queryCount = userEmail || searchUser
			? orm(c).select({ total: count() })
				.from(email)
				.leftJoin(user, eq(email.userId, user.userId))
			: orm(c).select({ total: count() })
				.from(email);
		if (countWhere) queryCount.where(countWhere);

		if (timeSort) {
			query.orderBy(asc(email.emailId));
		} else {
			query.orderBy(desc(email.emailId));
		}

		const listQuery = query.limit(size).all();
		const totalQuery = queryCount.get();
		const latestEmailQuery = orm(c).select({
			emailId: email.emailId,
			accountId: email.accountId,
			userId: email.userId,
		}).from(email)
			.where(eq(email.type, emailConst.type.RECEIVE))
			.orderBy(desc(email.emailId)).limit(1).get();

		let [list, totalRow, latestEmail] = await Promise.all([listQuery, totalQuery, latestEmailQuery]);

		if (full) {
			await this.emailAddAtt(c, list);
		} else {
			this.applyListText(list);
		}

		if (!latestEmail) {
			latestEmail = {
				emailId: 0,
				accountId: 0,
				userId: 0,
			}
		}

		return { list: list, total: totalRow.total, latestEmail };
	},

	async allEmailLatest(c, params) {

		const { emailId } = params;

		let list = await orm(c).select({ ...emailListColumns, userEmail: user.email }).from(email)
			.leftJoin(user, eq(email.userId, user.userId))
			.where(
				and(
					gt(email.emailId, emailId),
					eq(email.type, emailConst.type.RECEIVE),
					ne(email.status, emailConst.status.SAVING)
				))
			.orderBy(desc(email.emailId))
			.limit(50);

		await this.emailAddAtt(c, list);
		for (const item of list) {
			item.listText = this.toListText(item);
		}
		return list;
	},

	async emailAddAtt(c, list) {

		const emailIds = list.map(item => item.emailId);

		if (emailIds.length > 0) {

			const attList = await attService.selectByEmailIds(c, emailIds);

			list.forEach(emailRow => {
				const atts = attList.filter(attRow => attRow.emailId === emailRow.emailId);
				emailRow.attList = atts;
			});
		}

		// 完整邮件查询：给附件后，把正文外链图改成 /proxy?url=。
		await proxyService.rewriteList(c, list);
	},

	async restoreByUserId(c, userId) {
		await orm(c).update(email).set({ isDel: isDel.NORMAL }).where(eq(email.userId, userId)).run();
	},

	async completeReceive(c, status, emailId) {
		return await orm(c).update(email).set({
			isDel: isDel.NORMAL,
			status: status
		}).where(eq(email.emailId, emailId)).returning().get();
	},

	async completeReceiveAll(c) {
		// 用 EXISTS 走 status=6 部分索引 + account 主键；避免 IN (SELECT account_id FROM account) 触发全盘扫描
		await c.env.db.prepare(
			`UPDATE email
			 SET status = ${emailConst.status.RECEIVE}
			 WHERE status = ${emailConst.status.SAVING}
			   AND EXISTS (SELECT 1 FROM account WHERE account.account_id = email.account_id)`
		).run();
		await c.env.db.prepare(
			`UPDATE email
			 SET status = ${emailConst.status.NOONE}
			 WHERE status = ${emailConst.status.SAVING}`
		).run();
	},

	async autoClean(c) {
		const { autoCleanDays, autoCleanExclude } = await settingService.query(c);
		const days = Number(autoCleanDays);

		if (!days || days <= 0) {
			return;
		}

		const cutoff = dayjs().subtract(days, 'day').format('YYYY-MM-DD HH:mm:ss');
		const excludeEmails = String(autoCleanExclude || '')
			.split(/[,，]/)
			.map(item => item.trim())
			.filter(Boolean);

		let excludeUserIds = [];
		if (excludeEmails.length) {
			const rows = await orm(c)
				.select({ userId: user.userId })
				.from(user)
				.where(sql`${user.email} COLLATE NOCASE IN (${sql.join(excludeEmails.map(email => sql`${email}`), sql`, `)})`)
				.all();
			excludeUserIds = rows.map(row => row.userId);
		}

		const batchSize = 95;

		while (true) {
			const conditions = [lt(email.createTime, cutoff)];
			if (excludeUserIds.length) {
				conditions.push(notInArray(email.userId, excludeUserIds));
			}

			const rows = await orm(c)
				.select({ emailId: email.emailId })
				.from(email)
				.where(and(...conditions))
				.limit(batchSize)
				.all();

			if (!rows.length) {
				break;
			}

			const emailIds = rows.map(row => row.emailId);
			await this.physicsDelete(c, { emailIds: emailIds.join(',') });

			if (rows.length < batchSize) {
				break;
			}
		}
	},

	async batchDelete(c, params) {
		let { sendName, sendEmail, toEmail, subject, startTime, endTime, type  } = params

		let right = type === 'left' || type === 'include'
		let left = type === 'include'

		const conditions = []

		if (sendName) {
			conditions.push(like(email.name,`${left ? '%' : ''}${sendName}${right ? '%' : ''}`))
		}

		if (subject) {
			conditions.push(like(email.subject,`${left ? '%' : ''}${subject}${right ? '%' : ''}`))
		}

		if (sendEmail) {
			conditions.push(like(email.sendEmail,`${left ? '%' : ''}${sendEmail}${right ? '%' : ''}`))
		}

		if (toEmail) {
			conditions.push(like(email.toEmail,`${left ? '%' : ''}${toEmail}${right ? '%' : ''}`))
		}

		if (startTime && endTime) {
			conditions.push(gte(email.createTime,`${startTime}`))
			conditions.push(lte(email.createTime,`${endTime}`))
		}

		if (conditions.length === 0) {
			return;
		}

		const emailIdsRow = await orm(c).select({emailId: email.emailId}).from(email).where(conditions.length > 1 ? and(...conditions) : conditions[0]).all();

		const emailIds = emailIdsRow.map(row => row.emailId);

		if (emailIds.length === 0){
			return;
		}

		await attService.removeByEmailIds(c, emailIds);

		await orm(c).delete(email).where(conditions.length > 1 ? and(...conditions) : conditions[0]).run();
	},

	async physicsDeleteByAccountId(c, accountId) {
		await attService.removeByAccountId(c, accountId);
		await orm(c).delete(email).where(eq(email.accountId, accountId)).run();
	},

	async read(c, params, userId) {
		const { emailIds } = params;
		await orm(c).update(email).set({ unread: emailConst.unread.READ }).where(and(eq(email.userId, userId), inArray(email.emailId, emailIds)));
	}
};

export default emailService;
