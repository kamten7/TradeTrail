import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'
import { frontendConfig, frontendDirectory } from '../shared/devServer'

export default defineConfig(({ mode, command }) => ({
  ...frontendConfig('merchant', command, loadEnv(mode, frontendDirectory, 'TRADETRAIL_')),
  plugins: [vue()],
}))
