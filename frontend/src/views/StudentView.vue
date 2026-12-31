<script setup>
import { ref, nextTick, onMounted, onBeforeUnmount, watch } from 'vue'
import { useRouter } from 'vue-router'
import Ico from '../components/StudentIcon.vue'
import HandoffDesk from '../components/HandoffDesk.vue'
import ConversationName from '../components/ConversationName.vue'
import { useAuthStore } from '../stores/auth'
import { useStudentChat } from '../composables/useStudentChat.js'

const topics = [
  { icon:'book', label:'最近学习压力很大' },
  { icon:'moon', label:'最近总是睡不好' },
  { icon:'cloud', label:'今天心情有些低落' },
  { icon:'sun', label:'我想更了解自己' },
  { icon:'cup', label:'只是想找人聊聊天' }
]
const auth = useAuthStore()
const router = useRouter()
const mobile = ref(false)
const quiet = ref(false)
const drawer = ref(false)
const searching = ref(false)
const editor = ref(null)
const feed = ref(null)
const opener = ref(null)
const closer = ref(null)
const sidebar = ref(null)
const filter = ref(null)
const nameDialog = ref(null)
const notice = ref('')
const copied = ref(-1)
let copyNo = 0
let resetCopy
let screenSize
let viewport
let frame = 0

const { active, current, query, draft, matching, listing, listError, openError, loading, mock, cloud,
  open, send, recover, rename, reload, dispose, loadStatus } = useStudentChat(auth, {
    onExpired:logout,
    onChange() {
      clearCopy()
      if (!current.value) quiet.value = false
      bottom(true)
    },
    onAppend:bottom
  })

const humanFor = ref('')
watch(active, id => {
  humanFor.value = ''
  if (auth.demo) auth.selected = id
})
watch(humanFor, () => { nextTick(fit); bottom(true) })

function logout() {
  dispose()
  auth.logout()
  router.replace('/login')
}

function fit() {
  const el = editor.value
  if (!el) return
  el.style.height = 'auto'
  el.style.height = el.scrollHeight + 'px'
}
watch(draft, fit, { flush:'post' })

// 浏览旧消息时不强制滚回底部。切换到新会话时复位滚动位置。
function bottom(force = false) {
  const el = feed.value
  if (!el || (!force && el.scrollHeight - el.scrollTop - el.clientHeight > 100)) return
  nextTick(() => {
    if (feed.value === el) el.scrollTop = current.value ? el.scrollHeight : 0
  })
}
function syncViewport() {
  cancelAnimationFrame(frame)
  frame = requestAnimationFrame(() => {
    const el = feed.value?.closest('.island-app')
    if (!el) return
    const follow = feed.value.scrollHeight - feed.value.scrollTop - feed.value.clientHeight < 100
    if (mobile.value && viewport && viewport.scale === 1) {
      el.style.setProperty('--student-height', Math.round(viewport.height) + 'px')
    } else el.style.removeProperty('--student-height')
    fit()
    if (follow && current.value) bottom(true)
  })
}
function resize() {
  mobile.value = screenSize.matches
  drawer.value = false
  if (mobile.value) quiet.value = false
  syncViewport()
}
onMounted(() => {
  screenSize = window.matchMedia('(max-width: 820px)')
  viewport = window.visualViewport
  resize()
  screenSize.addEventListener('change', resize)
  viewport?.addEventListener('resize', syncViewport)
  window.addEventListener('resize', syncViewport)
  void reload()
  void loadStatus()
  if (auth.demo && auth.selected) void open(auth.selected)
})
onBeforeUnmount(() => {
  dispose()
  clearCopy()
  screenSize?.removeEventListener('change', resize)
  viewport?.removeEventListener('resize', syncViewport)
  window.removeEventListener('resize', syncViewport)
  cancelAnimationFrame(frame)
})

