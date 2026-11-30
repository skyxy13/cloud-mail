import { and, eq } from 'drizzle-orm';
import orm from '../entity/orm';
import account from '../entity/account';
import emailUtils from '../utils/email-utils';
import { isDel, settingConst } from '../const/entity-const';
import settingService from './setting-service';
import sendProviderService from './send-provider-service';
import roleService from './role-service';
import userService from './user-service';

// 域名总览：已配置发件的域名后缀 + 当前账号可添加的域名后缀 + 统计
const domainService = {

	async stat(c, userId) {

		const setting = await settingService.query(c);
		const user = await userService.selectById(c, userId);
		const roleRow = user ? await roleService.selectById(c, user.type) : null;

		const providers = setting.sendProviders || {};
		const quotaMap = setting.domainDailyQuota || {};
		const availDomain = roleRow?.availDomain ?? '';
		const addEmailOpen = setting.addEmail === settingConst.addEmail.OPEN;
		const manyEmailOpen = setting.manyEmail === settingConst.manyEmail.OPEN;
		// 管理员账号与 account-service.add 保持一致：不受角色邮箱数量上限和域名授权限制
		const isAdmin = Boolean(user?.email) && user.email === c.env.admin;
		const accountLimit = isAdmin ? 0 : Number(roleRow?.accountCount) || 0;

		// DOMAIN 环境变量里的域名（去掉 @ 前缀并统一小写）
		const configDomains = (setting.domainList || [])
			.map(item => String(item).replace(/^@/, '').toLowerCase())
			.filter(Boolean);

		const usage = await settingService.domainQuotaUsage(c, configDomains);

		// 当前用户在各自有域名下已有的邮箱数量
		const accountRows = await orm(c).select({ email: account.email })
			.from(account)
			.where(and(eq(account.userId, userId), eq(account.isDel, isDel.NORMAL)))
			.all();

		const countByDomain = {};
		accountRows.forEach(row => {
			const domain = emailUtils.getDomain(String(row.email || '').toLowerCase());
			if (!domain) return;
			countByDomain[domain] = (countByDomain[domain] || 0) + 1;
		});
		const accountTotal = accountRows.length;

		// 已配置发件但不在 DOMAIN 变量里的域名也列出来，避免“配了却不显示”
		const providerDomains = Object.keys(providers).map(item => item.toLowerCase());
		const domainSet = [...new Set([...configDomains, ...providerDomains])].sort();

		const domains = domainSet.map(domain => {
			const providerKey = Object.keys(providers).find(key => key.toLowerCase() === domain) || '';
			const entry = providers[providerKey];
			const limit = entry ? sendProviderService.limits(entry.provider) : null;
			const backup = entry?.backup;
			const inConfig = configDomains.includes(domain);
			const domainAllowed = isAdmin || roleService.hasAvailDomainPerm(availDomain, 'probe@' + domain);
			// 权限里按域名配的可添加邮箱数量（0 表示该域名不限）
			const domainAccountLimit = isAdmin ? 0 : roleService.domainAccountLimitOf(roleRow, domain);
			const quotaLimit = Number(quotaMap[domain]) || 0;

			// 是否可以在这个域名下再添加邮箱，附带给前端的不可用原因
			let addable = true;
			let reason = '';
			if (!inConfig) {
				addable = false;
				reason = 'notInDomainList';
			} else if (!domainAllowed) {
				addable = false;
				reason = 'domainNotAllowed';
			} else if (!addEmailOpen || !manyEmailOpen) {
				addable = false;
				reason = 'addEmailClosed';
			} else if (domainAccountLimit > 0 && (countByDomain[domain] || 0) >= domainAccountLimit) {
				addable = false;
				reason = 'domainAccountLimitReached';
			} else if (accountLimit > 0 && accountTotal >= accountLimit) {
				addable = false;
				reason = 'accountLimitReached';
			}

			return {
				domain,
				inConfig,
				configured: Boolean(entry),
				provider: entry?.provider || '',
				providerName: limit?.name || '',
				backupProvider: backup?.provider || '',
				backupProviderName: backup ? sendProviderService.limits(backup.provider).name : '',
				limitText: limit?.maxTotalText || '',
				maxAttachments: limit?.maxAttachments ?? 0,
				dailyQuota: quotaLimit,
				usedToday: Number(usage[domain]) || 0,
				accountCount: countByDomain[domain] || 0,
				domainAccountLimit,
				addable,
				reason
			};
		});

		// 服务商覆盖统计
		const providerCounter = {};
		domains.forEach(item => {
			if (!item.configured) return;
			const key = item.provider;
			providerCounter[key] = providerCounter[key] || {
				provider: key,
				name: item.providerName,
				domains: 0
			};
			providerCounter[key].domains += 1;
		});

		const configuredDomains = domains.filter(item => item.configured).length;
		const sentToday = domains.reduce((sum, item) => sum + item.usedToday, 0);

		return {
			domains,
			providers: Object.values(providerCounter).sort((a, b) => b.domains - a.domains),
			summary: {
				isAdmin,
				totalDomains: domains.length,
				configDomains: configDomains.length,
				configuredDomains,
				unconfiguredDomains: domains.length - configuredDomains,
				usedProviders: Object.keys(providerCounter).length,
				sendDomainsWithoutProvider: domains.filter(item => item.inConfig && !item.configured).length,
				sentToday,
				accounts: accountTotal,
				accountLimit,
				addableDomains: domains.filter(item => item.addable).length,
				addEmailOpen,
				manyEmailOpen
			}
		};
	}
};

export default domainService;
