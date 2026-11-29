<script setup lang="ts">
// 用户端布局根据会话状态展示入口，业务授权仍由后端完成。
import { onMounted, onUnmounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useSessionStore } from './stores/session'
import { isForeground, watchForeground } from './platform/lifecycle'
import { watchAndroidBack } from './platform/navigation'
const route = useRoute()
const router = useRouter()
const auth = useSessionStore()
function expired() {
  auth.user = ''
  auth.checked = false
  void router.push({ path: '/login', query: { redirect: route.fullPath } })
}
let cleanup: Promise<(() => void)[]> | undefined
onMounted(() => {
  window.addEventListener('tradetrail:unauthenticated', expired)
  cleanup = Promise.all([watchForeground(), watchAndroidBack(router)])
})
onUnmounted(() => {
  window.removeEventListener('tradetrail:unauthenticated', expired)
  void cleanup?.then((handlers) => handlers.forEach((remove) => remove()))
})
watch(isForeground, async (active) => {
  if (!active) return
  await auth.refresh()
  if (!auth.error && !auth.user && route.meta.requiresAuth) expired()
})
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
      <nav class="shop-desktop-nav" aria-label="商城导航">
        <RouterLink to="/products">逛逛</RouterLink>
        <RouterLink to="/cart">购物车</RouterLink>
        <RouterLink to="/orders">订单</RouterLink>
      </nav>
      <RouterLink to="/account" class="shop-account">
        <van-icon name="user-circle-o" size="24" aria-hidden="true" />
        <span>{{ auth.user || '登录' }}</span>
      </RouterLink>
    </header>
    <main class="shop-content">
      <RouterView v-slot="{ Component }">
        <Transition name="shop-page" mode="out-in">
          <component :is="Component" />
        </Transition>
      </RouterView>
    </main>
    <van-tabbar
      v-if="route.path !== '/login'"
      route
      active-color="var(--tt-primary-active)"
      safe-area-inset-bottom
    >
      <van-tabbar-item replace to="/products">逛逛</van-tabbar-item>
      <van-tabbar-item replace to="/cart">购物车</van-tabbar-item>
      <van-tabbar-item replace to="/orders">订单</van-tabbar-item>
      <van-tabbar-item replace to="/account">我的</van-tabbar-item>
    </van-tabbar>
  </div>
</template>
