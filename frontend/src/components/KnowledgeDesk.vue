<script setup>
import { computed, ref, watch } from 'vue'
import { Collection, Connection, Filter, Sort, ArrowLeft, ArrowRight } from '@element-plus/icons-vue'
import { formatStamp } from '../composables/useAdminDesk.js'
import { overview, statusOf, selectRows, labels, vectorLabel, vectorNote } from '../charts/retrieval.js'

const props=defineProps({ status:Object, traces:Array, busy:Boolean, zone:String })
const emit=defineEmits(['inspect'])
const cards=computed(()=>{
  const k=props.status
  return [
    [Collection, '库内知识片段', k?.chunks ?? '—', '数据库当前片段数'],
    [Connection, '向量检索', vectorLabel(k), vectorNote(k)],
    [Filter, '候选数量', k?.candidates ?? '—', '配置值 · Candidate K'],
    [Sort, '重排序', k?.rerank == null ? '—' : k.rerank ? '已开启' : '未开启', '按相关性调整顺序']
  ]
})
const state=ref(''), source=ref(''), kind=ref(''), page=ref(1), expanded=ref(false)
const list=ref(null), size=6
const all=computed(()=>props.traces || [])
const types=computed(()=>Array.from(new Set(all.value.map(r=>r.kind))))
const stats=computed(()=>overview(selectRows(all.value,{kind:kind.value})))
const percentage=computed(()=>stats.value.ratio == null ? '—' : +(stats.value.ratio*100).toFixed(1)+'%')
const top=computed(()=>expanded.value ? stats.value.sources : stats.value.sources.slice(0,4))
const rows=computed(()=>selectRows(all.value,{kind:kind.value,state:state.value,source:source.value}))
const pages=computed(()=>Math.max(1,Math.ceil(rows.value.length/size)))
const visible=computed(()=>rows.value.slice((page.value-1)*size,page.value*size))
const label=computed(()=>[kind.value,labels[state.value],source.value].filter(Boolean).join(' · '))
function clear() {
  state.value=''
  source.value=''
  kind.value=''
  page.value=1
}
watch(kind,()=>{state.value=''; source.value=''; expanded.value=false})
watch([kind,state,source],()=>{page.value=1})
watch(all,()=>{
  if (!types.value.includes(kind.value)) kind.value=''
  if (!stats.value.sources.some(s=>s.name===source.value)) source.value=''
  if (!stats.value.counts[state.value]) state.value=''
  page.value=1
})
function toggleState(key) {
  source.value=''
  state.value=state.value===key?'':key
}
function toggleSource(name) {
  state.value=''
  source.value=source.value===name?'':name
}
function inspect(id) {
  emit('inspect',{id,ids:rows.value.map(r=>r.id),label:label.value||'全部检索记录'})
}
function turn(n) {
  page.value=Math.max(1,Math.min(n,pages.value))
  list.value?.scrollIntoView({block:'nearest'})
}
</script>

