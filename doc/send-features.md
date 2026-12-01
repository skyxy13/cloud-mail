# 发件功能：定时发送 / 草稿箱 / Reply-To / 抑制名单 / 域名配额

本页是「发件」相关的功能说明，配套 `doc/send-provider.md`（服务商、回调、重试、体积限制）。

## 定时发送

- 写信页工具栏的时钟按钮 → 选时间 → 提交，邮件会存进 `email_schedule`，由 cron 到点回放 `emailService.send`。
- 限制：至少 1 分钟之后、最多 30 天以内；**暂不支持附件**（附件要存 R2，当前直接拒绝并提示）。
- 到点发送仍会走完整校验（权限、配额、抑制名单、体积限制），所以「定时成功」不等于「一定能发出」，失败会记录原因。
- 失败最多重试 3 次，之后状态置为失败（`status = 3`），用户可在弹窗里看到并重新安排。
- 触发方式：**Durable Object alarm**（`MailHub` 的 `scheduler` 实例）。创建/取消定时任务后会把闹钟设到最近的待发送时间，到点精确触发，
  然后在每小时 cron 里再扫一遍兜底。之所以不用 `*/5` cron：**Workers 免费 plan 的 cron 最小间隔是 1 小时**，配 `*/5` 会导致部署直接失败
  （已踩过：CF 构建失败、站点停留在旧版本）。付费 plan 下可以自己把 `*/5` 加回 `wrangler.toml` 的 crons。
- 时间按 UTC 存储（前端提交 ISO 带时区偏移，展示时转回本地时间）。
- 接口：`POST /api/email/schedule`、`GET /api/email/schedule/list`、`DELETE /api/email/schedule/cancel?scheduleId=`。

## 草稿箱

- 草稿有两个副本：**本地**（IndexedDB，含附件）和**服务端**（`draft` 表，跨设备，不含附件）。
- 写信页关闭时保存草稿会同时写本地与服务端；服务端返回的 ID 会回写到本地记录（`serverId`），避免重复。
- 草稿页把两边合并展示：本地草稿（可带附件）+ 服务端草稿（无附件），删除时按来源分别处理。
- 接口：`GET /api/draft/list`、`POST /api/draft/save`、`DELETE /api/draft/delete?draftIds=`。

## 独立 Reply-To

- 写信页收件人右侧的 `Reply-To` 按钮可以单独指定回复地址，与发件人地址解耦。
- 校验为合法邮箱；保存在 `email.reply_to`，并透传给各服务商：
  - Resend：`replyTo`；Mailtrap：`reply_to`；AhaSend：v1 `content.reply_to` / v2 `reply_to`；Plunk：`reply`。

## 退信抑制名单（Suppression List）

- 服务商回调里的**永久退信**（Mailtrap `bounce`、AhaSend `message.bounced`、Resend/Plunk 的 `Permanent`）和**投诉**（`spam` / `complained` / `complaint`）会自动写入 `suppression` 表；
  临时退信（`soft bounce` / `transient_error` / `Transient`）不会写入。
- 发件时只要收件人（含抄送、密送）在名单里，就直接拒绝并列出命中地址；站内邮箱不受影响。
- 系统设置 → 退信抑制名单 可以查看、手动添加、删除。
- 接口：`GET /api/suppression/list`、`POST /api/suppression/add`、`DELETE /api/suppression/delete?emails=`。

## 域名每日发件配额

- 系统设置 → 域名每日配额：按发件域名设置每天可发出的封数（收件人 + 抄送 + 密送计数），0 表示不限。
- 计数放在 KV（`domain_send_day_count:{domain}:{YYYY-MM-DD}`，48 小时过期），每天自动从 0 开始；设置页会显示今日已发数量。
- 超出后当天该域名的发送会直接报错「今日发件配额已用 x/y」，站内发信也计入配额。
- 配置存在 `setting.domain_daily_quota`（JSON：`{"example.com": 200}`）。

## 数据库

`v3_11DB` 迁移新增：`email.reply_to`、`setting.domain_daily_quota`，以及 `email_schedule`、`draft`、`suppression` 三张表；执行一次 `/init/{jwt_secret}` 即可。

## 域名统计页（/domain-stat）

后台新增「域名统计」页（权限键 `domain:query`，在「权限控制」里给角色勾选「域名查看」后才可见）：

- 统计卡片：已配置发件域名 / 可添加域名 / 今日已发合计 / 我的邮箱数与角色上限
- 发件服务商覆盖：每个服务商覆盖了多少个域名
- 表一「已配置发件的域名」：服务商、备用服务商、单封体积上限、今日已发（有配额时显示 已发/上限）、该域名下我的邮箱数
- 表二「当前账号可添加的域名后缀」：是否已配置发件、我的邮箱数、能否添加（不能时给出原因：不在 DOMAIN 变量内 / 角色未授权 / 系统关闭添加 / 超角色上限）