function openPane() {
  drawer.value = true
  nextTick(() => closer.value?.focus())
}
function showHistory() {
  void reload()
  searching.value = false
  query.value = ''
  quiet.value = false
  if (mobile.value) openPane()
}
function closePane() {
  if (!drawer.value) { quiet.value = false; return }
  drawer.value = false
  nextTick(() => opener.value?.focus())
}
function trap(event) {
  if (!drawer.value || !sidebar.value) return
  const focusable = [...sidebar.value.querySelectorAll('button,input')].filter(el => el.offsetWidth)
  const start = focusable[0]
  const end = focusable.at(-1)
  if (event.shiftKey && event.target === start) { event.preventDefault(); end.focus() }
  if (!event.shiftKey && event.target === end) { event.preventDefault(); start.focus() }
}
function toggleSearch() {
  searching.value = !searching.value
  query.value = ''
  if (searching.value) nextTick(() => filter.value?.focus())
}
function go(id) {
  drawer.value = false
  searching.value = false
  query.value = ''
  void open(id)
  if (mobile.value) nextTick(() => opener.value?.focus())
  else if (!id) nextTick(() => editor.value?.focus())
}
function choose(text) {
  draft.value = text
  editor.value?.focus()
}
function enter(event) {
  if (event.isComposing || event.keyCode === 229 || event.shiftKey) return
  event.preventDefault()
  if (!event.repeat) void send()
}
function clearCopy() {
  copyNo++
  copied.value = -1
  notice.value = ''
  clearTimeout(resetCopy)
}
async function copyText(text, index, event) {
  clearCopy()
  const source = event.currentTarget.previousElementSibling
  const seq = copyNo
  try {
    await navigator.clipboard.writeText(text)
    if (seq !== copyNo) return
    copied.value = index
  } catch {
    if (seq !== copyNo) return
    const range = document.createRange()
    range.selectNodeContents(source)
    const selection = window.getSelection()
    selection?.removeAllRanges()
    selection?.addRange(range)
    notice.value = '已选中回复，请使用系统复制功能。'
  }
  resetCopy = setTimeout(clearCopy, 2300)
}
</script>

