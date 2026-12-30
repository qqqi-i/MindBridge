// 复用第六步的内存凭据。只向当前站点的 /api 发送认证头。
async function request(auth, path, options = {}) {
  const response = await fetch('/api/' + path, {
    ...options,
    headers: { ...auth.getHeaders(), ...options.headers },
    cache: 'no-store',
  })
  if (!response.ok) {
    const error = new Error(response.status === 401 ? '登录已失效，请重新登录。'
      : response.status === 403 ? '当前账号没有访问权限。' : '请求未完成，请稍后重试。')
    error.status = response.status
    throw error
  }
  return response
}

export async function load(auth, path) {
  return (await request(auth, path)).json()
}

export async function updateChatTitle(auth, id, title) {
  const response = await request(auth, 'chat/sessions/' + encodeURIComponent(id), {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title })
  })
  const data = await response.json()
  if (data.sessionId !== id || !data.title || typeof data.title !== 'string') {
    throw new Error('会话名称未确认')
  }
  return data.title
}

// POST 流带有认证头，使用 fetch 并按 SSE 空行解帧。网络数据块的边界与事件边界无关。
export async function readStream(body, onPacket) {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  try {
    while (true) {
      const { value, done } = await reader.read()
      buffer += decoder.decode(value, { stream: !done })
      const frames = buffer.split(/\r?\n\r?\n/)
      buffer = frames.pop()
      for (const frame of frames) {
        const lines = frame.split(/\r?\n/)
        const data = lines.filter(line => line.startsWith('data:'))
          .map(line => line.slice(5).trimStart()).join('\n')
        if (!data) continue
        const packet = JSON.parse(data)
        const kind = lines.find(line => line.startsWith('event:'))?.slice(6).trim() || packet.type
        if (kind === 'error') throw new Error('回复生成失败')
        onPacket(kind, packet)
        if (kind === 'done') return
      }
      if (done) throw new Error('未收到完整回复')
    }
  } finally {
    reader.releaseLock()
  }
}

export async function sendChat(auth, message, sessionId, onPacket) {
  const response = await request(auth, 'chat/stream', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
    body: JSON.stringify({ message, sessionId: sessionId || null })
  })
  if (!response.body || !response.headers.get('content-type')?.includes('text/event-stream')) {
    throw new Error('服务没有返回对话流')
  }
  await readStream(response.body, onPacket)
}

export async function postHandoff(auth, path, data) {
  const response = await request(auth, path, {
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(data)
  })
  return response.json()
}
