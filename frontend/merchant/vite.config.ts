// 开发代理统一去掉 API 前缀并转发至商城。
import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig(({ mode, command }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const target = env.TRADETRAIL_API_TARGET || 'http://127.0.0.1:8080'
  const proxy = {
    '/api': { target, changeOrigin: true, rewrite: (path: string) => path.replace(/^\/api/, '') },
  }
  return {
    base: command === 'build' ? '/merchant/' : '/',
    plugins: [vue()],
    server: { host: '127.0.0.1', port: 5174, strictPort: true, proxy },
    preview: { host: '127.0.0.1', port: 5174, strictPort: true, proxy },
  }
})
