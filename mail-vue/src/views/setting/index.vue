<template>
  <div class="settings-page">
    <el-scrollbar height="100%">
  <div class="box">
    <div class="container">
      <div class="title">{{$t('profile')}}</div>
      <div class="item setting-row">
        <div>{{$t('username')}}</div>
        <div>
          <span v-if="setNameShow" class="edit-name-input">
            <el-input v-model="accountName"  ></el-input>
            <span class="edit-name" @click="setName">
             {{$t('save')}}
            </span>
          </span>
          <span v-else class="user-name">
            <span >{{ userStore.user.name }}</span>
            <span class="edit-name" @click="showSetName">
             {{$t('change')}}
            </span>
          </span>
        </div>
      </div>
      <div class="item setting-row">
        <div>{{$t('emailAccount')}}</div>
        <div>{{ userStore.user.email }}</div>
      </div>
      <div class="item setting-row" v-if="storage">
        <div>{{ $t('storageUsage') }}</div>
        <div class="storage-cell">
          <el-progress
              :percentage="storage.unlimited ? 0 : storage.percent"
              :status="storage.unlimited ? 'success' : (storage.percent >= 90 ? 'exception' : undefined)"
              :stroke-width="8"
              :show-text="false"
              class="storage-progress"/>
          <span class="storage-text">
            {{ storage.unlimited
                ? $t('storageUsedOnly', {used: storage.usedText})
                : $t('storageUsed', {used: storage.usedText, limit: storage.limitText}) }}
          </span>
          <el-button size="small" text type="primary" @click="openCleanup">{{ $t('storageCleanup') }}</el-button>
        </div>
      </div>
      <div class="item setting-row">
        <div>{{$t('password')}}</div>
        <div>
          <el-button type="primary" @click="pwdShow = true">{{$t('changePwdBtn')}}</el-button>
        </div>
      </div>
    </div>
    <div class="oauth-bind" v-if="oauthProviders.length">
      <div class="title">{{$t('oauthBindTitle')}}</div>
      <div class="oauth-bind-desc">{{$t('oauthBindDesc')}}</div>
      <div class="oauth-bind-list">
        <div class="oauth-bind-row" v-for="p in oauthProviders" :key="p.key">
          <div class="oauth-bind-name">
            <el-avatar v-if="p.iconType === 'image'" :src="p.icon" :size="20"/>
            <Icon v-else :icon="p.icon" width="20" height="20"/>
            <span>{{ p.label }}</span>
          </div>
          <div class="oauth-bind-action">
            <template v-if="boundMap[p.key]">
              <span class="oauth-bind-account" :title="boundMap[p.key].username">
                {{ boundMap[p.key].username || boundMap[p.key].name || $t('oauthBound') }}
              </span>
              <el-button size="small" @click="unbind(p.key)">{{$t('oauthUnbind')}}</el-button>
            </template>
            <el-button v-else size="small" type="primary" @click="startBind(p.key)">
              {{$t('oauthBind')}}
            </el-button>
          </div>
        </div>
      </div>
    </div>
    <div class="security">
      <div class="title">{{ $t('securityTitle') }}</div>

      <div class="item setting-row" v-if="pushSupported">
        <div>{{ $t('pushTitle') }}</div>
        <div class="totp-cell">
          <span class="totp-status" :class="{ on: push.enabled }">
            {{ push.enabled ? $t('pushOn') : $t('pushOff') }}
          </span>
          <el-button size="small" :type="push.enabled ? 'default' : 'primary'" :loading="pushLoading" @click="togglePush">
            {{ push.enabled ? $t('pushDisableBtn') : $t('pushEnableBtn') }}
          </el-button>
        </div>
      </div>
      <div class="totp-desc" v-if="pushSupported">{{ $t('pushDesc') }}</div>

      <div class="item setting-row">
        <div>{{ $t('totpTitle') }}</div>
        <div class="totp-cell">
          <span class="totp-status" :class="{ on: totp.enabled }">
            {{ totp.enabled ? $t('totpEnabled') : $t('totpDisabled') }}
          </span>
          <el-button v-if="!totp.enabled" size="small" type="primary" @click="startTotp">
            {{ $t('totpEnableBtn') }}
          </el-button>
          <el-button v-else size="small" @click="disableTotpShow = true">{{ $t('totpDisableBtn') }}</el-button>
        </div>
      </div>
      <div class="item setting-row" v-if="totp.enabled">
        <div>{{ $t('recoveryCodesTitle') }}</div>
        <div class="totp-cell">
          <span class="totp-status">{{ $t('recoveryCodesLeft', {count: totp.recoveryCodesLeft}) }}</span>
          <el-button size="small" @click="regenRecoveryShow = true">{{ $t('recoveryRegenerate') }}</el-button>
        </div>
      </div>
      <div class="totp-desc">{{ $t('totpDesc') }}</div>

      <div class="item setting-row">
        <div>{{ $t('loginDevices') }}</div>
        <div>
          <el-button size="small" :loading="sessionLoading" @click="loadSessions">{{ $t('refresh') }}</el-button>
          <el-button size="small" v-if="sessions.length > 1" @click="killOthers">{{ $t('kickOthers') }}</el-button>
        </div>
      </div>
      <div class="device-list">
        <div class="device-row" v-for="item in sessions" :key="item.tokenFingerprint">
          <div class="device-info">
            <div class="device-name">
              {{ deviceLabel(item) }}
              <el-tag v-if="item.current" size="small" type="success" class="device-current">{{ $t('currentDevice') }}</el-tag>
            </div>
            <div class="device-meta">
              <span v-if="item.ip">{{ item.ip }}</span>
              <span v-if="item.loginTime">{{ $t('deviceLoginAt', {time: formatDeviceTime(item.loginTime)}) }}</span>
              <span v-if="item.lastActive && item.lastActive !== item.loginTime">
                {{ $t('deviceLastActive', {time: formatDeviceTime(item.lastActive)}) }}
              </span>
            </div>
          </div>
          <el-button size="small" :disabled="item.current" @click="kickOne(item)">{{ $t('kick') }}</el-button>
        </div>
        <div class="device-empty" v-if="sessions.length === 0">{{ $t('noData') }}</div>
      </div>
    </div>

    <el-dialog v-model="totpSetupShow" :title="$t('totpEnableBtn')" width="460px">
      <div class="totp-setup">
        <div class="totp-setup-desc">{{ $t('totpSetupDesc') }}</div>
        <div class="totp-secret">
          <span class="totp-secret-value">{{ totpForm.secret }}</span>
          <el-button size="small" text @click="copySecret">{{ $t('copy') }}</el-button>
        </div>
        <div class="totp-otpauth">{{ totpForm.otpauth }}</div>
        <el-input v-model="totpForm.code" maxlength="6" :placeholder="$t('totpCodePlaceholder')"
                  @keyup.enter="enableTotp"/>
      </div>
      <template #footer>
        <el-button @click="totpSetupShow = false">{{ $t('cancel') }}</el-button>
        <el-button type="primary" :loading="totpLoading" @click="enableTotp">{{ $t('confirm') }}</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="recoveryShow" :title="$t('recoveryCodesTitle')" width="460px">
      <div class="totp-setup-desc">{{ $t('recoveryCodesDesc') }}</div>
      <div class="recovery-grid">
        <span class="recovery-code" v-for="code in recoveryCodes" :key="code">{{ code }}</span>
      </div>
      <template #footer>
        <el-button @click="copyRecovery">{{ $t('copy') }}</el-button>
        <el-button type="primary" @click="recoveryShow = false">{{ $t('confirm') }}</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="regenRecoveryShow" :title="$t('recoveryRegenerate')" width="380px">
      <div class="totp-setup-desc">{{ $t('recoveryRegenerateDesc') }}</div>
      <el-input v-model="regenForm.password" type="password" :placeholder="$t('totpOrPassword')" class="totp-disable-input"/>
      <template #footer>
        <el-button @click="regenRecoveryShow = false">{{ $t('cancel') }}</el-button>
        <el-button type="primary" :loading="totpLoading" @click="regenRecovery">{{ $t('confirm') }}</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="disableTotpShow" :title="$t('totpDisableBtn')" width="380px">
      <div class="totp-setup-desc">{{ $t('totpDisableDesc') }}</div>
      <el-input v-model="disableForm.password" type="password" :placeholder="$t('totpOrPassword')" class="totp-disable-input"/>
      <template #footer>
        <el-button @click="disableTotpShow = false">{{ $t('cancel') }}</el-button>
        <el-button type="danger" :loading="totpLoading" @click="disableTotp">{{ $t('confirm') }}</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="cleanupShow" :title="$t('storageCleanup')" width="560px">
      <div class="cleanup-desc">{{ $t('storageCleanupDesc') }}</div>
      <div class="cleanup-form">
        <span>{{ $t('cleanupMode') }}</span>
        <el-radio-group v-model="cleanupForm.mode" size="small">
          <el-radio-button label="old" value="old">{{ $t('cleanupModeOld') }}</el-radio-button>
          <el-radio-button label="all" value="all">{{ $t('cleanupModeAll') }}</el-radio-button>
        </el-radio-group>
        <el-input-number v-if="cleanupForm.mode === 'old'" v-model="cleanupForm.beforeDays" :min="1" :max="3650"
                         size="small" controls-position="right"/>
        <span v-if="cleanupForm.mode === 'old'">{{ $t('cleanupDaysUnit') }}</span>
        <el-checkbox v-model="cleanupForm.onlyAttachments">{{ $t('cleanupOnlyAttachments') }}</el-checkbox>
      </div>

      <div class="cleanup-title">{{ $t('cleanupTopTitle') }}</div>
      <el-table :data="topEmails" size="small" max-height="260px" v-loading="cleanupLoading">
        <el-table-column prop="subject" :label="$t('subject')" min-width="180" show-overflow-tooltip/>
        <el-table-column prop="sendEmail" :label="$t('sender')" min-width="160" show-overflow-tooltip/>
        <el-table-column :label="$t('attachmentSize')" width="110">
          <template #default="{ row }">{{ row.bytesText }}</template>
        </el-table-column>
        <el-table-column prop="attCount" :label="$t('attachmentCount')" width="90"/>
        <el-table-column :label="$t('action')" width="80">
          <template #default="{ row }">
            <el-button size="small" text type="danger" @click="removeOne(row)">{{ $t('delete') }}</el-button>
          </template>
        </el-table-column>
      </el-table>

      <template #footer>
        <el-button @click="cleanupShow = false">{{ $t('cancel') }}</el-button>
        <el-button type="danger" :loading="cleanupLoading" @click="runCleanup">{{ $t('cleanupRunBtn') }}</el-button>
      </template>
    </el-dialog>

    <div class="language">
      <div class="title">{{$t('language')}}</div>
      <div class="language-row setting-row">
        <div>{{$t('preferredLanguage')}}</div>
        <el-select
            :model-value="langSelect"
            class="language-select"
            placeholder="Select"
            @change="changeLang"
        >
          <el-option label="中文（简体）" value="zh" @pointerdown.prevent.stop="changeLang('zh')"/>
          <el-option label="中文（繁體）" value="zh-TW" @pointerdown.prevent.stop="changeLang('zh-TW')"/>
          <el-option label="English" value="en" @pointerdown.prevent.stop="changeLang('en')"/>
          <el-option label="日本語" value="ja" @pointerdown.prevent.stop="changeLang('ja')"/>
        </el-select>
      </div>
    </div>
    <div class="preference-item">
      <div class="title" id="theme-label">{{$t('themeStyle')}}</div>
      <ThemeSelector/>
    </div>
    <div class="preference-item">
      <div class="title">{{$t('noticeTitle')}}</div>
      <div class="language-row setting-row">
        <div>{{$t('noticeInfo')}}</div>
        <div>
          <el-button @click="uiStore.showNotice()">{{$t('viewNotice')}}</el-button>
        </div>
      </div>
    </div>
    <div class="del-email" v-perm="'my:delete'">
      <div class="title">{{$t('deleteUser')}}</div>
      <div style="color: var(--regular-text-color);">
        {{$t('delAccountMsg')}}
      </div>
      <div>
        <el-button type="primary" @click="deleteConfirm">{{$t('deleteUserBtn')}}</el-button>
      </div>
    </div>
    <el-dialog v-model="pwdShow" :title="$t('changePassword')" width="340">
      <div class="update-pwd">
        <el-input type="password" :placeholder="$t('newPassword')" v-model="form.password" autocomplete="off" @keyup.enter="submitPwd"/>
        <el-input type="password" :placeholder="$t('confirmPassword')" v-model="form.newPwd" autocomplete="off" @keyup.enter="submitPwd"/>
        <el-button type="primary" :loading="setPwdLoading" @click="submitPwd">{{$t('save')}}</el-button>
      </div>
    </el-dialog>
  </div>
    </el-scrollbar>
  </div>
