<p align="center">
    <img src="doc/demo/logo.png" width="80px" />
    <h1 align="center">Cloud Mail</h1>
    <p align="center"><strong>基于 Cloudflare 的一站式邮箱服务平台</strong></p>
    <p align="center">
        <a href="https://www.cloudflare.com/" target="_blank">
            <img src="https://img.shields.io/badge/Cloudflare-F38020?labelColor=F38020&amp;color=F38020&amp;logo=cloudflare&amp;logoColor=white" alt="Cloudflare" />
        </a>
        <a href="https://github.com/maillab/cloud-mail/releases" target="_blank" >
            <img src="https://img.shields.io/github/v/release/maillab/cloud-mail?logo=github&amp;logoColor=white" alt="releases" />
        </a>
        <a href="https://github.com/maillab/cloud-mail/tree/main?tab=MIT-1-ov-file" target="_blank" >
            <img src="https://img.shields.io/badge/license-MIT-green" />
        </a>  
    </p>
    <p align="center" >
        <a href="https://skymail.ink">在线演示</a> · <a href="https://docs.skymail.ink">部署文档</a> ·
        <a align="center"><a href="README-en.md">English</a> | 简体中文 | <a href="README-ja.md">日本語</a></a>
    </p>
    <p align="center">
        <a href="https://trendshift.io/repositories/20459" target="_blank" >
            <img src="https://trendshift.io/api/badge/repositories/20459" alt="trendshift" >
        </a>
        <a href="https://hellogithub.com/repository/1b1da1f9ae4c4175baa3d762b4e0ba41" target="_blank">
            <img src="https://api.hellogithub.com/v1/widgets/recommend.svg?rid=1b1da1f9ae4c4175baa3d762b4e0ba41" alt="HelloGitHub" />
        </a>
    </p>
</p>


> 新增（v3.18）：浏览器推送、两步验证与恢复码、登录设备管理、告警通知、审计日志、邮件标签与高级筛选、
> 模板/签名/通讯录、收信规则、异步大群发、全文搜索（含中文短词）、mbox/zip 导出、容量清理、对外发信 API Key、多语言。

## 项目简介

只需要一个域名，就可以创建多个不同的邮箱，类似各大邮箱平台，本项目支持部署到 Cloudflare Workers ，降低服务器成本，搭建自己的邮箱服务

## 项目展示

| ![](/doc/demo/demo.jpg)  | ![](/doc/demo/demo1.jpg) |
|--------------------------|--------------------------|
| ![](/doc/demo/demo2.jpg) | ![](/doc/demo/demo3.jpg) |


## 推荐项目

<table>
  <tr>
    <td valign="middle">
      <a href="https://github.com/pixtalelab/pixtale">
        <img width="30" src="https://img.022335.xyz/logo.png" alt="Pixtale" align="middle">
      </a>
    </td>
    <td valign="middle">
      <a href="https://github.com/pixtalelab/pixtale">Pixtale</a>
    </td>
    <td valign="middle">
      一个自托管云存储相册应用
    </td>
  </tr>
</table>

## 功能介绍

- **💰 低成本使用**： 可部署到 Cloudflare Workers 降低服务器成本

- **💻 响应式设计**：响应式布局自动适配PC和大部分手机端浏览器

- **📧 邮件发送**：集成 Cloudflare Email 和 Resend / Mailtrap / AhaSend / Plunk / Sendflare 发送邮件，支持群发、定时发送、独立 Reply-To、退信抑制名单、域名每日配额（见 [doc/send-features.md](doc/send-features.md)）

- **🛡️ 管理员功能**：可以对用户，邮件进行管理，RABC权限控制对功能及使用资源限制

- **📦 附件收发**：支持收发附件，使用R2对象存储保存和下载文件

- **🔔 邮件推送**：接收邮件后可以转发到TG机器人或其他服务商邮箱

- **📡 开放API**：支持使用API批量生成用户，多条件查询邮件 

