const login = document.querySelector('#login')
const tracking = document.querySelector('#tracking')
const logout = document.querySelector('#logout')
const result = document.querySelector('#result')
let session
let pending

async function request(path, options) {
  const response = await fetch(path, options)
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body.message || '操作失败，请稍后重试')
  return body
}

async function refresh() {
  session = await request('/session')
  const operator = session.roles.includes('ROLE_LOGISTICS_OPERATOR')
  tracking.hidden = !operator
  login.hidden = Boolean(session.user)
  logout.hidden = !session.user
  result.textContent = session.user && !operator ? '当前会话为其他角色。请退出后使用物流账号登录。' : ''
}

login.addEventListener('submit', async (event) => {
  event.preventDefault()
  const button = login.querySelector('button')
  button.disabled = true
  try {
    await request('/login', {
      method: 'POST',
      headers: { 'X-XSRF-TOKEN': session.csrfToken },
      body: new URLSearchParams(new FormData(login)),
    })
    login.reset()
    await refresh()
  } catch (error) {
    result.textContent = error.message
  } finally {
    button.disabled = false
  }
})

tracking.addEventListener('submit', async (event) => {
  event.preventDefault()
  const body = JSON.stringify(Object.fromEntries(new FormData(tracking)))
  if (!pending || pending.body !== body) pending = { body, key: crypto.randomUUID() }
  const button = tracking.querySelector('button')
  button.disabled = true
  try {
    const node = await request('/logistics/tracking', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-XSRF-TOKEN': session.csrfToken,
        'Idempotency-Key': pending.key,
      },
      body,
    })
    pending = null
    result.textContent = '已保存运单 ' + node.trackingNo + ' 的物流节点'
  } catch (error) {
    result.textContent = error.message
  } finally {
    button.disabled = false
  }
})

logout.addEventListener('click', async () => {
  try {
    await request('/session/logout', { method: 'POST', headers: { 'X-XSRF-TOKEN': session.csrfToken } })
    pending = null
    await refresh()
  } catch (error) {
    result.textContent = error.message
  }
})

refresh().catch((error) => { result.textContent = error.message })
