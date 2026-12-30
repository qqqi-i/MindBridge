<script setup>
import { computed, onMounted, onBeforeUnmount, ref, nextTick, watch } from 'vue'
import { useRouter } from 'vue-router'
import { Grid, User, Document, Collection, Connection, Finished, Setting, SwitchButton,
  Refresh, ArrowRight, ArrowLeft, Close, Cpu, Timer, ChatDotRound, Compass, Aim,
  Reading, EditPen, Menu, CircleCheck, List, DocumentChecked, Warning, Clock, Right } from '@element-plus/icons-vue'
import { gradeOf } from '../charts/risk.js'
import BlindReview from '../components/BlindReview.vue'
import HandoffDesk from '../components/HandoffDesk.vue'
import EvaluationDesk from '../components/EvaluationDesk.vue'
import AuditDesk from '../components/AuditDesk.vue'
import ToolMonitor from '../components/ToolMonitor.vue'
import KnowledgeDesk from '../components/KnowledgeDesk.vue'
import KnowledgeEvidence from '../components/KnowledgeEvidence.vue'
import CollaborationFlow from '../components/CollaborationFlow.vue'
import AdminInsights from '../components/AdminInsights.vue'
import BrandMark from '../components/BrandMark.vue'
import { useAuthStore } from '../stores/auth'
import { intents, sections, formatStamp, useAdminDesk } from '../composables/useAdminDesk.js'

const auth=useAuthStore()
const router=useRouter()
const { tab, busy, data, errors, updated, change:loadTab, dispose }=useAdminDesk(auth, logout)
function change(key=tab.value) {
  return loadTab(key,{withRetrieval:key==='knowledge'})
}
const navIcons=[Grid,User,Document,Collection,Connection,Timer,DocumentChecked,Finished,Setting]
const signs={ CoordinatorAgent:Compass, UnderstandingAgent:ChatDotRound, SafetyAgent:CircleCheck,
  ContextAgent:Reading, ResponseAgent:EditPen }
const colors=['blue','teal','violet','amber','rose']
const name=computed(()=>sections.find(s=>s[0]===tab.value)[1])
const isHome=computed(()=>tab.value==='home')
const state=computed(()=>data.value.status)
const ready=computed(()=>state.value?.agents.filter(a=>a.ready).length)
const panel=ref(null), detail=ref(null), chosen=ref(null), title=ref(null)
const mobile=ref(false), compact=ref(false), utc=ref(false)
const filter=ref(''), page=ref(1)
const zone=computed(()=>utc.value?'UTC':'Asia/Shanghai')
const stamp=(t,short=false)=>formatStamp(t,zone.value,short)
const clock=computed(()=>updated.value ? new Date(updated.value).toLocaleTimeString('zh-CN',{
  timeZone:zone.value,hourCycle:'h23',hour:'2-digit',minute:'2-digit',second:'2-digit'
}):'')
const traceView=computed(()=>['home','agents','review','knowledge'].includes(tab.value))
const records=computed(()=>traceView.value ? data.value.traces :
  ['cases','reports'].includes(tab.value) ? data.value[tab.value] : undefined)
const filtered=computed(()=>!filter.value ? records.value||[] :
  (records.value||[]).filter(item=>item.kind===filter.value))
const monitorId=ref(null)
const monitor=computed(()=>filtered.value.find(r=>r.id===monitorId.value)||
  filtered.value.find(r=>r.steps?.length)||filtered.value[0])
watch(tab,()=>{monitorId.value=null})
watch(filter,()=>{monitorId.value=null})
const pages=computed(()=>Math.max(1,Math.ceil(filtered.value.length/10)))
const shown=computed(()=>isHome.value ? filtered.value.slice(0,5) :
  filtered.value.slice((page.value-1)*10,page.value*10))
const heading=computed(()=>isHome.value?'最近协作记录':tab.value==='review'?'事件核对':
  traceView.value?'协作记录':tab.value==='cases'?'个案列表':'报告列表')
