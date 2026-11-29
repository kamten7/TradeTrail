import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.tradetrail.customer',
  appName: '商迹',
  webDir: 'dist-android',
  // 登录和结算通过原生桥发送，避免调试日志记录请求内容。
  loggingBehavior: 'none',
}

export default config
