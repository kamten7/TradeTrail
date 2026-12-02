<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { ElMessage, type FormInstance } from 'element-plus'
import { useSessionStore } from './stores/session'

const auth = useSessionStore()
const form = ref({ username: 'merchant', password: '' })
const formRef = ref<FormInstance>()
const submitting = ref(false)
const loginError = ref('')
let syncingSession = false
const rules = {
  username: [{ required: true, message: '请输入店家账号', trigger: 'blur' }],
  password: [{ required: true, message: '请输入密码', trigger: 'blur' }],
}
const navigation = [
  { path: '/products', name: '商品与库存' },
  { path: '/orders', name: '订单履约' },
  { path: '/after-sales', name: '售后管理' },
]

async function submit() {
  if (submitting.value || !(await formRef.value?.validate().catch(() => false))) return
  submitting.value = true
  loginError.value = ''
  try {
    await auth.signIn(form.value.username, form.value.password)
    form.value.password = ''
  } catch (error) {
    loginError.value = (error as Error).message
  } finally {
    submitting.value = false
  }
}

async function signOut() {
  try {
    await auth.signOut()
  } catch (error) {
    ElMessage.error((error as Error).message)
  }
}

function expired() {
  auth.user = ''
  loginError.value = '登录已过期，请重新登录。'
}

async function syncSession() {
  if (!auth.user || syncingSession) return
  syncingSession = true
  try {
    await auth.refresh(false)
  } finally {
    syncingSession = false
  }
}

onMounted(() => {
  void auth.refresh()
  window.addEventListener('tradetrail:unauthenticated', expired)
  window.addEventListener('tradetrail:access-denied', syncSession)
  window.addEventListener('focus', syncSession)
})
onUnmounted(() => {
  window.removeEventListener('tradetrail:unauthenticated', expired)
  window.removeEventListener('tradetrail:access-denied', syncSession)
  window.removeEventListener('focus', syncSession)
})
</script>
<template>
  <div v-if="auth.checking" class="boot-screen">
    <el-skeleton :rows="2" animated />
  </div>
  <main v-else-if="!auth.user" class="login-screen">
    <section class="login-card">
      <h2>欢迎回到商迹</h2>
      <p class="muted">登录商家管理台</p>
      <el-alert
        v-if="loginError || auth.error"
        :title="loginError || auth.error"
        type="error"
        :closable="false"
        show-icon
        class="login-alert"
      />
      <el-form
        ref="formRef"
        :model="form"
        :rules="rules"
        label-position="top"
        @submit.prevent="submit"
      >
        <el-form-item label="店家账号" prop="username">
          <el-input v-model="form.username" autocomplete="username" />
        </el-form-item>
        <el-form-item label="登录密码" prop="password">
          <el-input v-model="form.password" type="password" autocomplete="current-password" />
        </el-form-item>
        <el-button type="primary" native-type="submit" :loading="submitting" class="login-submit">
          登录工作台
        </el-button>
      </el-form>
      <el-button v-if="auth.error" text @click="auth.refresh()">重新检查连接</el-button>
    </section>
  </main>
  <div v-else class="admin-shell">
    <header class="admin-sidebar">
      <strong>商迹 · 商家管理台</strong>
      <nav aria-label="商家功能">
        <RouterLink
          v-for="item in navigation"
          :key="item.path"
          :to="item.path"
          class="sidebar-link"
        >
          {{ item.name }}
        </RouterLink>
      </nav>
      <el-button size="small" @click="signOut">退出登录</el-button>
    </header>
    <main class="admin-content"><RouterView :key="auth.revision" /></main>
  </div>
</template>