<template>
  <div class="knowledge-desk">
    <div class="snapshot" aria-label="当前知识库配置">
      <article v-for="[icon,caption,value,hint] in cards" :key="caption" class="pane metric-k">
        <h3><component :is="icon" aria-hidden="true"/>{{ caption }}</h3>
        <strong>{{ value }}</strong>
        <small>{{ hint }}</small>
      </article>
    </div>
    <div class="bar-head">
      <div>
        <h2>检索分析</h2>
        <small>最近 {{ traces?.length ?? '—' }} 轮协作记录，最多读取 100 轮。上方配置为当前状态。</small>
      </div>
      <select v-model="kind" aria-label="筛选检索记录的对话类型" :disabled="!types.length">
        <option value="">全部对话类型</option>
        <option v-for="k in types" :key="k">{{ k }}</option>
      </select>
    </div>
    <div v-if="!all.length" class="pane empty-k" role="status">
      {{ busy ? '正在读取检索记录…' : !traces ? '协作记录不可用，请重试。' : '暂无协作记录。学生发送消息后，可在此刷新数据。' }}
    </div>
    <template v-else>
      <div class="analysis">
        <article class="pane">
          <h3>片段返回情况</h3>
          <small>点击状态筛选下方记录</small>
          <div class="coverage">
            <div class="ring" :style="{'--share':(stats.ratio||0)*100+'%'}">
              <div><strong>{{ percentage }}</strong><small>有片段占比</small></div>
            </div>
            <div class="legend">
              <button v-for="(text,key) in labels" :key="key" :aria-pressed="state===key"
                :class="key" :disabled="!stats.counts[key]" @click="toggleState(key)">
                <span>{{ text }}</span><b>{{ stats.counts[key] }} 轮</b>
              </button>
            </div>
          </div>
          <small>有片段 {{ stats.counts.found }} 轮 / 已记录 {{ stats.known }} 轮。未记录的轮次不计入分母。</small>
        </article>
        <article class="pane">
          <div class="between">
            <h3>知识来源分布</h3>
            <button class="action" v-if="stats.sources.length>4" @click="expanded=!expanded" :aria-expanded="expanded">
              {{ expanded?'收起':'全部 '+stats.sources.length+' 类' }}
            </button>
          </div>
          <small>共返回 {{ stats.total }} 条片段，按出现次数统计。点击来源筛选记录。</small>
          <div class="topics" v-if="top.length">
            <button v-for="topic in top" :key="topic.name" :aria-pressed="source===topic.name" @click="toggleSource(topic.name)">
              <span>{{ topic.name }}</span>
              <i aria-hidden="true"><i :style="{width:100*topic.count/stats.sources[0].count+'%'}"></i></i>
              <b>{{ topic.count }} 条</b>
            </button>
          </div>
          <div class="empty-k" v-else>{{ stats.known?'当前范围没有返回知识片段。':'当前范围缺少检索记录。' }}</div>
        </article>
      </div>
      <section ref="list" class="pane log">
        <div class="between">
          <h3>检索记录 <span aria-live="polite">{{ rows.length }} 轮</span></h3>
          <button v-if="label" class="action" @click="clear">清除筛选</button>
          <small v-else>{{ zone==='UTC'?'UTC':'北京时间' }} · 点击查看详情</small>
        </div>
        <p v-if="label" class="selection" role="status">{{ label }} · {{ zone==='UTC'?'UTC':'北京时间' }}</p>
        <div class="grid head" aria-hidden="true">
          <span>协作记录</span><span>记录时间</span><span>返回片段</span><span>首条来源</span><span></span>
        </div>
        <button class="grid entry" v-for="r in visible" :key="r.id" @click="inspect(r.id)" aria-haspopup="dialog">
          <b>{{ r.kind }} <span>#{{ r.id }}</span></b>
          <small>{{ formatStamp(r.created,zone) }}</small>
          <span class="pill" :class="statusOf(r)">{{ r.sources==null?'未记录':r.sources+' 条' }}</span>
          <span class="first">{{ r.evidence?.[0]?.name ?? '—' }}</span>
          <ArrowRight aria-hidden="true"/>
        </button>
        <p class="empty-k" v-if="!rows.length">没有符合条件的记录。</p>
        <div class="foot">
          <small>片段由检索模块返回，是否用于回复需另行核对。</small>
          <div class="pages" v-if="pages>1">
            <button @click="turn(page-1)" :disabled="page===1" aria-label="上一页"><ArrowLeft/></button>
            {{ page }} / {{ pages }}
            <button @click="turn(page+1)" :disabled="page===pages" aria-label="下一页"><ArrowRight/></button>
          </div>
        </div>
      </section>
    </template>
  </div>
</template>