</template>
<script setup>
import {computed, reactive, ref, defineOptions, onMounted, watch} from 'vue'
import {resetPassword, userDelete} from "@/request/my.js";
import {oauthMyList, oauthMyBind, oauthMyUnbind} from "@/request/ouath.js";
import {Icon} from "@iconify/vue";
import {useUserStore} from "@/store/user.js";
import router from "@/router/index.js";
import {accountSetName, accountStorage, accountStorageClean, accountStorageTop} from "@/request/account.js";
import {
  kickOthers as requestKickOthers,
  kickSession,
  sessionList,
  totpDisable,
  totpEnable as requestTotpEnable,
  totpRegenerateRecovery,
  totpSetup,
  totpStatus
} from "@/request/auth.js";
import {useAccountStore} from "@/store/account.js";
import {useI18n} from "vue-i18n";
import {useSettingStore} from "@/store/setting.js";
import {pushSubscribe, pushUnsubscribe, pushVapid} from "@/request/push.js";
import {tzDayjs} from "@/utils/day.js";
import {useUiStore} from "@/store/ui.js";
import ThemeSelector from "@/components/theme-selector/index.vue";

const { t } = useI18n()
const accountStore = useAccountStore()
const settingStore = useSettingStore()
const uiStore = useUiStore()
const userStore = useUserStore();
const setPwdLoading = ref(false)
const setNameShow = ref(false)
const storage = ref(null)

