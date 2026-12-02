import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const servers = []

async function stop() {
  await Promise.allSettled(servers.map((server) => server.close()))
}

try {
  for (const app of ['customer', 'merchant', 'logistics']) {
    const root = fileURLToPath(new URL('./' + app, import.meta.url))
    const server = await createServer({ root })
    servers.push(server)
    await server.listen()
    console.log('\n' + app)
    server.printUrls()
  }
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  await stop()
  process.exitCode = 1
}
