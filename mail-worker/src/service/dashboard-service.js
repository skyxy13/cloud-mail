import orm from '../entity/orm';
import email from '../entity/email';
import sendTask from '../entity/send-task';
import suppression from '../entity/suppression';
import { and, count, eq, gte, ne, sql } from 'drizzle-orm';
import { emailConst, isDel } from '../const/entity-const';
import dayjs from 'dayjs';

// 监控看板：发信成功率、退信/投诉率、渠道分布、每日趋势、重试队列与抑制名单
const dashboardService = {

	async summary(c, days = 30) {
		const since = dayjs().subtract(days, 'day').format('YYYY-MM-DD HH:mm:ss');

		const base = and(
			eq(email.type, emailConst.type.SEND),
			ne(email.isDel, isDel.DELETE),
			gte(email.createTime, since)
		);

		const statusRows = await orm(c).select({
			status: email.status,
			num: count()
		}).from(email).where(base).groupBy(email.status).all();

		const providerRows = await orm(c).select({
			provider: email.provider,
			num: count()
		}).from(email).where(base).groupBy(email.provider).all();

		const dailyRows = await orm(c).select({
			day: sql`date(${email.createTime})`,
			status: email.status,
			num: count()
		}).from(email).where(base).groupBy(sql`date(${email.createTime})`, email.status).all();

		const total = statusRows.reduce((sum, row) => sum + Number(row.num), 0);
		const statusMap = {};
		for (const row of statusRows) {
			statusMap[Number(row.status)] = Number(row.num);
		}

		// 每日趋势（最近 14 天，缺失补 0）
		const dayMap = {};
		for (const row of dailyRows) {
			const day = String(row.day || '');
			if (!dayMap[day]) dayMap[day] = {day, total: 0, delivered: 0, bounced: 0, failed: 0};
			const num = Number(row.num);
			dayMap[day].total += num;
			if (Number(row.status) === emailConst.status.DELIVERED) dayMap[day].delivered += num;
			if (Number(row.status) === emailConst.status.BOUNCED) dayMap[day].bounced += num;
			if (Number(row.status) === emailConst.status.FAILED) dayMap[day].failed += num;
		}

		const daily = [];
		for (let i = 13; i >= 0; i--) {
			const day = dayjs().subtract(i, 'day').format('YYYY-MM-DD');
			daily.push(dayMap[day] || {day, total: 0, delivered: 0, bounced: 0, failed: 0});
		}

		const pendingTasks = await orm(c).select({num: count()}).from(sendTask)
			.where(eq(sendTask.status, 0)).get();
		const failedTasks = await orm(c).select({num: count()}).from(sendTask)
			.where(eq(sendTask.status, 3)).get();

		const suppressed = await orm(c).select({num: count()}).from(suppression).get();

		const rate = (value) => total > 0 ? Math.round((value / total) * 1000) / 10 : 0;

		return {
			days,
			total,
			status: {
				sent: statusMap[emailConst.status.SENT] || 0,
				delivered: statusMap[emailConst.status.DELIVERED] || 0,
				bounced: statusMap[emailConst.status.BOUNCED] || 0,
				complained: statusMap[emailConst.status.COMPLAINED] || 0,
				delayed: statusMap[emailConst.status.DELAYED] || 0,
				failed: statusMap[emailConst.status.FAILED] || 0
			},
			rates: {
				delivered: rate(statusMap[emailConst.status.DELIVERED] || 0),
				bounced: rate(statusMap[emailConst.status.BOUNCED] || 0),
				complained: rate(statusMap[emailConst.status.COMPLAINED] || 0),
				failed: rate(statusMap[emailConst.status.FAILED] || 0)
			},
			providers: providerRows.map(row => ({
				provider: row.provider || 'unknown',
				num: Number(row.num),
				percent: rate(Number(row.num))
			})).sort((a, b) => b.num - a.num),
			daily,
			queue: {
				pending: Number(pendingTasks?.num) || 0,
				failed: Number(failedTasks?.num) || 0
			},
			suppressed: Number(suppressed?.num) || 0
		};
	}
};

export default dashboardService;
