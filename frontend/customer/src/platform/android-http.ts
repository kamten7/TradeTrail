import { Capacitor, CapacitorHttp } from '@capacitor/core'
import { configureHttp } from '../../../shared/http'
import { androidRequestKeys } from './request-key-store'

export const isAndroid = Capacitor.getPlatform() === 'android'
const apiBase =
  import.meta.env.VITE_ANDROID_API_BASE ||
  (import.meta.env.MODE === 'android-debug' ? 'http://10.0.2.2:8080' : '')

export async function productImageSource(id: number) {
  const path = '/products/' + id + '/image'
  if (!isAndroid) return '/api' + path
  if (!apiBase) return ''
  // App 通过原生网络读取图片，页面无需加载跨源明文资源。
  const result = await CapacitorHttp.get({
    url: apiBase.replace(/\/$/, '') + path,
    responseType: 'blob',
    connectTimeout: 5000,
    readTimeout: 5000,
    disableRedirects: true,
  })
  return result.status === 200 ? 'data:image/jpeg;base64,' + result.data : ''
}

// 由原生网络栈管理商城 Cookie；浏览器继续使用原有同源代理。
export function configureAndroidHttp() {
  if (!isAndroid) return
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
