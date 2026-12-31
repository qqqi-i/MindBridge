<script setup>
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import BrandMark from '../components/BrandMark.vue'
import HandoffDesk from '../components/HandoffDesk.vue'
import { cases, exampleCase, useAuthStore } from './session.js'

const auth = useAuthStore()
const router = useRouter()
const stages = { OPEN:'待接手', ACKNOWLEDGED:'跟进中', CLOSED:'已结案' }
const levels = { LOW:'日常交流', MEDIUM:'需要关注', HIGH:'安全提醒' }
const rows = ref(cases())
if (!rows.value.length) {
  exampleCase()
  rows.value = cases()
}
const selected = ref('')
const current = computed(() => rows.value.find(row => row.id === selected.value))
function choose(id) {
  auth.selected = selected.value = id
}
choose(rows.value.find(row => row.id === auth.selected)?.id ?? rows.value[0].id)
function refresh() {
  rows.value = cases()
}
function logout() {
  auth.logout()
  router.replace('/login')
}
</script>
<template>
  <main>
    <header>
      <BrandMark />
      <div class="actions">
        <button class="xy-action" @click="router.push('/student')">切换到学生端</button>
        <button class="xy-quiet" @click="logout">清空并退出</button>
      </div>
    </header>
    <h1>个案管理 · 模拟体验</h1>
    <p class="xy-sub">仅展示本页的示例对话，刷新即清空。请使用虚构内容，无真人值守，不提供医疗或紧急救助。</p>
    <div class="desk">
      <nav aria-label="本页个案">
        <button v-for="row in rows" :key="row.id" :aria-pressed="current.id === row.id" @click="choose(row.id)">
          <small>对话 {{row.id}} · {{stages[row.status]}}</small>
          <span>{{row.title}}</span>
        </button>
      </nav>
      <section aria-label="个案详情">
        <div class="context">
          <small>本地规则识别 · {{levels[current.level]}}</small>
          <h2>{{current.title}}</h2>
          <p class="xy-sub">回复策略为{{current.route}}<template v-if="current.source">，参考《{{current.source}}》</template>。仅用于演示。</p>
          <p v-if="current.status === 'OPEN'">接手后，选择「给学生留言」来模拟回复。</p>
          <p v-else-if="current.status === 'ACKNOWLEDGED'">切换到学生端即可查看并回复留言。完成跟进后，选择「结案」并填写说明。</p>
          <p v-else>现在可以切换到学生端，继续这段模拟对话。</p>
        </div>
        <HandoffDesk admin :key="current.id" :identity="current.id" :auth="auth" @changed="refresh" />
      </section>
    </div>
  </main>
</template>
<style scoped>
main{max-width:1060px;margin:auto;padding:24px clamp(14px,4vw,44px) 64px}
header,.actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
header{justify-content:space-between;padding-bottom:18px;border-bottom:1px solid var(--rule)}
h1{font-size:clamp(22px,4vw,30px);margin:28px 0 6px}
.desk{display:grid;grid-template-columns:minmax(204px,30%) minmax(0,1fr);align-items:start;gap:20px;margin-top:22px}
nav,.context{border:1px solid var(--rule);border-radius:16px;padding:8px;background:white}
nav{display:grid;gap:4px;max-height:65dvh;overflow:auto}
nav button{text-align:left;padding:14px 16px;border-radius:10px;overflow-wrap:anywhere}
nav button:hover{background:var(--mist)}
nav button[aria-pressed=true]{background:var(--mint)}
nav span{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
small{display:block;color:var(--sea);font-size:13px;margin-bottom:4px}
.context{padding:18px 20px;font-size:14px}
h2{font-size:20px;overflow-wrap:anywhere;margin-bottom:8px}
.context p:last-child{margin-top:14px;border-top:1px solid var(--rule);padding-top:12px}
@media(max-width:700px){
  main{padding-top:12px}
  header{padding-bottom:12px}
  h1{margin-top:16px}
  .desk{grid-template-columns:minmax(0,1fr);gap:12px;margin-top:14px}
  nav{max-height:160px}
  nav button{padding:8px 12px}
  .context{padding:14px}
}
</style>
