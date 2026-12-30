import { computed, reactive, ref } from 'vue'
import { load, sendChat, updateChatTitle } from '../api/xinyu.js'

// 仅在学生页面内使用，不把对话或草稿写入浏览器存储。
export function useStudentChat(auth, { onExpired, onChange, onAppend } = {}) {
  const current = ref(null)
  const rows = ref([])
  const drafts = reactive(new Map())
  const transient = reactive(new Map())
  const query = ref('')
  const listError = ref(false)
  const listing = ref(false)
  const loading = ref(false)
  const openError = ref('')
  const mock = ref(false)
  const cloud = ref(false)
  const active = computed(() => current.value?.id ?? '')
  const draft = computed({
    get: () => drafts.get(active.value) ?? '',
    set: value => value ? drafts.set(active.value, value) : drafts.delete(active.value)
  })
  let live = true
  let listSeq = 0
  let viewSeq = 0
  let localSeq = 0
  let revision = 0
  const recentNames = new Map()

  // 只用本地已确认的名称覆盖比本次改名更早发出的 GET 请求。
  function readTitle(id, title, atRequest) {
    const newer = recentNames.get(id)
    return newer && newer.revision > atRequest ? newer.title : (title || '新对话')
  }

  // 正在生成和未收到完成标记的消息优先显示，防止列表刷新时消失。
  const matching = computed(() => {
    const pending = [...transient.values()].reverse()
    const saved = rows.value.filter(r => !transient.has(r.id))
    const q = query.value.trim().toLowerCase()
    return [...pending, ...saved].filter(r => r.title.toLowerCase().includes(q))
  })

  function dispose() {
    live = false
    listSeq++
    viewSeq++
    transient.clear()
    recentNames.clear()
    drafts.clear()
    rows.value = []
    current.value = null
    query.value = ''
  }

  function expired(e) {
    if (e?.status !== 401) return false
    if (live) { dispose(); onExpired?.() }
    return true
  }

  async function loadStatus() {
    try {
      const status = await load(auth, 'agent/status')
      if (live) {
        mock.value = status.provider === 'mock'
        cloud.value = status.provider === 'openai'
      }
    } catch (e) {
      // 可选状态标识不可用时，不妨碍对话。
      expired(e)
    }
  }

  async function reload() {
    if (!live) return
    const seq = ++listSeq
    const atRequest = revision
    listing.value = true
    listError.value = false
    try {
      const data = await load(auth, 'chat/sessions')
      if (seq !== listSeq) return
      rows.value = data.map(r => ({ id:r.sessionId, title:readTitle(r.sessionId, r.title, atRequest) }))
    } catch (e) {
      if (!expired(e) && seq === listSeq) listError.value = true
    } finally {
      if (seq === listSeq) listing.value = false
    }
  }

  async function rename(id, title) {
    if (!live || !id || transient.get(id)?.saved === false) return false
    try {
      const confirmed = await updateChatTitle(auth, id, title)
      if (!live) return false
      recentNames.set(id, { title:confirmed, revision:++revision })
      const targets = [rows.value.find(row => row.id === id), transient.get(id), current.value]
      for (const row of targets) {
        if (row?.id === id) row.title = confirmed
      }
      if (!confirmed.toLowerCase().includes(query.value.trim().toLowerCase())) query.value = ''
      return true
    } catch (error) {
      if (expired(error)) return false
      throw error
    }
  }

  // 比较请求序号。用户快速切换会话时，较早返回的旧请求不能覆盖当前选择。
  async function open(id, verify = false) {
    if (!live) return
    const seq = ++viewSeq
    const atRequest = revision
    openError.value = ''
    loading.value = false
    const local = transient.get(id)
    if (!id || (local && (!verify || local.waiting || !local.saved))) {
      current.value = local ?? null
      onChange?.()
      return
    }
    loading.value = true
    try {
      const data = await load(auth, 'chat/sessions/' + encodeURIComponent(id))
      if (seq !== viewSeq) return
      if (data.sessionId !== id || !Array.isArray(data.messages)) throw new Error('会话不匹配')
      const messages = data.messages
        .filter(m => m.role === 'USER' || m.role === 'ASSISTANT')
        .map(m => ({ mine:m.role === 'USER', text:m.content }))
      current.value = { id, title:readTitle(id, data.title, atRequest), saved:true, messages }
      if (verify) {
        transient.delete(id)
        if (messages.at(-1)?.mine) openError.value = '历史中只有这次提问，尚未看到完整回复。'
        void reload()
      }
      onChange?.()
    } catch (e) {
      if (!expired(e) && seq === viewSeq) {
        openError.value = e?.status === 404 ? '这段对话已不可用，请刷新历史列表。'
          : '无法打开所选对话，仍显示原页面。请稍后再试。'
      }
    } finally {
      if (seq === viewSeq) loading.value = false
    }
  }

  async function send() {
    const text = draft.value.trim()
    if (!live || loading.value || !text || current.value?.waiting || current.value?.failure) return
    openError.value = ''
    draft.value = ''
    if (!current.value) {
      current.value = {
        id:'draft-' + ++localSeq, saved:false,
        title:Array.from(text).slice(0,36).join(''), messages:[]
      }
      onChange?.()
    }
    // 始终更新发起请求的会话，切换标签或对话不会让回复写进其他页面。
    const thread = current.value
    const serverId = thread.saved ? thread.id : null
    thread.waiting = true
    thread.messages.push({ mine:true, text }, { mine:false, text:'', running:true })
    transient.set(thread.id, thread)
    const answer = thread.messages.at(-1)
    onAppend?.(true)
    let seenMeta = false
    let complete = false
    try {
      await sendChat(auth, text, serverId, (kind, packet) => {
        if (!live) return
        if (kind === 'meta') {
          const id = packet.sessionId
          if (seenMeta || typeof id !== 'string' || !id || (serverId && serverId !== id)) {
            throw new Error('会话编号无效')
          }
          seenMeta = true
          if (!serverId) {
            const temp = thread.id
            if (drafts.has(temp)) {
              drafts.set(id, drafts.get(temp))
              drafts.delete(temp)
            }
            transient.delete(temp)
            thread.id = id
            thread.saved = true
            transient.set(id, thread)
          }
        } else if (kind === 'token' || kind === 'done') {
          if (!seenMeta || (packet.sessionId && packet.sessionId !== thread.id)) {
            throw new Error('会话顺序异常')
          }
          if (kind === 'token' && typeof packet.content === 'string') {
            answer.text += packet.content
            if (current.value === thread) onAppend?.(false)
          }
          if (kind === 'done') complete = true
        }
      })
      if (!live) return
      if (!complete || !answer.text.trim()) throw new Error('未收到完整回复')
      rows.value = [{ id:thread.id, title:thread.title }, ...rows.value.filter(r => r.id !== thread.id)]
      transient.delete(thread.id)
    } catch (e) {
      if (expired(e) || !live) return
      if (e?.status === 409 && serverId && !seenMeta) {
        thread.messages.splice(-2)
        transient.delete(thread.id)
        drafts.set(serverId,[text,drafts.get(serverId)].filter(Boolean).join('\n'))
        if(current.value===thread) openError.value='本次未发送，AI 草稿已保留。请等待人工留言区更新。'
        return
      }
      if (!answer.text.trim()) thread.messages.pop()
      else answer.partial = true
      thread.failure = e?.status === 403 ? '当前账号无法发起学生对话。'
        : '未确认回复完成。请先核对历史记录，避免重复发送。'
      thread.unsent = text
    } finally {
      answer.running = false
      thread.waiting = false
      if (live) {
        if (current.value === thread) onAppend?.(false)
        void reload()
      }
    }
  }

  function recover() {
    const thread = current.value
    if (!thread?.failure || thread.saved) return
    // 没有拿到会话编号时无法确认落库情况。保留其他草稿，只恢复到编辑器。
    const parts = [drafts.get(''), thread.unsent, draft.value].filter(Boolean)
    drafts.delete(thread.id)
    transient.delete(thread.id)
    current.value = null
    draft.value = parts.join('\n')
    onChange?.()
  }

  return { current, active, matching, draft, query, listing, listError, loading, openError, mock, cloud,
    loadStatus, reload, open, send, recover, rename, dispose }
}
