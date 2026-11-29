import { Capacitor, CapacitorHttp } from '@capacitor/core'
import { configureHttp } from '../../../shared/http'
import { androidRequestKeys } from './request-key-store'

export const isAndroid = Capacitor.getPlatform() === 'android'

// 由原生网络栈管理商城 Cookie；浏览器继续使用原有同源代理。
export function configureAndroidHttp() {
  if (!isAndroid) return
  const configuredBase = import.meta.env.VITE_ANDROID_API_BASE
  const apiBase =
    configuredBase || (import.meta.env.MODE === 'android-debug' ? 'http://10.0.2.2:8080' : '')
  configureHttp({
    requestKeys: androidRequestKeys,
    transport: async (input, options) => {
      if (!apiBase || typeof input !== 'string' || !input.startsWith('/api/')) {
        throw new Error('Android 商城接口地址未配置')
      }
      const headers = Object.fromEntries(new Headers(options?.headers))
      let result
      try {
        result = await CapacitorHttp.request({
          url: apiBase.replace(/\/$/, '') + input.slice('/api'.length),
          method: options?.method || 'GET',
          headers,
          data: options?.body?.toString(),
          connectTimeout: 15_000,
          readTimeout: 15_000,
          disableRedirects: true,
        })
      } catch (error) {
        if (error instanceof Error && /timed?\s*out|timeout/i.test(error.message)) {
          throw new DOMException('商城请求超时', 'TimeoutError')
        }
        throw error
      }
      const data = typeof result.data === 'string' ? result.data : JSON.stringify(result.data)
      const responseBody = [204, 205, 304].includes(result.status) ? null : data
      return new Response(responseBody, { status: result.status })
    },
  })
}
