import zh from './zh.js';

// 繁体中文：以简体为底，覆盖高频界面文案。
// 未覆盖的 key 会自动继承 zh，保证与 zh/en 的 key 完全对齐（i18n 校验脚本会检查）。
const overrides = {
    // 导航 / 文件夹
    inbox: '收件匣',
    compose: '撰寫郵件',
    sent: '已寄出',
    drafts: '草稿匣',
    starred: '星號郵件',
    settings: '個人設定',
    manage: '管理',
    mailTools: '範本與通訊錄',

    // 管理菜单
    dashboardTitle: '監控看板',
    analytics: '分析頁',
    domainStat: '網域統計',
    allUsers: '使用者列表',
    allMail: '全部郵件',
    permissions: '權限控制',
    inviteCode: '註冊金鑰',
    auditLog: '稽核日誌',
    SystemSettings: '系統設定',

    // 常用操作
    login: '登入',
    register: '註冊',
    logout: '登出',
    password: '密碼',
    emailAccount: '郵箱帳號',
    save: '儲存',
    cancel: '取消',
    confirm: '確定',
    delete: '刪除',
    change: '修改',
    add: '新增',
    refresh: '重新整理',
    action: '操作',
    reset: '重設',
    search: '搜尋',
    copy: '複製',
    status: '狀態',
    enabled: '已啟用',
    disabled: '已停用',
    unlimited: '無限制',
    all: '全部',
    noData: '暫無資料',
    saveSuccessMsg: '儲存成功',
    subject: '主旨',
    content: '內容',
    sender: '寄件人',

    // 标签 / 筛选
    labels: '標籤',
    label: '標籤',
    labelFilter: '依標籤篩選',
    labelManage: '標籤管理',
    filterUnreadOnly: '只看未讀',
    filterHasAttachment: '只看有附件',

    // 新功能
    templates: '郵件範本',
    templateName: '範本名稱',
    signatures: '簽名',
    signatureName: '簽名名稱',
    contacts: '通訊錄',
    inboxRules: '收信規則',
    sendQueue: '傳送佇列',
    apiKeys: 'API 金鑰',
    securityTitle: '帳號安全',
    totpTitle: '兩步驗證',
    loginDevices: '登入裝置',
    pushTitle: '新郵件通知',
    storageCleanup: '清理空間',
    exportMailbox: '匯出信箱',
    alertTitle: '告警通知',

    // 设置
    language: '語言',
    preferredLanguage: '偏好語言',
    themeStyle: '主題樣式',
    oauthBindTitle: '第三方登入綁定'
};

export default { ...zh, ...overrides };