// ===== 新邮件推送 =====
const push = reactive({enabled: false, endpoint: ''})
const pushLoading = ref(false)
const pushSupported = ref(typeof window !== 'undefined' && 'Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window)

function base64UrlToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const raw = window.atob(base64)
  const output = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) output[i] = raw.charCodeAt(i)
  return output
}

async function currentPushSubscription() {
  const registration = await navigator.serviceWorker.ready
  return registration.pushManager.getSubscription()
}

async function loadPushState() {
  if (!pushSupported.value) return
  try {
    const sub = await currentPushSubscription()
    push.enabled = !!sub
    push.endpoint = sub?.endpoint || ''
  } catch (e) {
    push.enabled = false
  }
}

async function togglePush() {
  if (!pushSupported.value) return
  pushLoading.value = true

  try {
    if (push.enabled) {
      const sub = await currentPushSubscription()
      if (sub) {
        await pushUnsubscribe(sub.endpoint).catch(() => {})
        await sub.unsubscribe().catch(() => {})
      }
      ElMessage({message: t('pushDisabledMsg'), type: 'success', plain: true})
    } else {
      const permission = await Notification.requestPermission()
      if (permission !== 'granted') {
        ElMessage({message: t('pushPermissionDenied'), type: 'warning', plain: true})
        return
      }

      const {publicKey} = await pushVapid()
      const registration = await navigator.serviceWorker.ready
      let sub = await registration.pushManager.getSubscription()

      if (!sub) {
        sub = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: base64UrlToUint8Array(publicKey)
        })
      }

      const raw = sub.toJSON()
      await pushSubscribe({
        endpoint: sub.endpoint,
        p256dh: raw.keys?.p256dh || '',
        auth: raw.keys?.auth || ''
      })

      ElMessage({message: t('pushEnabledMsg'), type: 'success', plain: true})
    }
  } catch (e) {
    ElMessage({message: e?.message || t('pushFailed'), type: 'error', plain: true})
  } finally {
    pushLoading.value = false
    loadPushState()
  }
}

