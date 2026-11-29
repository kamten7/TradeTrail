import { App } from '@capacitor/app'
import { ref } from 'vue'
import { isAndroid } from './android-http'

export const isForeground = ref(!document.hidden)

export function watchForeground() {
  if (isAndroid) {
    return App.addListener('appStateChange', ({ isActive }) => {
      isForeground.value = isActive
    }).then((listener) => () => listener.remove())
  }
  const update = () => {
    isForeground.value = !document.hidden
  }
  document.addEventListener('visibilitychange', update)
  return Promise.resolve(() => document.removeEventListener('visibilitychange', update))
}
