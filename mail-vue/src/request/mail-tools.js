import http from '@/axios/index.js';

// 模板
export function templateList() {
    return http.get('/template/list')
}

export function templateAdd(data) {
    return http.post('/template/add', data)
}

export function templateSet(data) {
    return http.put('/template/set', data)
}

export function templateDelete(templateId) {
    return http.delete('/template/delete?templateId=' + templateId)
}

// 签名
export function signatureList() {
    return http.get('/signature/list')
}

export function signatureFor(email) {
    return http.get('/signature/for', {params: {email}, noMsg: true})
}

export function signatureAdd(data) {
    return http.post('/signature/add', data)
}

export function signatureSet(data) {
    return http.put('/signature/set', data)
}

export function signatureDelete(signatureId) {
    return http.delete('/signature/delete?signatureId=' + signatureId)
}

// API 密钥
export function apiKeyList() {
    return http.get('/apikey/list')
}

export function apiKeyCreate(data) {
    return http.post('/apikey/create', data)
}

export function apiKeySet(data) {
    return http.put('/apikey/set', data)
}

export function apiKeyDelete(keyId) {
    return http.delete('/apikey/delete?keyId=' + keyId)
}

// 收信规则
export function ruleList() {
    return http.get('/rule/list')
}

export function ruleAdd(data) {
    return http.post('/rule/add', data)
}

export function ruleSet(data) {
    return http.put('/rule/set', data)
}

export function ruleDelete(ruleId) {
    return http.delete('/rule/delete?ruleId=' + ruleId)
}

// 发送队列
export function taskList(params = {}) {
    return http.get('/email/task/list', {params})
}

export function taskRetry(taskId) {
    return http.post('/email/task/retry', {taskId})
}

export function taskDelete(taskId) {
    return http.delete('/email/task/delete?taskId=' + taskId)
}

// 通讯录
export function contactList(params = {}) {
    return http.get('/contact/list', {params})
}

export function contactAdd(data) {
    return http.post('/contact/add', data)
}

export function contactSet(data) {
    return http.put('/contact/set', data)
}

export function contactDelete(contactIds) {
    return http.delete('/contact/delete?contactIds=' + contactIds)
}

export function contactImport(content) {
    return http.post('/contact/import', {content})
}

export function contactExport() {
    return http.get('/contact/export', {responseType: 'blob', noMsg: true})
}