// ===== 容量清理 =====
const cleanupShow = ref(false)
const cleanupLoading = ref(false)
const topEmails = ref([])
const cleanupForm = reactive({mode: 'old', beforeDays: 90, onlyAttachments: false})

function openCleanup() {
  cleanupShow.value = true
  loadTopEmails()
}

function loadTopEmails() {
  const accountId = accountStore.currentAccountId
  if (!accountId) return
  cleanupLoading.value = true
  accountStorageTop(accountId).then(list => {
    topEmails.value = list || []
  }).catch(() => {}).finally(() => {
    cleanupLoading.value = false
  })
}

function runCleanup() {
  const accountId = accountStore.currentAccountId
  if (!accountId) return
  ElMessageBox.confirm(t('cleanupConfirm'), {
    confirmButtonText: t('confirm'),
    cancelButtonText: t('cancel'),
    type: 'warning'
  }).then(() => {
    cleanupLoading.value = true
    return accountStorageClean({
      accountId,
      mode: cleanupForm.mode,
      beforeDays: cleanupForm.mode === 'old' ? cleanupForm.beforeDays : 0,
      onlyAttachments: cleanupForm.onlyAttachments ? 1 : 0
    })
  }).then(num => {
    ElMessage({message: t('cleanupDone', {count: num || 0}), type: 'success', plain: true})
    loadTopEmails()
    loadStorage()
  }).catch(() => {}).finally(() => {
    cleanupLoading.value = false
  })
}

