<template>
  <el-scrollbar class="tools-scroll">
    <div class="tools-page">
      <div class="tools-title">{{ $t('mailTools') }}</div>

      <el-tabs v-model="tab">
        <!-- 模板 -->
        <el-tab-pane :label="$t('templates')" name="template">
          <div class="tools-actions">
            <el-button size="small" type="primary" @click="openTemplate(null)">{{ $t('add') }}</el-button>
            <el-button size="small" :loading="loading" @click="loadTemplates">{{ $t('refresh') }}</el-button>
          </div>
          <el-table :data="templates" size="small" v-loading="loading">
            <el-table-column prop="name" :label="$t('templateName')" width="180"/>
            <el-table-column prop="subject" :label="$t('subject')" min-width="200" show-overflow-tooltip/>
            <el-table-column :label="$t('action')" width="140">
              <template #default="{ row }">
                <el-button size="small" text type="primary" @click="openTemplate(row)">{{ $t('change') }}</el-button>
                <el-button size="small" text type="danger" @click="removeTemplate(row)">{{ $t('delete') }}</el-button>
              </template>
            </el-table-column>
          </el-table>
          <div class="tools-empty" v-if="!loading && !templates.length">{{ $t('noData') }}</div>
        </el-tab-pane>

        <!-- 签名 -->
        <el-tab-pane :label="$t('signatures')" name="signature">
          <div class="tools-actions">
            <el-button size="small" type="primary" @click="openSignature(null)">{{ $t('add') }}</el-button>
            <el-button size="small" :loading="loading" @click="loadSignatures">{{ $t('refresh') }}</el-button>
          </div>
          <el-table :data="signatures" size="small" v-loading="loading">
            <el-table-column prop="name" :label="$t('signatureName')" width="160"/>
            <el-table-column :label="$t('signatureDomain')" width="160">
              <template #default="{ row }">{{ row.domain ? '@' + row.domain : $t('all') }}</template>
            </el-table-column>
            <el-table-column :label="$t('default')" width="100">
              <template #default="{ row }">
                <el-tag v-if="row.isDefault" size="small" type="success">{{ $t('default') }}</el-tag>
              </template>
            </el-table-column>
            <el-table-column prop="content" :label="$t('searchSummaryContent')" min-width="220" show-overflow-tooltip/>
            <el-table-column :label="$t('action')" width="140">
              <template #default="{ row }">
                <el-button size="small" text type="primary" @click="openSignature(row)">{{ $t('change') }}</el-button>
                <el-button size="small" text type="danger" @click="removeSignature(row)">{{ $t('delete') }}</el-button>
              </template>
            </el-table-column>
          </el-table>
          <div class="tools-empty" v-if="!loading && !signatures.length">{{ $t('noData') }}</div>
        </el-tab-pane>

        <!-- 通讯录 -->
        <el-tab-pane :label="$t('contacts')" name="contact">
          <div class="tools-actions">
            <el-input v-model="keyword" size="small" :placeholder="$t('searchContacts')" clearable
                      class="tools-search" @keyup.enter="loadContacts" @clear="loadContacts"/>
            <el-button size="small" type="primary" @click="openContact(null)">{{ $t('add') }}</el-button>
            <el-button size="small" @click="importShow = true">{{ $t('importCsv') }}</el-button>
            <el-button size="small" @click="exportContacts">{{ $t('exportCsv') }}</el-button>
          </div>
          <el-table :data="contacts" size="small" v-loading="loading" max-height="calc(100vh - 300px)">
            <el-table-column prop="name" :label="$t('name')" width="160"/>
            <el-table-column prop="email" :label="$t('emailAccount')" min-width="220"/>
            <el-table-column prop="groupName" :label="$t('group')" width="140"/>
            <el-table-column prop="remark" :label="$t('remark')" min-width="160" show-overflow-tooltip/>
            <el-table-column :label="$t('action')" width="140">
              <template #default="{ row }">
                <el-button size="small" text type="primary" @click="openContact(row)">{{ $t('change') }}</el-button>
                <el-button size="small" text type="danger" @click="removeContact(row)">{{ $t('delete') }}</el-button>
              </template>
            </el-table-column>
          </el-table>
          <div class="tools-empty" v-if="!loading && !contacts.length">{{ $t('noData') }}</div>
        </el-tab-pane>
        <!-- 收信规则 -->
        <el-tab-pane :label="$t('inboxRules')" name="rule">
          <div class="tools-actions">
            <el-button size="small" type="primary" @click="openRule(null)">{{ $t('add') }}</el-button>
            <el-button size="small" :loading="loading" @click="loadRules">{{ $t('refresh') }}</el-button>
          </div>
          <div class="tools-hint">{{ $t('ruleHint') }}</div>
          <el-table :data="rules" size="small" v-loading="loading">
            <el-table-column prop="name" :label="$t('ruleName')" width="160"/>
            <el-table-column :label="$t('ruleConditions')" min-width="240">
              <template #default="{ row }">
                <span class="rule-desc">{{ describeRule(row) }}</span>
              </template>
            </el-table-column>
            <el-table-column :label="$t('enabled')" width="90">
              <template #default="{ row }">
                <el-switch :model-value="Number(row.enabled) === 1" size="small" @change="toggleRule(row)"/>
              </template>
            </el-table-column>
            <el-table-column :label="$t('action')" width="140">
              <template #default="{ row }">
                <el-button size="small" text type="primary" @click="openRule(row)">{{ $t('change') }}</el-button>
                <el-button size="small" text type="danger" @click="removeRule(row)">{{ $t('delete') }}</el-button>
              </template>
            </el-table-column>
          </el-table>
          <div class="tools-empty" v-if="!loading && !rules.length">{{ $t('noData') }}</div>
        </el-tab-pane>

        <!-- API 密钥 -->
        <el-tab-pane :label="$t('apiKeys')" name="apikey">
          <div class="tools-actions">
            <el-button size="small" type="primary" @click="openApiKey">{{ $t('createKey') }}</el-button>
            <el-button size="small" :loading="loading" @click="loadApiKeys">{{ $t('refresh') }}</el-button>
          </div>
          <div class="tools-hint">
            {{ $t('apiKeyHint') }}
            <code>POST /api/public/send</code> · Header <code>X-API-Key: cm_xxx</code>
          </div>
          <el-table :data="apiKeys" size="small" v-loading="loading">
            <el-table-column prop="name" :label="$t('keyName')" width="160"/>
            <el-table-column prop="keyPrefix" :label="$t('keyPrefix')" width="140"/>
            <el-table-column :label="$t('keyDomain')" width="140">
              <template #default="{ row }">{{ row.domain ? '@' + row.domain : $t('all') }}</template>
            </el-table-column>
            <el-table-column :label="$t('keyDailyLimit')" width="140">
              <template #default="{ row }">
                {{ row.dailyLimit > 0 ? row.usedToday + ' / ' + row.dailyLimit : $t('unlimited') }}
              </template>
            </el-table-column>
            <el-table-column :label="$t('enabled')" width="90">
              <template #default="{ row }">
                <el-switch :model-value="Number(row.enabled) === 1" size="small" @change="toggleApiKey(row)"/>
              </template>
            </el-table-column>
            <el-table-column :label="$t('action')" width="100">
              <template #default="{ row }">
                <el-button size="small" text type="danger" @click="removeApiKey(row)">{{ $t('delete') }}</el-button>
              </template>
            </el-table-column>
          </el-table>
          <div class="tools-empty" v-if="!loading && !apiKeys.length">{{ $t('noData') }}</div>
        </el-tab-pane>

        <!-- 发送队列 -->
        <el-tab-pane :label="$t('sendQueue')" name="queue">
          <div class="tools-actions">
            <el-button size="small" :loading="loading" @click="loadTasks">{{ $t('refresh') }}</el-button>
          </div>
          <el-table :data="tasks" size="small" v-loading="loading">
            <el-table-column prop="subject" :label="$t('subject')" min-width="200" show-overflow-tooltip/>
            <el-table-column :label="$t('queueRecipients')" width="100">
              <template #default="{ row }">{{ row.total || row.recipients }}</template>
            </el-table-column>
            <el-table-column :label="$t('queueProgress')" width="140">
              <template #default="{ row }">
                {{ row.bulk ? (row.sent + '/' + (row.total || 0)) : '-' }}
              </template>
            </el-table-column>
            <el-table-column :label="$t('status')" width="100">
              <template #default="{ row }">
                <el-tag size="small" :type="row.status === 3 ? 'danger' : (row.status === 2 ? 'success' : 'info')">
                  {{ queueStatus(row.status) }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column prop="error" :label="$t('remark')" min-width="160" show-overflow-tooltip/>
            <el-table-column :label="$t('action')" width="150">
              <template #default="{ row }">
                <el-button v-if="row.status === 3" size="small" text type="primary" @click="retryTask(row)">
                  {{ $t('queueRetry') }}
                </el-button>
                <el-button size="small" text type="danger" @click="deleteTaskRow(row)">{{ $t('delete') }}</el-button>
              </template>
            </el-table-column>
          </el-table>
          <div class="tools-empty" v-if="!loading && !tasks.length">{{ $t('queueEmpty') }}</div>
        </el-tab-pane>
      </el-tabs>
    </div>

    <el-dialog v-model="templateShow" :title="templateForm.templateId ? $t('change') : $t('add')" width="560px">
      <el-input v-model="templateForm.name" :placeholder="$t('templateName')" class="tools-field"/>
      <el-input v-model="templateForm.subject" :placeholder="$t('subject')" class="tools-field"/>
      <el-input v-model="templateForm.content" type="textarea" :rows="8" :placeholder="$t('searchSummaryContent')"/>
      <template #footer>
        <el-button @click="templateShow = false">{{ $t('cancel') }}</el-button>
        <el-button type="primary" :loading="saving" @click="saveTemplate">{{ $t('save') }}</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="signatureShow" :title="signatureForm.signatureId ? $t('change') : $t('add')" width="560px">
      <el-input v-model="signatureForm.name" :placeholder="$t('signatureName')" class="tools-field"/>
      <el-input v-model="signatureForm.domain" :placeholder="$t('signatureDomainPlaceholder')" class="tools-field"/>
      <el-input v-model="signatureForm.content" type="textarea" :rows="6" :placeholder="$t('searchSummaryContent')"/>
      <el-checkbox v-model="signatureForm.isDefault" class="tools-field">{{ $t('signatureSetDefault') }}</el-checkbox>
      <template #footer>
        <el-button @click="signatureShow = false">{{ $t('cancel') }}</el-button>
        <el-button type="primary" :loading="saving" @click="saveSignature">{{ $t('save') }}</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="contactShow" :title="contactForm.contactId ? $t('change') : $t('add')" width="460px">
      <el-input v-model="contactForm.email" :placeholder="$t('emailAccount')" class="tools-field"/>
      <el-input v-model="contactForm.name" :placeholder="$t('name')" class="tools-field"/>
      <el-input v-model="contactForm.groupName" :placeholder="$t('group')" class="tools-field"/>
      <el-input v-model="contactForm.remark" :placeholder="$t('remark')" class="tools-field"/>
      <template #footer>
        <el-button @click="contactShow = false">{{ $t('cancel') }}</el-button>
        <el-button type="primary" :loading="saving" @click="saveContact">{{ $t('save') }}</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="apiKeyShow" :title="$t('createKey')" width="460px">
      <el-input v-model="apiKeyForm.name" :placeholder="$t('keyName')" class="tools-field"/>
      <el-input v-model="apiKeyForm.domain" :placeholder="$t('keyDomainPlaceholder')" class="tools-field"/>
      <el-input-number v-model="apiKeyForm.dailyLimit" :min="0" :max="1000000" class="tools-field"
                       controls-position="right"/>
      <span class="tools-hint">{{ $t('keyDailyLimitHint') }}</span>
      <template #footer>
        <el-button @click="apiKeyShow = false">{{ $t('cancel') }}</el-button>
        <el-button type="primary" :loading="saving" @click="createApiKey">{{ $t('confirm') }}</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="apiKeyResultShow" :title="$t('keyCreatedTitle')" width="520px">
      <div class="tools-hint">{{ $t('keyCreatedHint') }}</div>
      <el-input :model-value="apiKeyResult" readonly class="tools-field"/>
      <template #footer>
        <el-button @click="copyApiKey">{{ $t('copy') }}</el-button>
        <el-button type="primary" @click="apiKeyResultShow = false">{{ $t('confirm') }}</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="ruleShow" :title="ruleForm.ruleId ? $t('change') : $t('add')" width="520px">
      <el-input v-model="ruleForm.name" :placeholder="$t('ruleName')" class="tools-field"/>
      <div class="rule-section">{{ $t('ruleConditions') }}</div>
      <el-input v-model="ruleForm.conditions.fromContains" :placeholder="$t('ruleFromContains')" class="tools-field"/>
      <el-input v-model="ruleForm.conditions.toContains" :placeholder="$t('ruleToContains')" class="tools-field"/>
      <el-input v-model="ruleForm.conditions.subjectContains" :placeholder="$t('ruleSubjectContains')" class="tools-field"/>
      <el-checkbox v-model="ruleForm.conditions.hasAttachment" class="tools-field">{{ $t('filterHasAttachment') }}</el-checkbox>
      <div class="rule-section">{{ $t('ruleActions') }}</div>
      <el-select v-model="ruleForm.actions.labelId" clearable :placeholder="$t('filterLabel')" class="tools-field rule-select">
        <el-option v-for="item in labels" :key="item.labelId" :value="item.labelId" :label="item.name"/>
      </el-select>
      <div class="rule-actions-row">
        <el-checkbox v-model="ruleForm.actions.markRead">{{ $t('ruleMarkRead') }}</el-checkbox>
        <el-checkbox v-model="ruleForm.actions.star">{{ $t('star') }}</el-checkbox>
      </div>
      <template #footer>
        <el-button @click="ruleShow = false">{{ $t('cancel') }}</el-button>
        <el-button type="primary" :loading="saving" @click="saveRule">{{ $t('save') }}</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="importShow" :title="$t('importCsv')" width="520px">
      <div class="tools-hint">{{ $t('importCsvHint') }}</div>
      <el-input v-model="importContent" type="textarea" :rows="10" :placeholder="$t('importCsvPlaceholder')"/>
      <template #footer>
        <el-button @click="importShow = false">{{ $t('cancel') }}</el-button>
        <el-button type="primary" :loading="saving" @click="runImport">{{ $t('confirm') }}</el-button>
      </template>
    </el-dialog>
  </el-scrollbar>
</template>

<script setup>
  import {onMounted, reactive, ref, watch} from 'vue'
  import {
    contactAdd, contactDelete, contactExport, contactImport, contactList, contactSet,
    apiKeyCreate, apiKeyDelete, apiKeyList, apiKeySet,
    ruleAdd, ruleDelete, ruleList, ruleSet,
    signatureAdd, signatureDelete, signatureList, signatureSet,
    taskDelete, taskList, taskRetry,
    templateAdd, templateDelete, templateList, templateSet
  } from '@/request/mail-tools.js'
  import {labelList} from '@/request/label.js'
  import {useI18n} from 'vue-i18n'

  defineOptions({name: 'mail-tools'})

  const {t} = useI18n()

  const tab = ref('template')
  const loading = ref(false)
  const saving = ref(false)

  const templates = ref([])
  const rules = ref([])
  const apiKeys = ref([])
  const apiKeyShow = ref(false)
  const apiKeyResultShow = ref(false)
  const apiKeyResult = ref('')
  const apiKeyForm = reactive({name: '', domain: '', dailyLimit: 0})
  const tasks = ref([])
  const labels = ref([])
  const ruleShow = ref(false)
  const ruleForm = reactive({
    ruleId: null,
    name: '',
    conditions: {fromContains: '', toContains: '', subjectContains: '', hasAttachment: false},
    actions: {labelId: null, markRead: false, star: false}
  })
  const signatures = ref([])
  const contacts = ref([])
  const keyword = ref('')

  const templateShow = ref(false)
  const signatureShow = ref(false)
  const contactShow = ref(false)
  const importShow = ref(false)
  const importContent = ref('')

  const templateForm = reactive({templateId: null, name: '', subject: '', content: ''})
  const signatureForm = reactive({signatureId: null, name: '', content: '', domain: '', isDefault: false})
  const contactForm = reactive({contactId: null, email: '', name: '', groupName: '', remark: ''})

  function loadTemplates() {
    loading.value = true
    templateList().then(list => {
      templates.value = list || []
    }).catch(() => {}).finally(() => {
      loading.value = false
    })
  }

  function loadSignatures() {
    loading.value = true
    signatureList().then(list => {
      signatures.value = list || []
    }).catch(() => {}).finally(() => {
      loading.value = false
    })
  }

  function loadContacts() {
    loading.value = true
    contactList({keyword: keyword.value.trim()}).then(list => {
      contacts.value = list || []
    }).catch(() => {}).finally(() => {
      loading.value = false
    })
  }

  function openTemplate(row) {
    templateForm.templateId = row?.templateId || null
    templateForm.name = row?.name || ''
    templateForm.subject = row?.subject || ''
    templateForm.content = row?.content || ''
    templateShow.value = true
  }

  function saveTemplate() {
    saving.value = true
    const request = templateForm.templateId ? templateSet : templateAdd
    request({...templateForm}).then(() => {
      templateShow.value = false
      loadTemplates()
    }).catch(() => {}).finally(() => {
      saving.value = false
    })
  }

  function removeTemplate(row) {
    ElMessageBox.confirm(t('delConfirm', {msg: row.name}), {
      confirmButtonText: t('confirm'), cancelButtonText: t('cancel'), type: 'warning'
    }).then(() => templateDelete(row.templateId)).then(loadTemplates).catch(() => {})
  }

  function openSignature(row) {
    signatureForm.signatureId = row?.signatureId || null
    signatureForm.name = row?.name || ''
    signatureForm.content = row?.content || ''
    signatureForm.domain = row?.domain || ''
    signatureForm.isDefault = Number(row?.isDefault) === 1
    signatureShow.value = true
  }

  function saveSignature() {
    saving.value = true
    const payload = {...signatureForm, isDefault: signatureForm.isDefault ? 1 : 0}
    const request = signatureForm.signatureId ? signatureSet : signatureAdd
    request(payload).then(() => {
      signatureShow.value = false
      loadSignatures()
    }).catch(() => {}).finally(() => {
      saving.value = false
    })
  }

  function removeSignature(row) {
    ElMessageBox.confirm(t('delConfirm', {msg: row.name}), {
      confirmButtonText: t('confirm'), cancelButtonText: t('cancel'), type: 'warning'
    }).then(() => signatureDelete(row.signatureId)).then(loadSignatures).catch(() => {})
  }

  function openContact(row) {
    contactForm.contactId = row?.contactId || null
    contactForm.email = row?.email || ''
    contactForm.name = row?.name || ''
    contactForm.groupName = row?.groupName || ''
    contactForm.remark = row?.remark || ''
    contactShow.value = true
  }

  function saveContact() {
    saving.value = true
    const request = contactForm.contactId ? contactSet : contactAdd
    request({...contactForm}).then(() => {
      contactShow.value = false
      loadContacts()
    }).catch(() => {}).finally(() => {
      saving.value = false
    })
  }

  function removeContact(row) {
    ElMessageBox.confirm(t('delConfirm', {msg: row.email}), {
      confirmButtonText: t('confirm'), cancelButtonText: t('cancel'), type: 'warning'
    }).then(() => contactDelete(row.contactId)).then(loadContacts).catch(() => {})
  }

  function runImport() {
    if (!importContent.value.trim()) return
    saving.value = true
    contactImport(importContent.value).then(data => {
      importShow.value = false
      importContent.value = ''
      ElMessage({message: t('importDone', {added: data?.added || 0, skipped: data?.skipped || 0}), type: 'success', plain: true})
      loadContacts()
    }).catch(() => {}).finally(() => {
      saving.value = false
    })
  }

  async function exportContacts() {
    const response = await contactExport()
    const url = URL.createObjectURL(new Blob([response.data], {type: 'text/csv'}))
    const link = document.createElement('a')
    link.href = url
    link.download = 'contacts.csv'
    link.click()
    URL.revokeObjectURL(url)
  }

  // ===== 收信规则 =====
  function loadRules() {
    loading.value = true
    ruleList().then(list => {
      rules.value = list || []
    }).catch(() => {}).finally(() => {
      loading.value = false
    })
    labelList().then(list => {
      labels.value = list || []
    }).catch(() => {})
  }

  function describeRule(row) {
    const conditions = row.conditions ? JSON.parse(row.conditions) : {}
    const parts = []
    if (conditions.fromContains) parts.push(t('ruleFrom') + ': ' + conditions.fromContains)
    if (conditions.toContains) parts.push(t('ruleTo') + ': ' + conditions.toContains)
    if (conditions.subjectContains) parts.push(t('subject') + ': ' + conditions.subjectContains)
    if (Number(conditions.hasAttachment) === 1) parts.push(t('filterHasAttachment'))
    return parts.join(' · ') || '-'
  }

  function openRule(row) {
    const conditions = row?.conditions ? JSON.parse(row.conditions) : {}
    const actions = row?.actions ? JSON.parse(row.actions) : {}

    ruleForm.ruleId = row?.ruleId || null
    ruleForm.name = row?.name || ''
    ruleForm.conditions = {
      fromContains: conditions.fromContains || '',
      toContains: conditions.toContains || '',
      subjectContains: conditions.subjectContains || '',
      hasAttachment: Number(conditions.hasAttachment) === 1
    }
    ruleForm.actions = {
      labelId: actions.labelId || null,
      markRead: Number(actions.markRead) === 1,
      star: Number(actions.star) === 1
    }
    ruleShow.value = true
  }

  function saveRule() {
    saving.value = true
    const payload = {
      ruleId: ruleForm.ruleId,
      name: ruleForm.name,
      conditions: {
        fromContains: ruleForm.conditions.fromContains,
        toContains: ruleForm.conditions.toContains,
        subjectContains: ruleForm.conditions.subjectContains,
        hasAttachment: ruleForm.conditions.hasAttachment ? 1 : 0
      },
      actions: {
        labelId: ruleForm.actions.labelId || 0,
        markRead: ruleForm.actions.markRead ? 1 : 0,
        star: ruleForm.actions.star ? 1 : 0
      }
    }

    const request = ruleForm.ruleId ? ruleSet : ruleAdd
    request(payload).then(() => {
      ruleShow.value = false
      loadRules()
    }).catch(() => {}).finally(() => {
      saving.value = false
    })
  }

  function toggleRule(row) {
    ruleSet({ruleId: row.ruleId, enabled: Number(row.enabled) === 1 ? 0 : 1}).then(loadRules).catch(() => {})
  }

  function removeRule(row) {
    ElMessageBox.confirm(t('delConfirm', {msg: row.name}), {
      confirmButtonText: t('confirm'), cancelButtonText: t('cancel'), type: 'warning'
    }).then(() => ruleDelete(row.ruleId)).then(loadRules).catch(() => {})
  }

  // ===== API 密钥 =====
  function loadApiKeys() {
    loading.value = true
    apiKeyList().then(list => {
      apiKeys.value = list || []
    }).catch(() => {}).finally(() => {
      loading.value = false
    })
  }

  function openApiKey() {
    apiKeyForm.name = ''
    apiKeyForm.domain = ''
    apiKeyForm.dailyLimit = 0
    apiKeyShow.value = true
  }

  function createApiKey() {
    saving.value = true
    apiKeyCreate({...apiKeyForm}).then(data => {
      apiKeyShow.value = false
      apiKeyResult.value = data?.key || ''
      apiKeyResultShow.value = true
      loadApiKeys()
    }).catch(() => {}).finally(() => {
      saving.value = false
    })
  }

  function copyApiKey() {
    navigator.clipboard.writeText(apiKeyResult.value).then(() => {
      ElMessage({message: t('copySuccess'), type: 'success', plain: true})
    }).catch(() => {})
  }

  function toggleApiKey(row) {
    apiKeySet({keyId: row.keyId, enabled: Number(row.enabled) === 1 ? 0 : 1}).then(loadApiKeys).catch(() => {})
  }

  function removeApiKey(row) {
    ElMessageBox.confirm(t('delConfirm', {msg: row.name}), {
      confirmButtonText: t('confirm'), cancelButtonText: t('cancel'), type: 'warning'
    }).then(() => apiKeyDelete(row.keyId)).then(loadApiKeys).catch(() => {})
  }

  // ===== 发送队列 =====
  function loadTasks() {
    loading.value = true
    taskList({size: 50}).then(list => {
      tasks.value = list || []
    }).catch(() => {}).finally(() => {
      loading.value = false
    })
  }

  function queueStatus(status) {
    return [t('queueStatusPending'), t('queueStatusRunning'), t('queueStatusDone'), t('queueStatusFailed')][Number(status)] || '-'
  }

  function retryTask(row) {
    taskRetry(row.taskId).then(loadTasks).catch(() => {})
  }

  function deleteTaskRow(row) {
    ElMessageBox.confirm(t('delConfirm', {msg: row.subject || ''}), {
      confirmButtonText: t('confirm'), cancelButtonText: t('cancel'), type: 'warning'
    }).then(() => taskDelete(row.taskId)).then(loadTasks).catch(() => {})
  }

  watch(tab, value => {
    if (value === 'template') loadTemplates()
    if (value === 'signature') loadSignatures()
    if (value === 'contact') loadContacts()
    if (value === 'rule') loadRules()
    if (value === 'queue') loadTasks()
    if (value === 'apikey') loadApiKeys()
  })

  onMounted(loadTemplates)
</script>

<style scoped lang="scss">
  .tools-scroll {
    height: 100%;
  }

  .tools-page {
    padding: 16px;
    box-sizing: border-box;
  }

  .tools-title {
    font-size: 16px;
    font-weight: 600;
    margin-bottom: 12px;
  }

  .tools-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 10px;
  }

  .tools-search {
    width: 220px;
  }

  .tools-field {
    margin-bottom: 10px;
  }

  .tools-hint {
    margin-bottom: 8px;
    font-size: 12px;
    color: var(--el-text-color-secondary);
  }

.rule-section {
  margin: 6px 0;
  font-size: 13px;
  font-weight: 600;
}

.rule-actions-row {
  display: flex;
  gap: 16px;
}

.rule-select {
  width: 100%;
}

.rule-desc {
  font-size: 12px;
  color: var(--el-text-color-regular);
}

.tools-empty {
    padding: 16px 0;
    text-align: center;
    font-size: 13px;
    color: var(--el-text-color-secondary);
  }
</style>