const metrics=computed(()=>{
  const s=state.value, t=data.value.traces, j=data.value.jobs
  return [
    [Cpu,'当前模型',s?.provider==='mock'?'模拟模型':s?.model||'—',s?.provider==='mock'?'Mock · 本地演示':s?.model?.startsWith('deepseek-')?'DeepSeek · 云端':s?.provider||'模型配置'],
    [Connection,'协作智能体',s?.agents.length??'—',s?ready.value+' 个已就绪':'按后端配置统计'],
    [ChatDotRound,'协作记录',t?.length??'—','最多统计最近 100 条'],
    [Timer,'活跃工具任务',j?j.pending+j.running:'—',j?'待处理 '+j.pending+'  ·  执行中 '+j.running:'最近 100 条工具任务']
  ]
})
const audits=computed(()=>[
  ['记录采纳回复','FINAL_ACCEPTED',DocumentChecked],
  ['出现修订请求','REVISION_REQUESTED',EditPen],
  ['触发安全干预','SAFETY_OVERRIDE',Warning]
].map(([label,code,icon])=>[label,icon,data.value.traces?.filter(r=>r.steps.some(s=>s.code===code)).length??'—']))
const scope=ref(null)
const drawerRows=computed(()=>scope.value&&(isHome.value||tab.value==='knowledge')
  ? filtered.value.filter(row=>scope.value.ids.includes(row.id))
  : filtered.value)
const active=computed(()=>drawerRows.value.find(x=>x.id===chosen.value))
const position=computed(()=>drawerRows.value.findIndex(x=>x.id===chosen.value))
function inspectKnowledge(group) {
  if(tab.value!=='knowledge'||!group.ids.includes(group.id)) return
  scope.value=group
  reveal(group.id)
}
function inspectRisk(group) {
  if(!group?.ids?.length||!isHome.value) return
  scope.value=group
  reveal(group.ids[0])
}
function resetDrawer(){
  chosen.value=null
  scope.value=null
}

function logout() {
  dispose()
  auth.logout()
  router.replace('/login')
}
function menuClose() {
  if(mobile.value && panel.value?.open) panel.value.close()
}
function navigate(key, all=false) {
  menuClose()
  filter.value=''
  page.value=1
  change(key)
  nextTick(()=>{
    title.value?.focus({preventScroll:true})
    const target=all?document.getElementById('desk-records'):null
    if(target) target.scrollIntoView({block:'start'})
    else window.scrollTo(0,0)
  })
}
async function reveal(id) {
  chosen.value=id
  await nextTick()
  if(!active.value || !detail.value) return
  if(!detail.value.open) detail.value.showModal()
  detail.value.querySelector('.drawer-body')?.scrollTo(0,0)
}
watch(filter,()=>{ page.value=1 })
watch(pages,n=>{ if(page.value>n) page.value=n })
let narrow
function resize() {
  menuClose()
  mobile.value=narrow.matches
}
onMounted(()=>{
  narrow=window.matchMedia('(max-width: 860px)')
  resize()
  narrow.addEventListener('change',resize)
  change()
})
onBeforeUnmount(()=>{
  narrow?.removeEventListener('change',resize)
  dispose()
})
</script>

