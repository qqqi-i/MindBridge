<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { grades, gradeOf, matchingIds, summarizeRisk } from '../charts/risk.js'
import { spans } from '../charts/insights.js'
const props=defineProps({traces:Array,period:Object,zone:String})
const emit=defineEmits(['inspect','range'])
const stats=computed(()=>summarizeRisk(props.traces,props.period,props.zone))
const visible=computed(()=>stats.value?.shares.filter(g=>g.key!=='UNKNOWN'||g.n)??[])
const focus=ref('')
const choice=computed(()=>stats.value?.shares.find(g=>g.key===focus.value))
const count=computed(()=>choice.value?.n??stats.value?.total)
const box=ref(null), details=ref(null), failed=ref(false)
function toggle(key){focus.value=focus.value===key?'':key}
function inspect(key='',date=''){
  const ids=matchingIds(stats.value,key,date)
  if(!ids.length) return
  const range=date||props.period.start+' 至 '+props.period.end
  emit('inspect',{ids,label:range+' · '+(key?gradeOf(key).name:'全部等级')})
}
watch(stats,s=>{
  if(!s?.shares.some(g=>g.key===focus.value&&g.n)) focus.value=''
})
let renderer=null, sequence=0
function release(){renderer?.destroy();renderer=null}
async function render(){
  const version=++sequence
  if(!stats.value?.total||!box.value){release();return}
  try{
    if(!renderer){
      const {mountRisk}=await import('../charts/paintRisk.js')
      if(sequence!==version) return
      renderer=mountRisk(box.value,inspect)
    }
    renderer.draw(stats.value,focus.value)
    failed.value=false
  }catch{
    if(sequence!==version)return
    release()
    failed.value=true
    if(details.value) details.value.open=true
  }
}
watch([stats,focus,box],render,{flush:'post',immediate:true})
onBeforeUnmount(()=>{sequence++;release()})
</script>

<template>
  <section v-if="stats?.total" class="risk" aria-label="风险分析">
    <header class="bar">
      <div class="period"><h2>风险分析</h2>
        <span>{{ period.start }} 至 {{ period.end }} · {{ zone==='UTC'?'UTC':'北京时间' }}</span>
      </div>
      <div class="periods" role="group" aria-label="与对话分析同步的统计天数">
        <button v-for="n in spans" :key="n" :aria-pressed="n===period.days.length" @click="emit('range',n)">{{ n }} 天</button>
      </div>
    </header>
    <p class="notice" v-if="stats.shares[3].n">
      有 {{ stats.shares[3].n }} 轮缺少可识别的风险等级，单列为「未标记」，计入总轮次。
    </p>
    <div class="cards">
      <section class="panel">
        <div class="row">
          <h3>每日风险趋势</h3>
          <button class="inspect" @click="inspect(focus)" :aria-label="'查看'+(choice?.name||'全部等级')+'的'+count+'轮协作记录'">
            查看 {{ count }} 轮记录 <span aria-hidden="true">→</span>
          </button>
        </div>
        <div class="legend" aria-live="polite">
          <template v-if="choice">
            <span><i :style="{background:choice.color}"></i>{{ choice.name }} · {{ choice.n }} 轮</span>
            <button class="link" @click="focus=''">查看全部</button>
          </template>
          <template v-else>
            <span v-for="g in visible" :key="g.key"><i :style="{background:g.color}"></i>{{ g.name }}</span>
          </template>
        </div>
        <div ref="box" class="plot" :class="{hidden:failed}" role="img" :aria-label="(choice?.name||'各风险等级')+'按日统计，详情见每日风险明细'"></div>
        <p v-if="failed" role="alert">图表未能加载，已展开每日明细。<button class="link" @click="render">重试</button></p>
      </section>
      <section class="panel summary">
        <div class="row"><h3>风险等级分布</h3><strong>共 {{ stats.total }} 轮</strong></div>
        <p class="hint">点击等级筛选趋势，再次点击取消筛选</p>
        <div class="grades">
          <button v-for="g in visible" :key="g.key" :disabled="!g.n" :aria-pressed="focus===g.key"
            :aria-label="g.name+' '+g.n+' 轮 '+g.percent" @click="toggle(g.key)">
            <span class="name"><i :style="{background:g.color}"></i>{{ g.name }}</span>
            <b>{{ g.n }} 轮</b><span class="percent">{{ g.percent }}</span>
            <span class="track"><span :style="{width:g.ratio*100+'%',background:g.color}"></span></span>
          </button>
        </div>
      </section>
    </div>
    <details ref="details">
      <summary>每日风险明细<span>按系统标记的对话轮次统计，同一人可有多轮。仅供人工复核。</span></summary>
      <div class="scroll" tabindex="0" role="region" aria-label="每日风险明细，可横向滚动">
        <table aria-label="全部等级统计，点击非零数字查看对应记录">
          <thead><tr><th>日期</th><th>总轮次</th><th v-for="g in visible" :key="g.key">{{ g.name }}</th></tr></thead>
          <tbody>
            <tr v-for="d in stats.days" :key="d.date">
              <th scope="row">{{ d.date }}</th>
              <td v-for="(v,i) in [d.n,...d.amounts.slice(0,visible.length)]" :key="i">
                <button v-if="v" @click="inspect(i?grades[i-1].key:'',d.date)"
                  :aria-label="d.date+' '+(i?grades[i-1].name:'全部等级')+' '+v+' 轮，查看记录'">{{ v }}</button>
                <template v-else>{{ v??'—' }}</template>
              </td>
            </tr>
          </tbody>
          <tfoot><tr><th scope="row">合计</th><td>{{ stats.total }}</td><td v-for="g in visible" :key="g.key">{{ g.n }}</td></tr></tfoot>
        </table>
      </div>
    </details>
  </section>