<template>
  <div class="island-app" :class="{reading:active, quiet, opened:drawer}" @keydown.esc="closePane">
    <button v-if="drawer" aria-label="收起历史对话" class="shade" tabindex="-1" @click="closePane"></button>
    <aside id="history" ref="sidebar" :inert="mobile && !drawer" @keydown.tab="trap">
      <div class="brand">
        <img class="mark" src="/xinyu.svg" alt=""><strong>心屿</strong><span>MindBridge</span>
        <button class="square phone" ref="closer" aria-label="关闭侧栏" @click="closePane"><Ico name="cross"/></button>
      </div>
      <button class="new-btn" @click="go(null)"><Ico name="plus"/> 新建对话</button>
      <div class="history-bar">
        <h2>历史对话</h2>
        <button class="square" aria-label="搜索历史对话" title="搜索历史对话" :aria-expanded="searching" @click="toggleSearch"><Ico :name="searching?'cross':'search'"/></button>
      </div>
      <input v-if="searching" type="search" ref="filter" v-model="query" aria-label="搜索对话标题" placeholder="搜索最近 100 条的标题" @keydown.esc.prevent.stop="toggleSearch">
      <nav aria-label="对话列表">
        <button class="retry" v-if="listError" @click="reload">读取失败，点击重试</button>
        <p v-else-if="listing && !matching.length && !query">正在读取历史对话…</p>
        <div v-for="item in matching" :key="item.id" class="history-entry" :class="{chosen:active===item.id}">
          <button class="pick" :aria-current="active===item.id?'page':null" :title="item.title" @click="go(item.id)">
            <Ico name="chat"/><span class="entry-title">{{ item.title }}</span>
            <i v-if="item.waiting" aria-label="正在回复"></i><span v-if="item.failure" class="warn">待核对</span>
          </button>
          <button v-if="item.saved !== false" class="rename" title="重命名对话"
            :aria-label="'重命名对话，' + item.title" @click="nameDialog.show(item)">
            <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none"
              stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
              <path d="m4 16 12-12a2.83 2.83 0 0 1 4 4L8 20l-5 1 1-5ZM14 6l4 4M13 21h8"/>
            </svg>
          </button>
        </div>
        <p v-if="!listing && !listError && !matching.length">{{query.trim()?'没有找到相关对话':'还没有对话记录'}}</p>
      </nav>
      <div class="shore" aria-hidden="true"></div>
      <div class="identity"><span class="avatar"><Ico name="user"/></span><span class="account">学生 · {{auth.user?.username}}</span><button class="logout" @click="logout">{{auth.demo?'清空并退出':'退出登录'}}</button></div>
    </aside>
    <main :inert="mobile && drawer">
      <div class="demo-toolbar" v-if="auth.demo">
        <strong>本地模拟</strong>
        <button @click="router.push('/admin')">{{current?'切换到管理端':'体验人工接手'}}</button>
        <button @click="logout">清空并退出</button>
      </div>
      <header class="topbar">
        <button ref="opener" class="square phone" aria-label="打开历史对话" aria-controls="history" :aria-expanded="drawer" @click="openPane"><Ico name="menu"/></button>
        <b :title="current?.title">{{current ? current.title : '心屿'}}</b>
        <button v-if="current" class="focus-switch" :aria-pressed="quiet" @click="quiet=!quiet" :aria-label="quiet?'退出专注阅读':'专注阅读'">
          <Ico :name="quiet?'normal':'focus'"/><span>{{quiet?'退出专注':'专注阅读'}}</span>
        </button>
        <button class="phone square" aria-label="新建对话" @click="go(null)"><Ico name="plus"/></button>
      </header>
      <section class="feed" ref="feed">
        <div class="intro track" v-if="!current">
          <div class="hero">
            <div class="hi">
              <h1>今天，想聊<span>些什么<svg viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true"><path d="M1 6Q43 -1 98 2L92 6Q54 5 6 10Z" fill="#f8c36d"/></svg></span>？</h1>
              <p>无论是最近的烦恼，还是微小的快乐，<br>都可以从这里开始。</p>
            </div>
          </div>
          <div class="topics" role="group" aria-label="选一个话题填入输入框">
            <div v-for="(group,k) in [topics.slice(0,3),topics.slice(3)]" :key="k">
              <button v-for="t in group" :key="t.icon" @click="choose(t.label)" :class="{selected:draft===t.label}"><Ico :name="t.icon"/>{{t.label}}</button>
            </div>
          </div>
        </div>
        <div class="thread track" v-else :key="current.id" role="log" aria-live="polite" aria-label="对话消息" :aria-busy="!!current.waiting">
          <p v-if="!current.messages.length" class="empty">这段对话还没有消息。</p>
          <article v-for="(m,i) in current.messages" :key="i" :class="{mine:m.mine}">
            <img v-if="!m.mine" class="bot" src="/xinyu.svg" alt="心屿">
            <div class="msg">
              <p v-if="m.text || !m.running" class="bubble">{{m.text}}</p>
              <p v-else class="bubble dots" aria-label="正在回复"><i></i><i></i><i></i></p>
              <span v-if="m.partial" class="partial">这条回复可能不完整</span>
              <button v-if="!m.mine && m.text && !m.running && !m.partial" @click="copyText(m.text,i,$event)" class="copy"><Ico :name="copied===i?'check':'copy'"/>{{copied===i?'已复制':'复制'}}</button>
            </div>
          </article>
        </div>
      </section>
      <footer class="track">
        <div v-if="notice" class="notice" role="status">{{notice}}</div>
        <div v-if="loading" class="feedback" role="status">正在读取对话…</div>
        <div v-else-if="openError" class="feedback danger" role="alert">
          {{openError}} <button @click="openError='';reload()">刷新列表</button>
        </div>
        <div v-else-if="current?.failure" class="feedback danger" role="alert">
          {{current.failure}}
          <button v-if="current.saved" @click="open(current.id, true)">核对历史</button>
          <template v-else>
            <button @click="showHistory">查看历史</button>
            <button @click="recover">取回原文</button>
          </template>
        </div>
        <HandoffDesk v-if="current?.saved" :key="current.id" :identity="current.id" :auth="auth"
          @state="humanFor = $event ? active : ''" @expired="logout" />
        <form v-if="!active || humanFor!==active" @submit.prevent="send">
          <textarea ref="editor" aria-label="消息内容" :disabled="loading" :maxlength="auth.demo ? 1200 : undefined" :placeholder="auth.demo ? '用虚构情境试一试…' : '把想说的话写在这里…'" v-model="draft" rows="1" @keydown.enter="enter"></textarea>
          <div class="tools">
            <span class="shortcut">Enter 发送 <em></em> Shift + Enter 换行</span>
            <button class="send" type="submit" :disabled="loading || !draft.trim() || !!current?.waiting || !!current?.failure"><Ico name="plane"/>{{current?.waiting?'回复中':'发送'}}</button>
          </div>
        </form>
        <p v-if="auth.demo" class="tip"><Ico name="shield"/><span>请使用虚构内容。仅在本页模拟，无真人值守，不提供医疗或紧急救助。</span></p>
        <p v-else-if="!active || humanFor!==active" class="tip"><Ico name="shield"/><span>{{ mock ? '当前为模拟回复。' : cloud ? '云端模型会处理对话，仅使用虚构信息。' : 'AI 回复仅供参考。' }}请勿输入真实姓名、学号等个人信息。</span></p>
      </footer>
    </main>
    <ConversationName ref="nameDialog" :rename="rename" />
  </div>
</template>

<style scoped src="../styles/student.css"></style>
<style scoped>
.demo-toolbar{display:flex;align-items:center;gap:10px;padding:6px clamp(12px,3vw,42px);background:#eef7f2;color:var(--deep);font-size:14px}
.demo-toolbar strong{margin-right:auto;white-space:nowrap}
.demo-toolbar button{font-weight:600;min-height:38px;padding:4px 8px;border-radius:10px}
.demo-toolbar button:first-of-type{background:#fff;border:1px solid #c8dfd5}
.demo-toolbar button:hover{background:#d6ece0}
@media(max-width:385px){.demo-toolbar{gap:4px;font-size:13px;padding-inline:6px}}
</style>
