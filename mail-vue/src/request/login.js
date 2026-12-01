import http from '@/axios/index.js';

export function login(email, password, token, totpCode) {
    return http.post('/login', {email, password, token, totpCode})
}

export function logout() {
    return http.delete('/logout')
}

export function register(form) {
    return http.post('/register', form)
}
