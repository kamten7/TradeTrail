import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'

const url = new URL('/products', process.argv[2] || 'http://127.0.0.1:8080')
const concurrentUsers = 50
const rounds = 5
const durations = []

async function query() {
  const start = performance.now()
  const response = await fetch(url, { signal: AbortSignal.timeout(10_000) })
  assert.equal(response.status, 200)
  const products = await response.json()
  assert.ok(Array.isArray(products) && products.length > 0, '先上架至少一件测试商品')
  durations.push(performance.now() - start)
}

for (let round = 0; round < rounds; round++) {
  const results = await Promise.allSettled(Array.from({ length: concurrentUsers }, () => query()))
  if (results.some((item) => item.status === 'rejected')) {
    const failed = results.filter((item) => item.status === 'rejected')
    throw new Error(`第 ${round + 1} 轮有 ${failed.length} 个失败请求`, { cause: failed[0].reason })
  }
}

durations.sort((a, b) => a - b)
const maxMs = Math.round(durations.at(-1))
const p95Ms = Math.round(durations[Math.ceil(durations.length * 0.95) - 1])
console.log(JSON.stringify({ concurrentUsers, rounds, requests: durations.length, errors: 0, p95Ms, maxMs }))
assert.ok(durations.at(-1) <= 2_000, '核心查询响应超过 2 秒')