接口：`GET /api/domain/stat`（需 `domain:query` 权限，管理员账号自动放行）。

## 账户容量限制（默认 100MB）

每个邮箱可占用的附件存储上限，按该邮箱在 R2 里的附件字节数统计（`attachments.size` 求和）：

- 系统设置 → 邮件设置 → 「账户容量限制」，单位 MB，**0 表示不限**，默认 100MB（`setting.account_storage_limit`，迁移 `v3_14DB`）
- **收信**：带附件且会超过上限时直接拒收（`message.setReject`），寄件人会收到退信，正文也不会入库
- **发信**：附件（含正文内嵌图片）超过上限时报错，提示已用/本次需要/上限
- 个人设置页展示当前邮箱的「存储用量」进度条；接口 `GET /api/account/storage?accountId=`（权限 `account:query`）
- 删除邮件时附件行与 R2 对象一起删掉，用量随之下降；正文存 D1，不计入容量

## 权限里按域名配置「可添加邮箱数」

「权限控制」里编辑角色时可以给每个域名单独设置该角色可添加的邮箱数量（`role.domain_account_limit`，迁移 `v3_15DB`）：

- 值为 0（或不配置）表示该域名不限，仍受角色「邮箱数量」总上限约束
- 添加邮箱时（`POST /account/add`）先校验总上限，再校验该域名的数量上限：
  `该域名下最多只能添加 N 个邮箱（当前已有 M 个）`
- 管理员账号（`ADMIN` 变量）与总上限一样跳过这些限制
- 「域名统计」页的「可添加」列会显示每个域名的上限值，超限时给出原因「该域名已达权限允许的邮箱数量」

## 新增能力总览（v3.18）

| 能力 | 入口 / 接口 | 说明 |
|---|---|---|
| 浏览器新邮件推送 | 个人设置 → 新邮件通知；`/push/*` | Web Push（VAPID + RFC8291 aes128gcm），Service Worker 展示通知，失效订阅自动清理 |
| 两步验证 + 恢复码 | 个人设置 → 账号安全；`/auth/totp/*` | TOTP（30 秒/6 位），10 个一次性恢复码（库里只存 SHA-256），可重新生成 |
| 登录设备 | 个人设置 → 登录设备；`/auth/session/*` | 多端会话列表（设备/IP/登录时间/最近活动）、单端下线、退出其他设备 |
| 登录风控 | - | 连续密码错误 5 次锁定 15 分钟（`login_fail_limit`），新设备登录推送提醒 |
| 限流 | - | 发信/登录为滑动窗口；`send_rate_limit`、`login_rate_limit` 等环境变量可调，0 关闭 |
| 告警通知 | 系统设置 → 告警通知 | 投递率/退信率/失败数/队列失败数超阈值 → Webhook（兼容 TG/钉钉/Slack）或 Telegram，带冷却 |
| 审计日志 | 管理 → 审计日志；`/audit/list` | 设置/角色/用户/注册码/登录/踢设备/导出等敏感操作留痕 |
| 邮件标签 | 侧边栏「标签」/ 右键菜单；`/label/*` | 标签 CRUD、打标签、行内 chip、按标签筛选 |
| 高级筛选 | 邮件列表头部「筛选」 | 只看未读 / 只看有附件 / 按标签 |
| 模板 / 签名 / 通讯录 | 侧边栏「模板与通讯录」；`/template/*`、`/signature/*`、`/contact/*` | 写信插入模板、按域名自动加签名、通讯录导入导出与补全 |
| 收信规则 | 模板与通讯录 → 收信规则；`/rule/*` | 发件人/收件人/主题包含、有附件 → 打标签/标已读/加星标 |
| 异步大群发 | 收件人 > 50 自动入队；`/email/task/*` | `send_task` 队列每批 20 人后台投递，可查看进度、手动重试/删除 |
| 全文搜索 | 搜索类型「全文」 | FTS5(trigram) + 短词 bigram 表，中文双字词也可搜 |
| 导出邮箱 | 列表头部导出 | mbox / zip（每封 .eml），单批 500 封，超出自动分批 |
| 容量清理 | 个人设置 → 清理空间；`/account/storage/*` | 大附件排行、按天数/仅带附件清理、单条删除 |
| 对外发信 API | 模板与通讯录 → API 密钥；`POST /api/public/send` | `X-API-Key` 鉴权，可限定域名与每日额度，明文只显示一次 |
| 管理员代发 | - | ADMIN 可以任意邮箱身份发信，记录归属邮箱所有者 |
| 多语言 | 个人设置 → 语言 | 中文（简体/繁體）、English、日本語 |
