import { and, asc, lte, eq, sql } from 'drizzle-orm';
import orm from '../entity/orm';
import sendTask from '../entity/send-task';

// 发送任务队列：站外发件失败后自动入队重试（断点续发），由 Durable Object alarm 驱动
const STATUS = { PENDING: 0, RUNNING: 1, DONE: 2, FAILED: 3 };
const MAX_ATTEMPTS = 3;

const sendTaskService = {

	// 入队：只保存「发信参数」，附件必须是直传的 key（base64 太大不适合进 D1）
	async enqueue(c, { userId, accountId, params, error }) {
		try {
			const attachments = Array.isArray(params?.attachments) ? params.attachments : [];
			if (attachments.some(item => item && item.content)) {
				// 有 base64 附件时不入队，避免把几 MB 的字符串写进 D1
				return null;
			}

			const payload = {
				accountId,
				name: params.name || '',
				receiveEmail: params.receiveEmail || [],
				ccEmail: params.ccEmail || [],
				bccEmail: params.bccEmail || [],
				subject: params.subject || '',
				content: params.content || params.html || '',
				text: params.text || '',
				replyTo: params.replyTo || '',
				attachmentKeys: Array.isArray(params.attachmentKeys) ? params.attachmentKeys : [],
				fromQueue: true
			};

			const nextTime = new Date(Date.now() + 60 * 1000).toISOString().slice(0, 19).replace('T', ' ');

			const row = await orm(c).insert(sendTask).values({
				userId,
				accountId,
				payload: JSON.stringify(payload),
				status: STATUS.PENDING,
				attempts: 0,
				error: String(error || '').slice(0, 500),
				nextTime
			}).returning().get();

			await this.arm(c);
			return row;
		} catch (e) {
			console.warn('enqueue send task failed: ' + (e?.message || e));
			return null;
		}
	},

	async list(c, userId, size = 20) {
		return orm(c).select().from(sendTask)
			.where(eq(sendTask.userId, userId))
			.orderBy(asc(sendTask.taskId))
			.limit(size)
			.all();
	},

	// 队列里最近的执行时间（给 alarm 用）
	async nextDueTime(c) {
		const row = await orm(c).select({ nextTime: sendTask.nextTime }).from(sendTask)
			.where(eq(sendTask.status, STATUS.PENDING))
			.orderBy(asc(sendTask.nextTime))
			.limit(1)
			.get();
		return row?.nextTime || null;
	},

	// 执行到期任务：重新调用一次正常发信流程（fromQueue 标记避免再次入队）
	async runDue(c, limit = 5) {
		const now = new Date().toISOString().slice(0, 19).replace('T', ' ');

		const tasks = await orm(c).select().from(sendTask)
			.where(and(eq(sendTask.status, STATUS.PENDING), lte(sendTask.nextTime, now)))
			.orderBy(asc(sendTask.nextTime))
			.limit(limit)
			.all();

		if (tasks.length === 0) return 0;

		// 延迟 import，避免循环依赖（email-service 也 import 本服务）
		const { default: emailService } = await import('./email-service');

		let handled = 0;

		for (const task of tasks) {
			await orm(c).update(sendTask).set({ status: STATUS.RUNNING, updateTime: sql`CURRENT_TIMESTAMP` })
				.where(eq(sendTask.taskId, task.taskId)).run();

			let params = {};
			try {
				params = JSON.parse(task.payload);
			} catch (e) {
				params = null;
			}

			if (!params) {
				await orm(c).update(sendTask).set({ status: STATUS.FAILED, error: 'invalid payload' })
					.where(eq(sendTask.taskId, task.taskId)).run();
				continue;
			}

			try {
				await emailService.send(c, params, task.userId);
				await orm(c).update(sendTask).set({
					status: STATUS.DONE, attempts: task.attempts + 1, error: '', updateTime: sql`CURRENT_TIMESTAMP`
				}).where(eq(sendTask.taskId, task.taskId)).run();
				handled++;
			} catch (e) {
				const attempts = task.attempts + 1;
				const failed = attempts >= MAX_ATTEMPTS;
				// 指数退避：2/4/8 分钟
				const delayMs = Math.min(2 ** attempts, 8) * 60 * 1000;
				const nextTime = new Date(Date.now() + delayMs).toISOString().slice(0, 19).replace('T', ' ');
				await orm(c).update(sendTask).set({
					status: failed ? STATUS.FAILED : STATUS.PENDING,
					attempts,
					error: String(e?.message || e).slice(0, 500),
					nextTime,
					updateTime: sql`CURRENT_TIMESTAMP`
				}).where(eq(sendTask.taskId, task.taskId)).run();
			}
		}

		return handled;
	},

	async arm(c) {
		if (!c.env?.ws) return;
		try {
			await c.env.ws.getByName('scheduler').arm();
		} catch (e) {
			console.warn('arm send task failed: ' + (e?.message || e));
		}
	},

	status: STATUS
};

export default sendTaskService;
