<script setup>
import { computed, ref, watch, nextTick, onBeforeUnmount } from 'vue'
import { Clock, Loading, CircleCheck, Warning, Close, ArrowRight, ArrowLeft, Search, Tickets } from '@element-plus/icons-vue'
import { formatStamp } from '../composables/useAdminDesk.js'
import { taskTypes, taskStates, summary, filterQueue, attemptText, linkedJob, dependencyOf, stateHint, watchQueue } from '../charts/toolQueue.js'

const props=defineProps({jobs:Array, letters:Array, busy:Boolean, zone:String})
const emit=defineEmits(['refresh'])
const cards=[
  ['PENDING',Clock,'等待调度或重试'],['RUNNING',Loading,'后台正在处理'],
  ['SUCCESS',CircleCheck,'任务已完成'],['DEAD',Warning,'已停止自动重试']
]
const auto=ref(false), inLetters=ref(false), state=ref(''), kind=ref(''), query=ref('')
const dialog=ref(null), body=ref(null), table=ref(null), selected=ref(null), page=ref(1)
const perPage=7
const counts=computed(()=>summary(props.jobs))
const items=computed(()=>inLetters.value ? props.letters : props.jobs)
const filtered=computed(()=>filterQueue(items.value??[],{state:state.value,kind:kind.value,query:query.value}))
const nPages=computed(()=>Math.max(1,Math.ceil(filtered.value.length/perPage)))
const visible=computed(()=>filtered.value.slice((page.value-1)*perPage,page.value*perPage))
const index=computed(()=>filtered.value.findIndex(r=>r.id===selected.value))
const active=computed(()=>filtered.value[index.value])
const job=computed(()=>inLetters.value ? linkedJob(active.value,props.jobs) : active.value)
const parent=computed(()=>dependencyOf(job.value,props.jobs))
const related=computed(()=>active.value?.report ? (props.jobs??[]).filter(r=>r.report===active.value.report && r.id!==job.value?.id) : [])
const narrowed=computed(()=>!!(state.value || kind.value || query.value))
const stamp=value=>formatStamp(value,props.zone)
function clearFilters() {
  state.value=''
  kind.value=''
  query.value=''
  page.value=1
}
function switchMode(letters) {
  if(inLetters.value===letters) return
  inLetters.value=letters
  clearFilters()
}
function byStatus(key) {
  switchMode(false)
  state.value=state.value===key?'':key
}
async function turn(number) {
  page.value=Math.min(nPages.value,Math.max(number,1))
  await nextTick()
  table.value?.scrollIntoView({block:'nearest'})
}
async function open(row) {
  if (!row || props.busy) return
  selected.value=row.id
  await nextTick()
  if (!dialog.value || !active.value) return
  if (!dialog.value.open) dialog.value.showModal()
  body.value?.scrollTo(0,0)
}
watch([kind,query,state],()=>{page.value=1})
watch(nPages,n=>{page.value=Math.min(page.value,n)})
watch(auto,(on,_,clean)=>{
  if (on) clean(watchQueue(()=>emit('refresh'),()=>!document.hidden && !props.busy && selected.value===null))
})
onBeforeUnmount(()=>dialog.value?.close())
</script>

