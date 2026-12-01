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
