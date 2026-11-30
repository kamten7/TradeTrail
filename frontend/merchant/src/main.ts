// 店家端装配路由和状态容器，权限仍由服务端校验。
import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { createRouter, createWebHashHistory } from 'vue-router'
import App from './App.vue'
import ui from './ui'
import './tokens.css'
import './style.css'
const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', redirect: '/products' },
    { path: '/products', component: () => import('./pages/ProductsPage.vue') },
    { path: '/orders', component: () => import('./pages/OrdersPage.vue') },
    { path: '/after-sales', component: () => import('./pages/AfterSalesPage.vue') },
  ],
})
createApp(App).use(createPinia()).use(router).use(ui).mount('#app')