<template>
  <div class="queue">
    <header class="intro-q">
      <div>
        <h2>队列状态</h2>
        <small>按创建时间取最近 {{ jobs?.length??'—' }} 条任务，最多 100 条。点击状态筛选任务。</small>
      </div>
      <label class="auto">
        <input type="checkbox" v-model="auto"/>
        <span aria-hidden="true"></span>每 15 秒刷新
      </label>
    </header>
    <div class="cards">
      <button v-for="[key,icon,help] in cards" :key="key" class="pane card" :class="key"
        :aria-pressed="!inLetters && state===key" :disabled="!counts" @click="byStatus(key)">
        <span><component :is="icon" aria-hidden="true"/>{{ taskStates[key] }}</span>
        <strong>{{ counts?.[key]??'—' }}</strong>
        <small>{{ help }}</small>
      </button>
    </div>
    <button class="other" v-if="counts?.OTHER" @click="byStatus('OTHER')" :aria-pressed="state==='OTHER'">
      另有 {{ counts.OTHER }} 条未知状态任务，点击查看
    </button>
    <section class="pane worklist" ref="table">
      <div class="tabs">
        <button :aria-pressed="!inLetters" @click="switchMode(false)">任务队列 <b>{{ jobs?.length??'—' }}</b></button>
        <button :aria-pressed="inLetters" @click="switchMode(true)">死信记录 <b>{{ letters?.length??'—' }}</b></button>
      </div>
      <div class="filters">
        <label class="search"><Search aria-hidden="true"/>
          <input type="search" v-model="query" maxlength="20" inputmode="numeric" :aria-label="inLetters?'搜索死信、任务或报告编号':'搜索任务或报告编号'"
            :placeholder="inLetters?'死信、任务或报告编号':'任务或报告编号'"/>
        </label>
        <select v-model="kind" aria-label="按工具类型筛选">
          <option value="">全部工具</option>
          <option v-for="(title,value) in taskTypes" :key="value" :value="value">{{ title }}</option>
        </select>
        <select v-if="!inLetters" v-model="state" aria-label="按任务状态筛选">
          <option value="">全部状态</option>
          <option v-for="(title,value) in taskStates" :key="value" :value="value">{{ title }}</option>
        </select>
        <button class="text" :disabled="!narrowed" @click="clearFilters">重置筛选</button>
      </div>
      <p class="note" v-if="inLetters">死信是停止重试后留存的失败记录。此处单独读取最近 100 条，数量可能与上方任务统计不同。</p>
      <template v-if="visible.length">
        <div class="row head" aria-hidden="true">
          <span>{{ inLetters?'死信与工具':'任务与工具' }}</span><span>关联报告</span>
          <span>{{ inLetters?'关联任务':'尝试 / 上限' }}</span><span>{{ inLetters?'原因分类':'当前状态' }}</span>
          <span>{{ inLetters?'记录时间':'更新时间' }}</span><span></span>
        </div>
        <button class="row item" v-for="r in visible" :key="r.id" @click="open(r)" aria-haspopup="dialog" :disabled="busy">
          <span class="identity"><b>{{ taskTypes[r.kind] }}</b><small>{{ inLetters?'死信':'任务' }} #{{ r.id }}</small></span>
          <span class="report"><em>报告 </em>{{ r.report?'#'+r.report:'—' }}</span>
          <span class="tries"><em>{{ inLetters?'任务 ':'尝试 ' }}</em>{{ inLetters?(r.job?'#'+r.job:'—'):attemptText(r) }}</span>
          <span v-if="inLetters" class="reason">{{ r.reason||'未记录' }}</span>
          <span v-else class="state" :class="r.state">{{ taskStates[r.state] }}</span>
          <small class="stamp">{{ stamp(inLetters?r.created:r.updated) }}</small>
          <ArrowRight aria-hidden="true"/>
        </button>
      </template>
      <div v-else class="empty" role="status">
        <Tickets aria-hidden="true"/>
        <b v-if="busy">正在读取…</b>
        <b v-else-if="!items">{{ inLetters?'死信记录':'任务队列' }}暂时无法读取</b>
        <template v-else-if="narrowed"><b>没有匹配的记录</b><button class="text" @click="clearFilters">查看全部</button></template>
        <template v-else>
          <b>{{ inLetters?'暂无死信记录':'暂无工具任务' }}</b>
          <small>{{ inLetters?'任务停止重试并写入死信后，可在这里查看。':'后台创建台账、个案或预警任务后，可在这里查看。' }}</small>
        </template>
      </div>
      <footer>
        <small aria-live="polite">{{ items?'共 '+filtered.length+' 条':'数量未知' }} · {{ zone==='UTC'?'UTC':'北京时间' }} · 只读</small>
        <div class="pages" v-if="nPages>1">
          <button aria-label="上一页" :disabled="page===1" @click="turn(page-1)"><ArrowLeft/></button>
          {{ page }} / {{ nPages }}
          <button aria-label="下一页" :disabled="page===nPages" @click="turn(page+1)"><ArrowRight/></button>
        </div>
      </footer>
    </section>

    <dialog ref="dialog" aria-labelledby="queue-head" @close="selected=null" @click.self="dialog.close()">
      <div class="panel" v-if="active">
        <header>
          <h2 id="queue-head">{{ inLetters?'死信详情':'任务详情' }} #{{ active.id }}</h2>
          <button class="close" aria-label="关闭任务详情" autofocus @click="dialog.close()"><Close/></button>
        </header>
        <div class="details" ref="body" tabindex="0">
          <div class="summary">
            <div><h3>{{ taskTypes[active.kind] }}</h3>
              <span class="state" :class="inLetters?'DEAD':active.state">{{ inLetters?'死信记录':taskStates[active.state] }}</span>
            </div>
            <p>{{ inLetters?'失败原因分类 · '+(active.reason||'未记录'):stateHint(job) }}</p>
          </div>
          <dl>
            <dt>报告编号</dt><dd>{{ active.report?'#'+active.report:'—' }}</dd>
            <template v-if="inLetters">
              <dt>记录时间</dt><dd>{{ stamp(active.created) }}</dd>
              <dt>关联任务</dt><dd>{{ active.job?'#'+active.job:'未记录' }}</dd>
            </template>
          </dl>
          <template v-if="job">
            <h3>{{ inLetters?'关联任务状态':'执行信息' }}</h3>
            <dl>
              <template v-if="inLetters"><dt>当前状态</dt><dd>{{ taskStates[job.state] }}</dd></template>
              <dt>已尝试 / 上限</dt><dd>{{ attemptText(job) }}</dd>
              <dt>创建时间</dt><dd>{{ stamp(job.created) }}</dd>
              <template v-if="job.state==='PENDING'"><dt>最早可执行</dt><dd>{{ stamp(job.earliest) }}</dd></template>
              <dt>更新时间</dt><dd>{{ stamp(job.updated) }}</dd>
              <template v-if="job.reason"><dt>最近原因</dt><dd>{{ job.reason }}</dd></template>
              <dt>前置任务</dt>
              <dd v-if="parent">#{{ parent.id }} · {{ taskTypes[parent.kind] }} · {{ taskStates[parent.state] }}</dd>
              <dd v-else-if="job.dependency">#{{ job.dependency }} · 当前列表未匹配</dd>
              <dd v-else>未指定任务编号</dd>
            </dl>
          </template>
          <p v-else class="notice">最近的任务列表中未匹配到这条死信对应的任务。</p>
          <section v-if="related.length" class="related">
            <h3>同一报告的其他任务</h3>
            <div v-for="r in related" :key="r.id"><span>#{{ r.id }} · {{ taskTypes[r.kind] }}</span>
              <span class="state" :class="r.state">{{ taskStates[r.state] }}</span></div>
          </section>
          <small>{{ zone==='UTC'?'UTC':'北京时间' }} · 仅显示本次读取的摘要，异常原文和任务载荷已隐藏。{{ auto?'查看详情时自动刷新暂停。':'' }}</small>
        </div>
        <footer>
          <button class="text" :disabled="index<=0" @click="open(filtered[index-1])"><ArrowLeft/>上一条</button>
          <small aria-live="polite">{{ index+1 }} / {{ filtered.length }}</small>
          <button class="text" :disabled="index>=filtered.length-1" @click="open(filtered[index+1])">下一条<ArrowRight/></button>
        </footer>
      </div>
    </dialog>
  </div>
</template>

<style scoped src="../styles/tool-monitor.css"></style>
