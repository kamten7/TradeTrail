<script setup lang="ts">
// 用户端布局根据会话状态展示入口，业务授权仍由后端完成。
import { onMounted, onUnmounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { showFailToast } from 'vant'
import { useSessionStore } from './stores/session'
const route = useRoute()
const router = useRouter()
const auth = useSessionStore()
function expired() {
  auth.user = ''
  auth.checked = false
  void router.push({ path: '/login', query: { redirect: route.fullPath } })
}
async function signOut() {
  try {
    await auth.signOut()
    await router.replace('/products')
  } catch (error) {
    showFailToast((error as Error).message)
  }
}
onMounted(() => window.addEventListener('tradetrail:unauthenticated', expired))
onUnmounted(() => window.removeEventListener('tradetrail:unauthenticated', expired))
</script>
<template>
  <div class="shop-shell">
    <header class="shop-header">
      <RouterLink to="/products" class="shop-brand">
        <span class="brand-mark">T</span>
        <strong>
          商迹
          <span>TradeTrail</span>
        </strong>
      </RouterLink>
      <van-button v-if="auth.user" plain size="small" @click="signOut">退出登录</van-button>
      <RouterLink v-else to="/login">登录</RouterLink>
    </header>
    <main class="shop-content"><RouterView /></main>
    <van-tabbar
      v-if="route.path !== '/login'"
      route
      active-color="var(--tt-primary-active)"
      safe-area-inset-bottom
    >
      <van-tabbar-item replace to="/products" icon="shop-o">首页</van-tabbar-item>
      <van-tabbar-item replace to="/cart" icon="shopping-cart-o">购物车</van-tabbar-item>
      <van-tabbar-item replace to="/orders" icon="orders-o">订单</van-tabbar-item>
    </van-tabbar>
  </div>
</template>
