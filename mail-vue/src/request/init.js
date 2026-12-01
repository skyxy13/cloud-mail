import http from '@/axios/index.js';

// 数据库状态：是否已初始化、是否需要执行迁移
export function initStatus() {
    return http.get('/init/status', {noMsg: true})
}

// 管理员用登录态触发数据库升级（不需要 JWT_SECRET）
export function dbUpgrade() {
    return http.post('/admin/db-upgrade', {}, {noMsg: true})
}
