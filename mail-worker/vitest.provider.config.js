import { defineWorkersConfig } from '@cloudflare/vitest-pool-workers/config';

// 发件服务相关测试：服务商请求体（node 侧）与配置读写（workerd + 本地 D1）
export default defineWorkersConfig({
	test: {
		testTimeout: 20000,
		hookTimeout: 20000,
		poolOptions: {
			workers: {
				singleWorker: true,
				isolatedStorage: false,
				wrangler: { configPath: './wrangler-vitest.toml' }
			}
		},
		include: ['test/send-provider.spec.js', 'test/send-webhook.spec.js', 'test/setting-provider.worker.spec.js', 'test/email-features.spec.js', 'test/domain-stat.spec.js', 'test/storage-limit.spec.js', 'test/rate-limit.spec.js', 'test/audit-log.spec.js', 'test/att-upload.spec.js', 'test/send-task.spec.js', 'test/fulltext-search.spec.js', 'test/fts-config.spec.js',
		'test/cron-migrate.spec.js', 'test/label.spec.js', 'test/totp-session.spec.js', 'test/export.spec.js', 'test/storage-cleanup.spec.js', 'test/dashboard.spec.js', 'test/webpush.spec.js', 'test/alert.spec.js', 'test/mail-tools.spec.js', 'test/rules-bulk.spec.js', 'test/api-key.spec.js']
	}
});