<template>
  <div class="admin-desk" :class="{compact}">
    <component :is="mobile?'dialog':'aside'" class="rail" ref="panel" aria-label="管理导航"
      @click.self="menuClose">
      <div class="rail-in">
        <div class="brand"><BrandMark/><button class="square" v-if="mobile" aria-label="关闭导航" @click="menuClose"><Close/></button></div>
        <nav aria-label="管理中心">
          <template v-for="([key,label],i) in sections" :key="key">
            <p v-if="i===0">管理中心</p>
            <p v-if="i===3">系统与运行</p>
            <button :aria-current="tab===key?'page':undefined" @click="navigate(key)">
              <component :is="navIcons[i]"/>{{ label }}
            </button>
          </template>
        </nav>
        <div class="lake" aria-hidden="true"></div>
        <div class="account">
          <span class="tile teal"><User/></span>
          <b>管理员</b>
          <button class="link" @click="logout"><SwitchButton/>退出登录</button>
        </div>
      </div>
    </component>
    <main class="workspace">
      <header class="top">
        <div class="top-name">
          <button v-if="mobile" class="square" aria-label="打开导航" @click="panel.showModal()"><Menu/></button>
          <h1 tabindex="-1" ref="title">{{ name }}</h1>
        </div>
        <div v-if="tab!=='settings'" class="tools">
          <small role="status">{{ busy?'正在读取…':clock?'更新于 '+clock+(utc?' UTC':''):'' }}</small>
          <button class="refresh" :disabled="busy" @click="change()" aria-label="刷新数据">
            <Refresh :class="{spin:busy}"/><span>刷新数据</span>
          </button>
        </div>
      </header>
      <div v-if="errors.length" role="alert" class="error">
        <span>{{ errors.join('、') }}暂时无法读取。</span><button class="link" @click="change()">重试</button>
      </div>
      <section v-if="isHome" class="metrics" aria-label="运行概况">
        <article v-for="([icon,label,value,note],i) in metrics" :key="label" class="metric">
          <div><span class="tile" :class="colors[i]"><component :is="icon"/></span>{{ label }}</div>
          <strong :class="{model:i===0}">{{ value }}</strong>
          <small>{{ note }}</small>
          <button v-if="i===3" class="to-queue" @click="navigate('tools')" aria-label="查看工具任务">
            查看任务<Right/>
          </button>
        </article>
      </section>
      <AdminInsights v-if="isHome" :traces="data.traces" :busy="busy" :zone="zone" :updated="updated" @inspect="inspectRisk" />

      <section v-if="tab==='agents'" class="sheet replay" aria-label="协作回放">
        <header class="flow-title">
          <div>
            <h2>协作回放</h2>
            <small>按记录顺序回看，播放间隔不代表实际耗时</small>
          </div>
          <div v-if="monitor" class="pick-run">
            <select aria-label="选择回放记录" :value="monitor.id" @change="monitorId=Number($event.target.value)">
              <option v-for="r in filtered" :key="r.id" :value="r.id">#{{ r.id }} · {{ r.kind }} · {{ stamp(r.created,true) }}</option>
            </select>
            <button class="link" @click="reveal(monitor.id)" aria-haspopup="dialog">查看详情<Right/></button>
          </div>
        </header>
        <CollaborationFlow v-if="monitor" :key="monitor.id" :steps="monitor.steps" :suspended="chosen!==null||busy"/>
        <p v-else class="empty">{{ busy?'正在读取…':!records?'记录不可用':filter?'当前筛选下没有记录':'暂无协作记录。' }}</p>
      </section>
      <BlindReview v-if="tab==='review' && data.bench" :report="data.bench.comparison" :invalid="data.bench.issues.includes('comparison')" />
      <EvaluationDesk v-if="tab==='review'" :bench="data.bench" :busy="busy" :zone="zone"/>
      <section v-if="tab==='review'" class="sheet extras">
        <h2>协作事件核对</h2>
        <p>按最近返回的 {{ data.traces?.length??'—' }} 条运行记录统计。每类事件每次运行最多计一次，同一次运行可出现多类事件。</p>
        <div class="audit">
          <div v-for="([label,icon,value],i) in audits" :key="label">
            <span class="tile" :class="colors[i]"><component :is="icon"/></span>
            <span>{{ label }}</span><b>{{ value }}</b>
          </div>
        </div>
        <small>此处统计出现相应事件的运行记录数。上方评测使用合成样本。</small>
      </section>
      <div class="columns" :class="{pair:isHome||tab==='agents'}" :aria-busy="busy">
        <section class="sheet" v-if="isHome||tab==='agents'">
          <div class="sheet-title">
            <h2>智能体状态</h2>
            <span v-if="state?.agents.length" class="ready-count">{{ ready }} / {{ state.agents.length }} 已就绪</span>
          </div>
          <p v-if="!state?.agents.length" class="empty">{{ busy?'正在读取…':state?'暂无智能体配置':'状态不可用' }}</p>
          <div v-for="(a,i) in state?.agents" :key="i" class="agent row">
            <span class="tile" :class="colors[i%5]"><component :is="signs[a.name]||Cpu"/></span>
            <div class="grow"><b>{{ a.label }}</b><small>{{ a.name }}</small></div>
            <span class="badge" :class="{warn:!a.ready}">{{ a.ready?'已就绪':'待检查' }}</span>
          </div>
        </section>
        <section v-if="(traceView && tab!=='knowledge') || tab==='cases'||tab==='reports'" id="desk-records" class="sheet">
          <div class="sheet-title">
            <h2>{{ heading }}</h2>
            <button v-if="isHome" class="link" @click="navigate('agents',true)">查看全部<Right/></button>
            <select v-else-if="tab!=='cases'" aria-label="按对话类型筛选" v-model="filter">
              <option value="">全部类型</option><option v-for="x in [...Object.values(intents),'其他']" :key="x">{{ x }}</option>
            </select>
            <small v-else>点击个案可接手跟进</small>
          </div>
          <p class="empty" v-if="!shown.length">{{ busy?'正在读取…':!records?'记录不可用':filter?'当前筛选下没有记录':traceView?'还没有协作记录。学生发送消息后，点击刷新数据。':'暂时没有记录' }}</p>
          <button v-for="r in shown" :key="r.id" class="record row" @click="reveal(r.id)" aria-haspopup="dialog">
            <div class="grow">
              <b>{{ r.kind || '个案' }} <span class="number">#{{ r.id }}</span></b>
              <small>{{ tab==='cases'?'更新于 ':'' }}{{ stamp(r.created) }}</small>
            </div>
            <div v-if="traceView" class="counts">
              <span><List/>{{ r.steps.length }} 个事件</span>
              <span><Reading/>{{ r.sources??'—' }} 条知识片段</span>
            </div>
            <div class="counts" v-else>
              <span>风险等级 {{ r.level }}</span>
              <span v-if="r.status">{{ r.status }}</span>
            </div>
            <ArrowRight class="chev"/>
          </button>
          <div class="sheet-bottom" v-if="records">
            <small>{{ isHome?'最近 '+shown.length+' 条':'共 '+filtered.length+' 条' }} · {{ utc?'UTC':'北京时间' }}</small>
            <div class="pager" v-if="!isHome && pages>1">
              <button aria-label="上一页" class="square" :disabled="page===1" @click="page--"><ArrowLeft/></button>{{ page }} / {{ pages }}
              <button aria-label="下一页" class="square" :disabled="page===pages" @click="page++"><ArrowRight/></button>
            </div>
            <small v-else-if="!isHome">最多读取 100 条</small>
          </div>
        </section>
        <AuditDesk v-if="tab==='audit'" :config="data.policies" :audits="data.audits" :busy="busy" :zone="zone"/>
        <ToolMonitor v-if="tab==='tools'" :jobs="data.queue" :letters="data.letters"
          :busy="busy" :zone="zone" @refresh="change()"/>
        <KnowledgeDesk v-if="tab==='knowledge'" :status="data.knowledge" :traces="data.traces"
          :busy="busy" :zone="zone" @inspect="inspectKnowledge"/>
        <section v-if="tab==='settings'" class="sheet extras">
          <h2>显示偏好</h2><p>仅在当前管理页面生效，重新登录后恢复默认。</p>
          <label><span>列表间距</span><select v-model="compact"><option :value="false">宽松</option><option :value="true">紧凑</option></select></label>
          <label><span>时间显示</span><select v-model="utc"><option :value="false">北京时间</option><option :value="true">UTC</option></select></label>
        </section>
      </div>
    </main>
    <dialog ref="detail" class="drawer" :class="{wide:traceView}" aria-labelledby="detail-head" @close="resetDrawer" @click.self="detail.close()">
      <div v-if="active" class="drawer-in">
        <div class="drawer-top">
          <h2 id="detail-head">{{ traceView?'协作详情':tab==='cases'?'个案概况':'报告概况' }} <span class="number">#{{ active.id }}</span></h2>
          <button class="square" autofocus aria-label="关闭详情" @click="detail.close()"><Close/></button>
        </div>
        <div class="drawer-body" tabindex="0">
          <div class="intro" :class="{brief:traceView}">
            <strong>{{ active.kind||active.status }}</strong>
            <small v-if="traceView">系统标记 · {{ gradeOf(active.risk).name }}</small>
            <small v-if="scope">筛选范围 · {{ scope.label }}</small>
            <small><Clock/>{{ stamp(active.created) }} · {{ utc?'UTC':'北京时间' }}</small>
            <p v-if="traceView">{{ active.steps.length }} 个事件 · {{ active.sources??'—' }} 条知识片段</p>
          </div>
          <KnowledgeEvidence v-if="traceView" :key="'knowledge-'+active.id" :row="active" :expanded="tab==='knowledge'"/>
          <CollaborationFlow v-if="traceView" :key="active.id" :steps="active.steps" />
          <template v-else>
            <dl>
              <dt>系统标记的风险等级</dt><dd>{{ active.level }}</dd>
              <template v-if="tab==='cases'"><dt>关联报告</dt><dd>{{ active.report?'#'+active.report:'—' }}</dd></template>
            </dl>
            <HandoffDesk v-if="tab==='cases'" :key="active.id" admin :identity="active.id" :auth="auth" :zone="zone" @expired="logout" @changed="change()" />
            <p v-else class="note">仅展示摘要字段，学生姓名和对话原文不在此处显示。</p>
          </template>
        </div>
        <div class="drawer-foot">
          <button class="link" :disabled="position<=0" @click="reveal(drawerRows[position-1].id)"><ArrowLeft/>上一条</button>
          <small aria-live="polite">{{ position+1 }} / {{ drawerRows.length }}</small>
          <button class="link" :disabled="position>=drawerRows.length-1" @click="reveal(drawerRows[position+1].id)">下一条<ArrowRight/></button>
        </div>
      </div>
    </dialog>
  </div>