- **🔢 验证码识别**：使用Workers AI，自动识别邮件验证码 

- **📈 数据可视化**：使用ECharts对系统数据详情，用户邮件增长可视化显示

- **🎨 个性化设置**：可以自定义网站标题，登录背景，透明度

- **🤖 人机验证**：集成Turnstile人机验证，防止人机批量注册

- **📜 更多功能**：正在开发中...



## 技术栈

- **平台**：[Cloudflare Workers](https://developers.cloudflare.com/workers/)

- **Web框架**：[Hono](https://hono.dev/)

- **ORM：**[Drizzle](https://orm.drizzle.team/)

- **前端框架**：[Vue3](https://vuejs.org/) 

- **UI框架**：[Element Plus](https://element-plus.org/) 

- **邮件发送：** [Cloudflare Email](https://developers.cloudflare.com/email-service/) / [Resend](https://resend.com/) / [Mailtrap](https://mailtrap.io/) / [AhaSend](https://ahasend.com/) / [Plunk](https://www.useplunk.com/) / [Sendflare](https://sendflare.com/)

- **缓存**：[Cloudflare KV](https://developers.cloudflare.com/kv/)

- **数据库**：[Cloudflare D1](https://developers.cloudflare.com/d1/)

- **文件存储**：[Cloudflare R2](https://developers.cloudflare.com/r2/)

## 目录结构

```
cloud-mail
├── mail-worker                    # worker后端项目
│   ├── src
│   │   ├── api                    # api接口层
│   │   ├── const                  # 项目常量
│   │   ├── dao                    # 数据访问层
│   │   ├── email                  # 邮件处理接收
│   │   ├── entity                 # 数据库实体
│   │   ├── error                  # 自定义异常
│   │   ├── hono                   # web框架配置、拦截器、全局异常等
│   │   ├── i18n                   # 语言国际化
│   │   ├── init                   # 数据库缓存初始化
│   │   ├── model                  # 响应体数据封装
│   │   ├── security               # 身份权限认证
│   │   ├── service                # 业务服务层
│   │   ├── template               # 消息模板
│   │   ├── utils                  # 工具类
│   │   └── index.js               # 入口文件
│   ├── pageckge.json              # 项目依赖
│   └── wrangler.toml              # 项目配置
│
├── mail-vue                       # vue前端项目
│   ├── src
│   │   ├── axios                  # axios配置
│   │   ├── components             # 自定义组件
│   │   ├── echarts                # echarts组件导入
│   │   ├── i18n                   # 语言国际化
│   │   ├── init                   # 入站初始化
│   │   ├── layout                 # 主体布局组件
│   │   ├── perm                   # 权限认证
│   │   ├── request                # api接口
│   │   ├── router                 # 路由配置
│   │   ├── store                  # 全局状态管理
│   │   ├── utils                  # 工具类
│   │   ├── views                  # 页面组件
│   │   ├── app.vue                # 入口组件
│   │   ├── main.js                # 入口js
│   │   └── style.css              # 全局css
│   ├── package.json               # 项目依赖
└── └── env.release                # 项目配置
```

## 许可证

本项目采用 [MIT](LICENSE) 许可证	


## 交流

[Telegram](https://t.me/cloud_mail_tg)

## v3.18 功能总览

> 每个功能都标了「界面入口」，方便直接找到；升级方式见 [doc/upgrade-v3.18.md](doc/upgrade-v3.18.md)。

### 一、通知与在线状态

| 功能 | 说明 | 界面入口 |
| --- | --- | --- |
| 浏览器推送 | 新邮件到达时桌面通知（VAPID + RFC8291 加密，支持多设备、失效订阅自动清理） | 个人设置 → 账号安全 → 新邮件通知 |
| 登录设备与最近活动 | 会话列表显示设备/系统/登录时间/最近活跃，可单独踢下线或一键踢其他设备 | 个人设置 → 账号安全 → 登录设备 |

### 二、账号安全与风控

| 功能 | 说明 | 界面入口 |
| --- | --- | --- |
| 两步验证 | TOTP，支持 10 个一次性恢复码（可重新生成），登录时支持用恢复码代替 | 个人设置 → 账号安全 → 两步验证 |
| 登录保护 | 连续失败锁定、新设备登录提醒（推送）、登录/注册/发信/加邮箱滑动窗口限流 | 自动生效 |
| 阈值告警 | 投递率过低、退信率过高、发送失败、队列失败超阈值时推送到 Webhook / Telegram（带冷却） | 系统设置 → 告警通知 |
| 审计日志 | 登录成功/失败/锁定、恢复码使用、踢设备、导出、对外发信等操作留痕 | 管理 → 审计日志 |

### 三、邮件体验

| 功能 | 说明 | 界面入口 |
| --- | --- | --- |
| 标签 | 新建/改名/删除，侧边栏按标签筛选，右键给邮件打标签 | 侧边栏「标签」区域 |
| 高级筛选 | 只看未读 / 只看有附件 / 按标签，可叠加关键字搜索 | 收件箱工具条漏斗图标 |
| 邮件模板 | 新建模板，写信时一键插入主题与正文 | 模板与通讯录 → 邮件模板 |
| 多签名 | 支持全局默认 + 按发件域名各自默认，写信自动带出 | 模板与通讯录 → 签名 |
| 通讯录 | 增删改查、按姓名/邮箱搜索、CSV 导入导出（含分组与备注）、写信时自动补全 | 模板与通讯录 → 通讯录 |
| 收信规则 | 条件（发件人/收件人/主题/是否有附件）+ 动作（打标签/标已读/加星标），多条件为 AND | 模板与通讯录 → 收信规则 |
| 异步大群发 | 收件人多于 50 时自动进队列，每批 20 封投递 | 写信 → 发送后自动入队 |
| 全文搜索 | FTS5 trigram（≥3 字符）+ bigram（2 字中文可搜），可手动重建索引 | 收件箱搜索框 |

### 四、开放能力

| 功能 | 说明 | 界面入口 |
| --- | --- | --- |
| 对外发信 API | `POST /api/public/send`，Header `X-API-Key: cm_xxx`；支持限定发件域名、每日额度、每分钟限流、调用审计 | 模板与通讯录 → API 密钥 |
| 管理员代发 | 管理员写信时可直接选择系统内任意邮箱作为发件人，记录归属于该邮箱所有者 | 写信 → 发件人下拉（仅管理员可见） |
| 多语言 | 简体中文 / 繁體中文 / English / 日本語 | 个人设置 → 偏好语言 |

### 五、存储与运维

| 功能 | 说明 | 界面入口 |
| --- | --- | --- |
| 附件清理 | 支持 KV / R2 / S3 三种存储，孤儿附件由每小时任务清理 | 个人设置 → 清理空间 |
| 邮箱导出 | 导出 mbox 或 zip（每封 .eml，含附件），前端分批拉取 + 64MB 体积保护 | 收件箱工具条下载图标 |
| 发送队列 | 失败自动重试（连续失败 3 次才放弃），队列可重试/删除，显示进度与错误原因 | 模板与通讯录 → 发送队列 |
| 数据库升级 | 后台自愈：管理员登录、每小时 cron、`POST /api/admin/db-upgrade`、`/api/init/<JWT_SECRET>` 四种方式 | 见升级手册 |
| 结构体检 | `GET /api/init/status` 返回 `needUpgrade` 与缺失的表/字段清单 | 命令行/运维 |

### 对外发信示例

```bash
curl -X POST https://your-domain/api/public/send \
  -H "X-API-Key: cm_xxxxxxxx" \
  -H "Content-Type: application/json" \
  -d '{"from":"noreply@your-domain","to":["user@example.com"],"subject":"标题","html":"<p>正文</p>"}'
```

## 升级说明

- v3.18 新增功能与升级步骤见 [doc/upgrade-v3.18.md](doc/upgrade-v3.18.md)
