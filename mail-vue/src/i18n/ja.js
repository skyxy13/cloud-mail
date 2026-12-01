import en from './en.js';

// 日本語：英語をベースに主要な UI 文言を日本語化。
// 未翻訳の key は en を継承するので、key の対応関係は常に保たれる。
const overrides = {
    // ナビゲーション
    inbox: '受信トレイ',
    compose: 'メールを作成',
    sent: '送信済み',
    drafts: '下書き',
    starred: 'スター付き',
    settings: '個人設定',
    manage: '管理',
    mailTools: 'テンプレートと連絡先',

    // 管理メニュー
    dashboardTitle: '配信ダッシュボード',
    analytics: '分析',
    domainStat: 'ドメイン統計',
    allUsers: 'ユーザー一覧',
    allMail: 'すべてのメール',
    permissions: '権限設定',
    inviteCode: '登録キー',
    auditLog: '監査ログ',
    SystemSettings: 'システム設定',

    // よく使う操作
    login: 'ログイン',
    register: '新規登録',
    logout: 'ログアウト',
    password: 'パスワード',
    emailAccount: 'メールアドレス',
    save: '保存',
    cancel: 'キャンセル',
    confirm: '確認',
    delete: '削除',
    change: '変更',
    add: '追加',
    refresh: '更新',
    action: '操作',
    reset: 'リセット',
    search: '検索',
    copy: 'コピー',
    status: 'ステータス',
    enabled: '有効',
    disabled: '無効',
    unlimited: '無制限',
    all: 'すべて',
    noData: 'データがありません',
    saveSuccessMsg: '保存しました',
    subject: '件名',
    content: '本文',
    sender: '差出人',

    // ラベル / フィルター
    labels: 'ラベル',
    label: 'ラベル',
    labelFilter: 'ラベルで絞り込み',
    labelManage: 'ラベル管理',
    filterUnreadOnly: '未読のみ',
    filterHasAttachment: '添付あり',

    // 新機能
    templates: 'メールテンプレート',
    templateName: 'テンプレート名',
    signatures: '署名',
    signatureName: '署名名',
    contacts: '連絡先',
    inboxRules: '受信ルール',
    sendQueue: '送信キュー',
    apiKeys: 'API キー',
    securityTitle: 'アカウントの安全性',
    totpTitle: '二段階認証',
    loginDevices: 'ログイン中の端末',
    pushTitle: '新着メール通知',
    storageCleanup: '容量を整理',
    exportMailbox: 'メールボックスを書き出す',
    alertTitle: 'アラート',

    // 設定
    language: '言語',
    preferredLanguage: '表示言語',
    themeStyle: 'テーマ',
    oauthBindTitle: '外部ログインの連携'
};

export default { ...en, ...overrides };
