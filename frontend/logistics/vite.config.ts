import { defineConfig, loadEnv } from 'vite'
import { frontendConfig, frontendDirectory } from '../shared/devServer'

export default defineConfig(({ mode, command }) =>
  frontendConfig('logistics', command, loadEnv(mode, frontendDirectory, 'TRADETRAIL_')),
)