</template>

<style scoped>
.risk{margin-top:var(--gap);color:var(--text);font-size:14px;font-variant-numeric:tabular-nums}
h2,h3,strong,b{font-weight:650}
h2{font-size:19px}
h3{font-size:17px}
.bar,.row,.legend,.period,.periods,.name,.legend span{display:flex;align-items:center}
.bar,.row,.period,.legend{flex-wrap:wrap;gap:8px}
.bar,.row{justify-content:space-between}
.bar{margin-bottom:14px}
.period{column-gap:16px;row-gap:3px}
.period span,.hint,.legend,.percent,summary span{font-size:13px;color:var(--hint)}
button{border-radius:9px;min-height:36px}
button:focus-visible,summary:focus-visible,.scroll:focus-visible{outline:3px solid #3877cd;outline-offset:-2px}
.periods{background:white;border:1px solid var(--line);padding:3px;gap:3px;border-radius:12px;color:var(--hint);font-size:13px}
.periods button{min-width:56px;min-height:32px}
.periods button[aria-pressed=true]{color:#fff;background:var(--blue);font-weight:600}
.periods button[aria-pressed=false]:hover,.grades button:enabled:hover,.grades button[aria-pressed=true]{color:var(--blue);background:var(--soft)}
.cards{display:grid;grid-template-columns:minmax(0,1.32fr) minmax(395px,1fr);gap:var(--gap)}
.panel,.scroll{background:white;border-radius:19px;border:1px solid var(--line);box-shadow:0 4px 14px #21477504;min-width:0}
.panel{padding:17px var(--pad) 11px}
.row{min-height:36px}
.row strong{font-size:14px;color:var(--blue);background:var(--soft);border-radius:9px;padding:4px 10px}
.inspect,.link,summary,td button{color:var(--blue);font-size:13px;cursor:pointer;font-weight:600}
.inspect:hover,.link:hover{text-decoration:underline}
.inspect span{font-size:16px;margin-left:3px}
.legend,.hint{min-height:24px;line-height:24px;margin-bottom:4px}
.legend{column-gap:16px;row-gap:3px}
.legend span,.name{gap:7px}
.legend button{min-height:24px}
i{display:inline-block;width:9px;height:9px;border-radius:50%}
.plot{width:100%;height:202px;min-width:0}
.hidden{height:0;overflow:hidden;visibility:hidden}
.summary{display:flex;flex-direction:column}
.grades{display:grid;flex:1;align-content:space-evenly;gap:3px;margin:2px -7px 7px}
.grades button{display:grid;grid-template-columns:1fr auto 62px;align-items:center;text-align:left;padding:7px 8px 9px;gap:6px}
.grades button:disabled{cursor:default;opacity:1;color:var(--hint)}
.percent{text-align:right}
.track{background:#edf2f6;grid-column:1/-1;display:block;border-radius:5px;height:7px}
.track span{display:block;height:100%;border-radius:5px}
.notice{background:#fff5df;color:#704614;border-radius:12px;padding:10px 14px;margin:0 0 12px}
summary{line-height:1.7;padding:11px 2px 0}
summary span{margin-left:14px;font-weight:400}
.scroll{overflow:auto;max-height:340px;margin-top:10px}
table{width:100%;font-size:13px;white-space:nowrap;border-spacing:0}
th,td{padding:4px 14px;text-align:center;border-bottom:1px solid var(--line);height:40px}
th:first-child{text-align:left}
thead,tfoot{background:var(--soft);position:sticky;top:0;color:var(--blue)}
tfoot{top:auto;bottom:0;font-weight:600}
tbody th{font-weight:400}
td button{min-width:44px;min-height:34px;text-decoration:underline;text-underline-offset:3px}
td button:hover{background:var(--soft)}
@media(max-width:1130px){.cards{grid-template-columns:minmax(0,1fr)}}
@media(max-width:600px){
  .period{width:100%;justify-content:space-between}
  .periods{width:100%}
  .periods button{flex:1;min-height:38px}
  .panel{padding:13px 14px}
  .legend{column-gap:11px}
  .legend,.hint,.period span{font-size:12px}
  summary span{display:block;margin:3px 0 0;font-size:12px}
  td,th{padding-inline:8px}
}
</style>