<style scoped>
.knowledge-desk{min-width:0;display:grid;grid-template-columns:minmax(0,1fr);gap:var(--gap)}
.snapshot,.analysis{display:grid;gap:var(--gap);grid-template-columns:repeat(4,minmax(0,1fr))}
.analysis{grid-template-columns:minmax(0,1fr) minmax(0,1.16fr);align-items:start}
.pane{background:white;border:1px solid var(--line);border-radius:19px;min-width:0;padding:var(--pad);box-shadow:0 4px 14px #21477504}
.analysis>.pane{display:flex;flex-direction:column;min-height:286px}
.metric-k:first-child{border-color:#cde0f8;background:linear-gradient(132deg,#e4f0ff,#f1f8ff);color:#194f90}
h2{font-size:20px}
h3{font-size:17px;line-height:1.55}
small,.grid b span{color:var(--hint);display:block;font-size:13px;font-weight:400}
small{line-height:1.55}
h3+small,.between+small,h2+small{margin-top:4px}
svg{display:block;width:17px;height:17px;flex:none}
.metric-k h3{display:flex;gap:9px;align-items:center;font-size:14px;color:#425f7e;font-weight:550}
.metric-k svg{color:var(--blue);width:19px;height:19px}
.metric-k:nth-child(2) svg{color:#148375}
.metric-k:nth-child(3) svg{color:#7664ae}
.metric-k:nth-child(4) svg{color:#ad6b17}
.metric-k strong{font-size:clamp(21px,1.65vw,27px);margin:12px 0 4px;line-height:1.35;display:block;overflow-wrap:anywhere}
.bar-head,.between,.foot,.pages{display:flex;align-items:center;justify-content:space-between;gap:10px}
.bar-head{margin-top:5px}
select{background:white;border-radius:11px;padding:8px 11px;min-height:42px;border:1px solid #ccdcec;color:var(--blue);font-size:14px}
button:focus-visible,select:focus-visible{outline:3px solid #3877cd;outline-offset:-3px}
button:hover:enabled,button[aria-pressed=true]{color:var(--blue);background:#ecf5ff}
button[aria-pressed=true]{box-shadow:inset 0 0 0 1px #94bde6}
.coverage{display:flex;align-items:center;gap:clamp(12px,1.7vw,30px);justify-content:space-evenly;flex:1;margin:12px 0}
.ring{display:grid;place-items:center;border-radius:50%;width:min(44%,150px);aspect-ratio:1;background:conic-gradient(#2566b6 var(--share),#e2ecf5 0)}
.ring div{width:84%;height:84%;border-radius:50%;background:white;display:flex;flex-direction:column;align-items:center;justify-content:center}
.ring strong{font-size:clamp(19px,2vw,27px);line-height:1.36}
.legend{max-width:220px;flex:1;min-width:125px}
.legend button,.topics button{border-radius:10px;width:100%;display:flex;gap:6px;align-items:center;justify-content:space-between;min-height:44px;text-align:left;padding:7px 10px}
.legend span{display:flex;align-items:center;gap:9px}
.legend span:before{content:'';width:9px;height:9px;border-radius:50%;background:#286abe;display:inline-block}
.legend .empty span:before{background:#c0d2e4}
.legend .unknown span:before{background:#b08037}
.legend button:disabled{opacity:1;color:var(--hint)}
.legend b,.topics b{font-weight:600;white-space:nowrap}
.action{color:var(--blue);font-weight:550;border-radius:8px;padding:8px;margin:-8px -6px;min-height:40px}
.topics{margin:10px -6px 0}
.topics button{gap:14px}
.topics span{flex:0 0 9em}
.topics i{flex:1;background:#ebf2f6;height:8px;border-radius:10px;display:block}
.topics i i{background:#1a9688}
.topics b{min-width:3em;text-align:right}
.empty-k{margin:auto 0;text-align:center;color:var(--hint);padding:30px 10px}
.log{padding-bottom:12px}
.between h3 span{font-size:13px;display:inline-block;margin-left:6px;color:var(--blue);background:var(--soft);border-radius:8px;padding:3px 9px}
.selection{margin-top:8px;color:var(--blue);font-size:13px}
.grid{display:grid;align-items:center;grid-template-columns:1.05fr 1.18fr .75fr 1.35fr 18px;gap:10px;text-align:left;width:100%;padding:0 14px}
.head{background:var(--sky);padding-block:11px;margin-top:16px;border-radius:11px;font-size:13px;color:var(--hint)}
.grid b span{display:inline;margin-left:6px}
.entry{min-height:calc(var(--row) - 15px);padding-block:8px;border-bottom:1px solid var(--line)}
.entry svg{color:var(--hint)}
.pill{font-size:13px;border-radius:9px;justify-self:start;padding:3px 10px;background:#eef3f8;color:var(--hint)}
.pill.found{background:#e1f6f0;color:#116f60}
.pill.unknown{color:#92560d;background:#fff4df}
.foot{margin-top:12px;min-height:32px}
.pages{white-space:nowrap;gap:5px;font-size:13px;color:var(--hint)}
.pages button{height:40px;width:40px;display:grid;place-items:center;border-radius:9px;color:var(--blue)}
@media(max-width:1100px){
  .analysis{grid-template-columns:minmax(0,1fr)}
  .metric-k{padding:15px 13px}
  .metric-k h3{gap:5px;font-size:13px}
  .metric-k small{font-size:12px}
  .analysis>.pane{min-height:unset}
  .coverage{justify-content:center;gap:12%}
  .grid{padding-inline:6px}
}
@media(max-width:940px){
  .snapshot{grid-template-columns:repeat(2,minmax(0,1fr))}
}
@media(max-width:680px){
  .pane{padding:16px;border-radius:16px}
  .metric-k{padding:14px 11px}
  .metric-k strong{margin:8px 0 3px}
  .metric-k svg{width:16px;height:16px}
  .snapshot{gap:10px}
  h2{font-size:18px}
  h3{font-size:16px}
  small,.ring small,.metric-k small{font-size:12px}
  select{font-size:13px;max-width:45%;padding:7px 4px}
  .bar-head{align-items:start}
  .coverage{gap:6%;margin:14px 0}
  .ring{width:min(43%,132px)}
  .legend button{padding-inline:6px;font-size:13px}
  .topics button{font-size:13px;gap:8px;padding:6px}
  .topics span{flex-basis:8em}
  .topics b{min-width:2em}
  .grid.head{display:none}
  .entry{grid-template-columns:minmax(0,1.07fr) minmax(0,1fr) 16px;gap:3px 5px;padding:12px 0}
  .entry b{grid-area:1/1}
  .entry small{grid-area:2/1}
  .entry svg{grid-area:1/3/3/4;width:15px}
  .pill{grid-area:1/2;justify-self:end;font-size:12px;padding:2px 8px}
  .first{grid-area:2/2;font-size:12px;text-align:right;color:var(--hint)}
  .foot{flex-wrap:wrap}
  .pages{margin-left:auto}
  .between{flex-wrap:wrap}
}
</style>