function removeOne(row) {
  const accountId = accountStore.currentAccountId
  if (!accountId) return
  ElMessageBox.confirm(t('deleteEmailConfirm'), {
    confirmButtonText: t('confirm'),
    cancelButtonText: t('cancel'),
    type: 'warning'
  }).then(() => {
    return accountStorageClean({accountId, mode: 'single', emailIds: [row.emailId]})
  }).then(() => {
    loadTopEmails()
    loadStorage()
  }).catch(() => {})
}

// ===== 两步验证 =====
const totp = reactive({enabled: false, recoveryCodesLeft: 0})
const recoveryShow = ref(false)
const regenRecoveryShow = ref(false)
const recoveryCodes = ref([])
const regenForm = reactive({password: ''})
const totpSetupShow = ref(false)
const disableTotpShow = ref(false)
const totpLoading = ref(false)
const totpForm = reactive({secret: '', otpauth: '', code: ''})
const disableForm = reactive({password: ''})

// ===== 登录设备 =====
const sessions = ref([])
const sessionLoading = ref(false)

// 设备名：浏览器 + 系统，缺信息时退回设备类型
function deviceLabel(item) {
  const parts = [item.browser, item.os].filter(Boolean)
  if (parts.length > 0) return parts.join(' · ')
  return item.device || t('unknownDevice')
}

// 服务端存的是 UTC ISO 字符串，这里按浏览器本地时区展示
function formatDeviceTime(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return tzDayjs(value).format('YYYY-MM-DD HH:mm')
}

function loadTotpStatus() {
  totpStatus().then(data => {
    totp.enabled = !!data?.enabled
    totp.recoveryCodesLeft = data?.recoveryCodesLeft || 0
  }).catch(() => {})
}

function startTotp() {
  totpLoading.value = true
  totpSetup().then(data => {
    totpForm.secret = data.secret
    totpForm.otpauth = data.otpauth
    totpForm.code = ''
    totpSetupShow.value = true
  }).catch(() => {}).finally(() => {
    totpLoading.value = false
  })
}

function enableTotp() {
  if (!totpForm.code) return
  totpLoading.value = true
  requestTotpEnable(totpForm.secret, totpForm.code).then(data => {
    ElMessage({message: t('totpEnabledMsg'), type: 'success', plain: true})
    totpSetupShow.value = false
    // 恢复码只返回这一次，务必备份
    if (data?.recoveryCodes?.length) {
      recoveryCodes.value = data.recoveryCodes
      recoveryShow.value = true
    }
    loadTotpStatus()
  }).catch(() => {}).finally(() => {
    totpLoading.value = false
  })
}

