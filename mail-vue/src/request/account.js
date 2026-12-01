import http from '@/axios/index.js'

export function accountList(accountId, size, lastSort) {
    return http.get('/account/list', {params: {accountId, size, lastSort}});
}

export function accountAdd(email,token) {
    return http.post('/account/add', {email,token})
}

export function accountSetName(accountId,name) {
    return http.put('/account/setName', {name,accountId})
}

export function accountDelete(accountId) {
    return http.delete('/account/delete', {params: {accountId}})
}

export function accountSetAllReceive(accountId) {
    return http.put('/account/setAllReceive', {accountId})
}

// 容量清理：占用最大的邮件
export function accountStorageTop(accountId, size = 20) {
    return http.get('/account/storage/top', {params: {accountId, size}})
}

// 容量清理：批量清理（进回收站）
export function accountStorageClean(data) {
    return http.post('/account/storage/clean', data)
}

export function accountStorage(accountId) {
    return http.get('/account/storage', {params: {accountId}});
}

export function accountSetAsTop(accountId) {
    return http.put('/account/setAsTop', {accountId})
}