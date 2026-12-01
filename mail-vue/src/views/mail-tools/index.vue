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
    signatureAdd, signatureDelete, signatureList, signatureSet,
    templateAdd, templateDelete, templateList, templateSet
  } from '@/request/mail-tools.js'

  defineOptions({name: 'mail-tools'})

  const tab = ref('template')
  const loading = ref(false)
  const saving = ref(false)

  const templates = ref([])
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

  watch(tab, value => {
    if (value === 'template') loadTemplates()
    if (value === 'signature') loadSignatures()
    if (value === 'contact') loadContacts()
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

  .tools-empty {
    padding: 16px 0;
    text-align: center;
    font-size: 13px;
    color: var(--el-text-color-secondary);
  }
</style>
