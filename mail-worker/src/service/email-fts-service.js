import orm from '../entity/orm';
import email from '../entity/email';
import { eq, gt, asc } from 'drizzle-orm';

// 全文索引：用 FTS5(trigram) 维护邮件主题/正文/收发地址，支持中文子串搜索
const INDEX_TEXT_MAX = 4000;

const emailFtsService = {

	// 把 HTML 正文压缩成纯文本，控制索引体积
	normalize(value) {
		return String(value || '')
			.replace(/<style[\s\S]*?<\/style>/gi, ' ')
			.replace(/<script[\s\S]*?<\/script>/gi, ' ')
			.replace(/<[^>]+>/g, ' ')
			.replace(/&nbsp;/gi, ' ')
			.replace(/\s+/g, ' ')
			.trim()
			.slice(0, INDEX_TEXT_MAX);
	},

	// CJK 按二元组切分，让 2 个字的词也能命中；拉丁文/数字整词保留
	bigramTokens(value) {
		const text = this.normalize(value).toLowerCase();
		const tokens = [];
		const cjk = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\u3040-\u30ff]/;

		let buffer = '';
		for (let i = 0; i < text.length; i++) {
			const char = text[i];
			if (cjk.test(char)) {
				buffer += char;
				continue;
			}

			if (buffer.length > 1) {
				for (let j = 0; j < buffer.length - 1; j++) tokens.push(buffer.slice(j, j + 2));
			} else if (buffer.length === 1) {
				tokens.push(buffer);
			}
			buffer = '';
		}

		if (buffer.length > 1) {
			for (let j = 0; j < buffer.length - 1; j++) tokens.push(buffer.slice(j, j + 2));
		} else if (buffer.length === 1) {
			tokens.push(buffer);
		}

		// 拉丁词按空格切
		const latin = text.replace(/[\u3400-\u9fff\uf900-\ufaff\u3040-\u30ff]+/g, ' ');
		latin.split(/\s+/).filter(item => item.length >= 2).slice(0, 40).forEach(item => tokens.push(item));

		return Array.from(new Set(tokens)).slice(0, 60);
	},

	async index(c, row) {
		try {
			if (!row?.emailId) return;
			const text = this.normalize((row.text || '') + ' ' + (row.content || ''));
			await c.env.db.prepare(
				'INSERT INTO email_fts(rowid, subject, text, send_email, name) VALUES (?, ?, ?, ?, ?)'
			).bind(row.emailId, row.subject || '', text, row.sendEmail || '', row.name || '').run();

			// 短词索引：subject2/text2 都是 bigram 串
			const subject2 = this.bigramTokens(row.subject || '').join(' ');
			const text2 = this.bigramTokens(text).join(' ');
			await c.env.db.prepare(
				'INSERT INTO email_fts_short(rowid, subject2, text2) VALUES (?, ?, ?)'
			).bind(row.emailId, subject2, text2).run();
		} catch (e) {
			console.warn('fts index failed: ' + (e?.message || e));
		}
	},

	async remove(c, emailId) {
		try {
			await c.env.db.prepare('DELETE FROM email_fts WHERE rowid = ?').bind(emailId).run();
		} catch (e) {
			console.warn('fts delete failed: ' + (e?.message || e));
		}

		try {
			await c.env.db.prepare('DELETE FROM email_fts_short WHERE rowid = ?').bind(emailId).run();
		} catch (e) {
			console.warn('fts short delete failed: ' + (e?.message || e));
		}
	},

	// 把查询词整理成 FTS5 安全表达式（每个词做前缀匹配，用 AND 组合）
	buildQuery(text) {
		const tokens = String(text || '')
			.split(/\s+/)
			.map(item => item.replace(/["*():^]/g, '').trim())
			.filter(item => item.length >= 2)
			.slice(0, 8);

		if (tokens.length === 0) return null;
		return tokens.map(item => '"' + item.replace(/"/g, '') + '"').join(' AND ');
	},

	// 只返回可用的 SQL 片段；查询词过短（trigram 需要 3 字符）时返回 null 让上层退回 LIKE
	matchSql(text) {
		const query = this.buildQuery(text);
		if (!query) return null;
		if (String(text || '').trim().length < 3) return null;
		return { query, sql: 'email.email_id IN (SELECT rowid FROM email_fts WHERE email_fts MATCH ?)' };
	},

	// 短词（1~2 个字符）走 bigram 索引；仍然没有命中词时返回 null
	matchShortSql(text) {
		const trimmed = String(text || '').trim();
		if (!trimmed || trimmed.length >= 3) return null;

		const tokens = this.bigramTokens(trimmed);
		if (tokens.length === 0) return null;

		const query = tokens.map(item => '"' + item.replace(/"/g, '') + '"').join(' AND ');
		return { query, sql: 'email.email_id IN (SELECT rowid FROM email_fts_short WHERE email_fts_short MATCH ?)' };
	},

	// 重建索引（/init、升级、cron 调用）：从 fromId 之后开始，单次最多处理 maxRows 条。
	// 返回 { handled, lastId }，调用方可用 lastId 作为下次的起点续跑（支持超大邮箱分批推进）。
	async rebuildFrom(c, fromId = 0, maxRows = 5000) {
		let handled = 0;
		let cursor = Number(fromId) || 0;
		let done = false;
		const pageSize = 200;

		try {
			while (handled < maxRows) {
				const rows = await orm(c).select({
					emailId: email.emailId, subject: email.subject, text: email.text,
					content: email.content, sendEmail: email.sendEmail, name: email.name
				}).from(email).where(gt(email.emailId, cursor)).orderBy(asc(email.emailId)).limit(pageSize).all();

				if (rows.length === 0) { done = true; break; }
				if (rows.length < pageSize) done = true;

				for (const row of rows) {
					await this.remove(c, row.emailId);
					await this.index(c, row);
					handled++;
				}

				cursor = rows[rows.length - 1].emailId;
			}
		} catch (e) {
			console.warn('fts rebuild failed: ' + (e?.message || e));
		}

		return { handled, lastId: cursor, done };
	},

	// 兼容旧调用：返回处理条数
	async rebuild(c, maxRows = 5000) {
		const result = await this.rebuildFrom(c, 0, maxRows);
		return result.handled;
	}
};

export default emailFtsService;
