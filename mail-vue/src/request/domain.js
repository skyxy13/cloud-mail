import http from '@/axios/index.js';

export function domainStat() {
    return http.get('/domain/stat')
}
