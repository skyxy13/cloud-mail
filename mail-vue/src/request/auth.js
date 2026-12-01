import http from '@/axios/index.js';

// 登录设备
export function sessionList() {
    return http.get('/auth/session/list')
}

export function kickSession(token) {
    return http.delete('/auth/session/kick?token=' + encodeURIComponent(token))
}

export function kickOthers() {
    return http.post('/auth/session/kick-others')
}

// 两步验证
export function totpStatus() {
    return http.get('/auth/totp/status')
}

export function totpSetup() {
    return http.post('/auth/totp/setup')
}

export function totpEnable(secret, code) {
    return http.post('/auth/totp/enable', {secret, code})
}

export function totpRegenerateRecovery(data) {
    return http.post('/auth/totp/recovery/regenerate', data)
}

export function totpDisable(data) {
    return http.post('/auth/totp/disable', data)
}
