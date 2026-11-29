import { App } from '@capacitor/app'
import { closeDialog, showConfirmDialog } from 'vant'
import type { Router } from 'vue-router'
import { isAndroid } from './android-http'

export const ANDROID_BACK = 'tradetrail:android-back'

export function watchAndroidBack(router: Router) {
  if (!isAndroid) return Promise.resolve(() => {})
  return App.addListener('backButton', ({ canGoBack }) => {
    // 弹层接管返回键后，不继续退出当前页面。
    if (!window.dispatchEvent(new Event(ANDROID_BACK, { cancelable: true }))) return
    if (canGoBack) router.back()
    else if (router.currentRoute.value.path !== '/products') void router.replace('/products')
    else void App.minimizeApp()
  }).then((listener) => () => listener.remove())
}

export async function confirmAction(options: Parameters<typeof showConfirmDialog>[0]) {
  const closeOnBack = (event: Event) => {
    event.preventDefault()
    closeDialog()
  }
  window.addEventListener(ANDROID_BACK, closeOnBack, true)
  try {
    await showConfirmDialog(options)
  } finally {
    window.removeEventListener(ANDROID_BACK, closeOnBack, true)
  }
}