</template>

<style scoped src="../styles/admin.css"></style>

<style scoped>
.drawer.wide{width:min(932px,100%)}
.intro.brief{display:flex;align-items:center;gap:5px 17px;flex-wrap:wrap;margin:0 0 17px;padding:13px 18px}
.intro.brief small,.intro.brief p{margin:0;font-size:13px}
.intro.brief strong{font-size:16px}
.replay{padding:0 var(--pad) 18px;margin-bottom:var(--gap)}
.flow-title,.pick-run{display:flex;align-items:center;flex-wrap:wrap;gap:8px 15px}
.flow-title{justify-content:space-between;padding:16px 0 15px;margin-bottom:14px;border-bottom:1px solid var(--line)}
.flow-title small{margin-top:4px}
.pick-run{min-width:0;max-width:100%}
.pick-run select{padding:7px 8px;background:white;border-radius:10px;border:1px solid #d6e2ef;max-width:100%;min-width:0;font-size:14px;min-height:39px}
.pick-run button{font-size:13px}
@media(max-width:610px){
  .replay{padding-inline:12px}
  .pick-run{flex-wrap:nowrap;width:100%;gap:9px}
  .pick-run select{flex:1;font-size:12px}
  .pick-run button{flex:none;gap:2px}
  .pick-run svg{width:14px}
  .flow-title{padding:12px 0;margin-bottom:12px}
  .flow-title small{font-size:12px}
  .intro.brief{padding:10px 12px;gap:5px 10px}
  .intro.brief small,.intro.brief p{font-size:12px}
}
</style>

<style scoped>
.to-queue{position:absolute;inset:0;width:100%;height:100%;justify-content:flex-end;padding:10px var(--pad) 0 0;
  border-radius:inherit;color:var(--blue);font-size:13px;font-weight:550;gap:3px}
.to-queue:hover{background:#2b75c30a;box-shadow:inset 0 0 0 1px #93b6db}
.to-queue svg{width:15px;height:15px}
@media(max-width:1280px){.to-queue{padding-right:12px;font-size:12px}}
@media(max-width:610px){.to-queue{padding:3px 10px 0 0;gap:0}.to-queue svg{width:12px}}
@media(max-width:365px){.to-queue svg{display:none}}
</style>

<style scoped>
@media(min-width:861px) and (max-height:805px){
  .brand{padding-block:17px 6px}
  nav button{height:44px;margin-block:0}
  nav p{margin-block:12px 7px}
  .lake{flex-basis:0}
}
@media(max-width:460px){
  .top-name h1{white-space:nowrap}
  .tools small{display:none}
}
</style>
