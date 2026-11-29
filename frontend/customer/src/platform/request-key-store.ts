import { registerPlugin } from '@capacitor/core'

interface RequestKeyPlugin {
  read(options: { key: string }): Promise<{ value: string | null }>
  write(options: { key: string; value: string }): Promise<void>
  remove(options: { key: string }): Promise<void>
}

const plugin = registerPlugin<RequestKeyPlugin>('RequestKeyStore')

export const androidRequestKeys = {
  async getItem(key: string) {
    return (await plugin.read({ key })).value
  },
  setItem(key: string, value: string) {
    return plugin.write({ key, value })
  },
  removeItem(key: string) {
    return plugin.remove({ key })
  },
}