function disableTotp() {
  totpLoading.value = true
  totpDisable({password: disableForm.password}).then(() => {
    ElMessage({message: t('totpDisabledMsg'), type: 'success', plain: true})
    disableTotpShow.value = false
    disableForm.password = ''
    loadTotpStatus()
  }).catch(() => {}).finally(() => {
    totpLoading.value = false
  })
}

function regenRecovery() {
  totpLoading.value = true
  totpRegenerateRecovery({password: regenForm.password}).then(data => {
    recoveryCodes.value = data?.recoveryCodes || []
    recoveryShow.value = true
    regenRecoveryShow.value = false
    regenForm.password = ''
    loadTotpStatus()
  }).catch(() => {}).finally(() => {
    totpLoading.value = false
  })
}

function copyRecovery() {
  navigator.clipboard.writeText(recoveryCodes.value.join('\n')).then(() => {
    ElMessage({message: t('copySuccess'), type: 'success', plain: true})
  }).catch(() => {})
}

function copySecret() {
  navigator.clipboard.writeText(totpForm.secret).then(() => {
    ElMessage({message: t('copySuccess'), type: 'success', plain: true})
  }).catch(() => {})
}

function loadSessions() {
  sessionLoading.value = true
  sessionList().then(list => {
    sessions.value = list || []
  }).catch(() => {}).finally(() => {
    sessionLoading.value = false
  })
}

function kickOne(item) {
  ElMessageBox.confirm(t('kickConfirm'), {
    confirmButtonText: t('confirm'),
    cancelButtonText: t('cancel'),
    type: 'warning'
  }).then(() => kickSession(item.token)).then(() => {
    loadSessions()
  }).catch(() => {})
}

function killOthers() {
  ElMessageBox.confirm(t('kickOthersConfirm'), {
    confirmButtonText: t('confirm'),
    cancelButtonText: t('cancel'),
    type: 'warning'
  }).then(() => requestKickOthers()).then(() => {
    ElMessage({message: t('kickOthersSuccess'), type: 'success', plain: true})
    loadSessions()
  }).catch(() => {})
}
const accountName = ref(null)
const langSelect = ref(settingStore.lang)

defineOptions({
  name: 'setting'
})

const allOauthProviders = [
  {key: 'google', label: 'Google', icon: 'devicon:google', iconType: 'iconify'},
  {key: 'github', label: 'GitHub', icon: 'codicon:github-inverted', iconType: 'iconify'},
  {key: 'linuxdo', label: 'LinuxDo', icon: '/image/linuxdo.webp', iconType: 'image'},
]

const oauthList = ref([])

const boundMap = computed(() => {
  const map = {}
  oauthList.value.forEach(row => {
    if (row.platform) map[row.platform] = row
  })
  return map
})

// 站点启用的平台 + 当前账号已绑定的平台（即使该平台开关已关，也要能解绑）
const oauthProviders = computed(() => allOauthProviders.filter(p =>
  settingStore.settings[p.key + 'Switch'] === 0 || boundMap.value[p.key]
))

function loadOauth() {
  oauthMyList().then(list => {
    oauthList.value = list || []
  }).catch(() => {
    oauthList.value = []
  })
}

loadOauth()

// 绑定入口：跳到第三方授权页，回调仍落在 /login，由登录页识别 bind 标记后写回本账号
function startBind(provider) {
  const clientId = settingStore.settings[provider + 'ClientId']
  if (!clientId) {
    ElMessage({
      message: t('oauthNotConfigured'),
      type: 'error',
      plain: true,
    })
    return
  }
  const redirectUri = encodeURIComponent(window.location.origin + '/login')
  sessionStorage.setItem('oauthProvider', provider)
  sessionStorage.setItem('oauthBindMode', '1')
  const authorizeUrls = {
    linuxdo: `https://connect.linux.do/oauth2/authorize?client_id=${clientId}&redirect_uri=${redirectUri}&response_type=code&scope=openid+profile+email&state=${provider}`,
    github: `https://github.com/login/oauth/authorize?client_id=${clientId}&redirect_uri=${redirectUri}&scope=user:email&state=${provider}`,
    google: `https://accounts.google.com/o/oauth2/v2/auth?client_id=${clientId}&redirect_uri=${redirectUri}&response_type=code&scope=openid+profile+email&state=${provider}`,
  }
  window.location.href = authorizeUrls[provider]
}

