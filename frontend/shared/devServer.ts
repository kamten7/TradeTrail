import type { ClientRequest, IncomingMessage } from 'node:http'
import { fileURLToPath } from 'node:url'

export const frontendDirectory = fileURLToPath(new URL('../', import.meta.url))
const ports = { customer: 5173, merchant: 5174, logistics: 5175 }
type Role = keyof typeof ports
const cookies = ['JSESSIONID', 'XSRF-TOKEN']

export function frontendConfig(role: Role, command: string, env: Record<string, string>) {
  const prefix = '/api/' + role
  const cookiePrefix = 'TT_' + role.toUpperCase() + '_'
  const standalone = command === 'serve'
  return {
    base: standalone ? '/' : '/' + role + '/',
    define: { __TRADETRAIL_API_PREFIX__: JSON.stringify(standalone ? prefix : '') },
    server: {
      host: env.TRADETRAIL_WEB_HOST || 'localhost',
      allowedHosts: env.TRADETRAIL_WEB_ALLOWED_HOSTS?.split(',')
        .map((host) => host.trim())
        .filter(Boolean),
      port: ports[role],
      strictPort: true,
      proxy: {
        ['^' + prefix + '(?=/|$)']: {
          target: env.TRADETRAIL_API_TARGET || 'http://localhost:8080',
          changeOrigin: true,
          cookiePathRewrite: prefix,
          rewrite: (path: string) => path.slice(prefix.length) || '/',
          configure(proxy: {
            on(
              event: 'proxyReq',
              listener: (outgoing: ClientRequest, incoming: IncomingMessage) => void,
            ): void
            on(event: 'proxyRes', listener: (response: IncomingMessage) => void): void
          }) {
            // 浏览器的 Cookie 不区分端口。代理只转发本端的会话和 CSRF Cookie。
            proxy.on('proxyReq', (outgoing, incoming) => {
              const scoped = (incoming.headers.cookie || '')
                .split(';')
                .map((cookie) => cookie.trim())
                .filter((cookie) =>
                  cookies.some((name) => cookie.startsWith(cookiePrefix + name + '=')),
                )
                .map((cookie) => cookie.slice(cookiePrefix.length))
              if (scoped.length) outgoing.setHeader('Cookie', scoped.join('; '))
              else outgoing.removeHeader('Cookie')
            })
            proxy.on('proxyRes', (response) => {
              const scoped = response.headers['set-cookie']?.flatMap((cookie) =>
                cookies.some((name) => cookie.startsWith(name + '='))
                  ? [cookiePrefix + cookie]
                  : [],
              )
              if (scoped?.length) response.headers['set-cookie'] = scoped
              else delete response.headers['set-cookie']
            })
          },
        },
      },
    },
  }
}
