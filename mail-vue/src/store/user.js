import { defineStore } from 'pinia'
import {loginUserInfo} from "@/request/my.js";

export const useUserStore = defineStore('user', {
    state: () => ({
        // 给一个安全默认结构：登录信息还没拿到时（登录失败 / 数据库迁移中）
        // 页面里的 user.role.* / user.email 等渲染不会抛 TypeError
        user: {
            userId: 0,
            email: '',
            name: '',
            permKeys: [],
            account: {},
            role: {},
            sendCount: 0,
            accountCount: 0
        },
        refreshList: 0,
    }),
    actions: {
        refreshUserList() {
            loginUserInfo().then(user => {
                this.refreshList ++
            })
        },
        refreshUserInfo() {
            loginUserInfo().then(user => {
                this.user = user
            })
        }
    }
})