function unbind(provider) {
  const row = boundMap.value[provider]
  if (!row) return
  ElMessageBox.confirm(t('oauthUnbindConfirm'), {
    confirmButtonText: t('confirm'),
    cancelButtonText: t('cancel'),
    type: 'warning'
  }).then(() => {
    oauthMyUnbind(row.oauthId).then(() => {
      ElMessage({
        message: t('oauthUnbindSuccess'),
        type: 'success',
        plain: true,
      })
      loadOauth()
    })
  }).catch(() => {})
}

function showSetName() {
  accountName.value = userStore.user.name
  setNameShow.value = true
}

function setName() {

  if (!accountName.value) {
    ElMessage({
      message: t('emptyUserNameMsg'),
      type: 'error',
      plain: true,
    })
    return;
  }

  setNameShow.value = false
  let name = accountName.value

  if (name === userStore.user.name) {
    return
  }

  userStore.user.name = accountName.value

  accountSetName(userStore.user.account.accountId,name).then(() => {
    ElMessage({
      message: t('saveSuccessMsg'),
      type: 'success',
      plain: true,
    })

    accountStore.changeUserAccountName = name

  }).catch(() => {
    userStore.user.name = name
  })
}

function changeLang(lang) {
  let setting = {}
  try {
    setting = JSON.parse(localStorage.getItem('setting') || '{}')
  } catch (e) {
    setting = {}
  }
  localStorage.setItem('setting', JSON.stringify({...setting, lang}))
  window.location.reload()
}

const pwdShow = ref(false)
const form = reactive({
  password: '',
  newPwd: '',
})

const deleteConfirm = () => {
  ElMessageBox.confirm(t('delAccountConfirm'), {
    confirmButtonText: t('confirm'),
    cancelButtonText: t('cancel'),
    type: 'warning'
  }).then(() => {
    userDelete().then(() => {
      localStorage.removeItem('token');
      router.replace('/login');
      ElMessage({
        message: t('delSuccessMsg'),
        type: 'success',
        plain: true,
      })
    })
  })
}


function submitPwd() {

  if (setPwdLoading.value) return

  if (!form.password) {
    ElMessage({
      message: t('emptyPwdMsg'),
      type: 'error',
      plain: true,
    })
    return
  }

  if (form.password.length < 6) {
    ElMessage({
      message: t('pwdLengthMsg'),
      type: 'error',
      plain: true,
    })
    return
  }

  if (form.password !== form.newPwd) {
    ElMessage({
      message: t('confirmPwdFailMsg'),
      type: 'error',
      plain: true,
    })
    return
  }

  setPwdLoading.value = true
  resetPassword(form.password).then(() => {
    ElMessage({
      message: t('saveSuccessMsg'),
      type: 'success',
      plain: true,
    })
    pwdShow.value = false
    setPwdLoading.value = false
    form.password = ''
    form.newPwd = ''
  }).catch(() => {
    setPwdLoading.value = false
  })

}

// 当前邮箱的存储用量（容量上限在系统设置里配，默认 100MB）
function loadStorage() {
  const accountId = accountStore.currentAccountId
  if (!accountId) return
  accountStorage(accountId).then(data => {
    storage.value = data
  }).catch(() => {
    storage.value = null
  })
}

onMounted(loadStorage)
onMounted(() => {
  loadTotpStatus()
  loadSessions()
  loadPushState()
})
watch(() => accountStore.currentAccountId, loadStorage)

</script>
<style scoped lang="scss">
.storage-cell {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 220px;
}

.storage-progress {
  flex: 1 1 auto;
  min-width: 100px;
}

.storage-text {
  font-size: 12px;
  white-space: nowrap;
  color: var(--el-text-color-secondary);
}

.settings-page {
  height: 100%;
  min-height: 0;
  min-width: 0;
  overflow: hidden;
}

.box {
  padding: 40px 40px;

  @media (max-width: 767px) {
    padding: 30px 30px;
  }

  .update-pwd {
    display: flex;
    flex-direction: column;
    gap: 15px;
  }

  .title {
    font-size: 18px;
    font-weight: bold;
  }

  .container {
    font-size: 14px;
    display: grid;
    gap: 20px;
    margin-bottom: 40px;

    .item {
      position: relative;
      .user-name {
        display: grid;
        grid-template-columns: minmax(0, auto) max-content;
        justify-content: start;
        align-items: center;
        span:first-child {
          min-width: 0;
          overflow: hidden;
          white-space: nowrap;
          text-overflow: ellipsis;
        }
      }

      .edit-name-input {
        position: absolute;
        bottom: -6px;
        .el-input {
          width: min(200px,calc(100vw - 222px));
        }
      }

      .edit-name {
        color: #4dabff;
        padding-left: 10px;
        white-space: nowrap;
        cursor: pointer;
      }

    }
  }

  .preference-item,
  .language {
    display: flex;
    flex-direction: column;
    gap: 20px;
    margin-bottom: 40px;
    align-items: flex-start;

  }

  .setting-row {
    width: 100%;
    display: grid;
    grid-template-columns: 120px 220px;
    align-items: center;
    column-gap: 110px;
    font-size: 14px;

    > div:first-child {
      font-weight: bold;
      min-width: 0;
      text-align: left;
    }

    > div:last-child {
      min-width: 0;
      overflow: hidden;
      text-align: left;
    }

    @media (max-width: 767px) {
      grid-template-columns: 120px minmax(0, 1fr);
      column-gap: 24px;
    }
  }

  .language-select {
    width: 110px;
    max-width: 100%;
  }

  .del-email {
    font-size: 14px;
    display: flex;
    flex-direction: column;
    gap: 20px;
  }

  .security {
  .totp-desc {
    padding: 0 0 10px 0;
    font-size: 12px;
    color: var(--el-text-color-secondary);
  }

  .totp-cell {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .totp-status {
    font-size: 13px;
    color: var(--el-text-color-secondary);

    &.on {
      color: var(--el-color-success);
    }
  }

  .device-list {
    padding-bottom: 6px;
  }

  .device-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 8px 0;
    border-bottom: 1px solid var(--el-border-color-lighter);
  }

  .device-name {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
  }

  .device-current {
    height: 18px;
  }

  .device-meta {
    display: flex;
    gap: 10px;
    margin-top: 2px;
    font-size: 12px;
    color: var(--el-text-color-secondary);
  }

  .device-empty {
    padding: 14px 0;
    text-align: center;
    font-size: 13px;
    color: var(--el-text-color-secondary);
  }
}

.recovery-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 8px;
  margin: 10px 0;
}

.recovery-code {
  padding: 6px 8px;
  border-radius: 6px;
  background: var(--el-fill-color-light);
  font-family: monospace;
  font-size: 14px;
  text-align: center;
}

.totp-setup-desc {
  margin-bottom: 10px;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.totp-secret {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}

.totp-secret-value {
  font-family: monospace;
  font-size: 14px;
  word-break: break-all;
}

.totp-otpauth {
  margin-bottom: 10px;
  font-size: 11px;
  color: var(--el-text-color-secondary);
  word-break: break-all;
}

.totp-disable-input {
  margin-top: 6px;
}

.oauth-bind {
    display: flex;
    flex-direction: column;
    gap: 15px;
    margin-bottom: 40px;
    font-size: 14px;
  }

  .oauth-bind-desc {
    color: var(--regular-text-color);
    line-height: 1.6;
  }

  .oauth-bind-list {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .oauth-bind-row {
    display: grid;
    grid-template-columns: minmax(0, auto) max-content;
    justify-content: start;
    align-items: center;
    column-gap: 40px;
  }

  .oauth-bind-name {
    display: flex;
    align-items: center;
    gap: 8px;
    font-weight: bold;
  }

  .oauth-bind-action {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .oauth-bind-account {
    max-width: 180px;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    color: var(--regular-text-color);
  }
}
</style>
