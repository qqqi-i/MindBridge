<script setup>
import { computed, ref, watch, onBeforeUnmount } from 'vue'
import { aggregate, spans } from '../charts/insights.js'

import RiskOverview from './RiskOverview.vue'
const emit=defineEmits(['inspect'])
const props=defineProps({traces:Array,busy:Boolean,zone:{type:String,default:'Asia/Shanghai'},updated:String})
const days=ref(7), last=ref(false), selected=ref(''),failed=ref(false),loading=ref(false)
const lineBox=ref(null), ringBox=ref(null),numbers=ref(null)
const stats=computed(()=>aggregate(props.traces,props.updated,props.zone,days.value,last.value))
const tally=computed(()=>stats.value?.shares.find(x=>x.name===selected.value))
const showEnd=computed(()=>stats.value?.latest && stats.value.latest!==stats.value.today)
function select(name) { selected.value=selected.value===name?'':name }
watch(stats,value=>{
  if(!value&&props.busy) return
  if(!value?.shares.some(x=>x.name===selected.value&&x.n)) selected.value=''
  if(!value?.latest||value.latest===value.today) last.value=false
})
let controller=null, revision=0
function dispose(){controller?.destroy();controller=null}
async function redraw(){
  const mine=++revision
  if(!lineBox.value||!ringBox.value||!stats.value?.total){
    dispose()
    failed.value=false
    loading.value=false
    return
  }
  try{
    if(!controller){
      loading.value=true
      const {mountCharts}=await import('../charts/paintInsights.js')
      if(mine!==revision) return
      controller=mountCharts(lineBox.value,ringBox.value,select)
    }
    controller.draw(stats.value,selected.value)
    failed.value=false
  }catch{
    if(mine!==revision) return
    dispose()
    failed.value=true
    if(numbers.value) numbers.value.open=true
  }finally{if(mine===revision)loading.value=false}
}
watch([stats,selected,lineBox,ringBox],redraw,{flush:'post'})
onBeforeUnmount(()=>{revision++;dispose()})
</script>

<template>
  <section class="insights" aria-label="对话分析" :aria-busy="busy||loading">
    <div class="options">
      <div class="range">
        <h2>对话分析</h2>
        <span v-if="stats">{{ stats.start }} 至 {{ stats.end }} · {{ zone==='UTC'?'UTC':'北京时间' }}</span>
      </div>
      <div class="controls">
        <button v-if="showEnd" class="plain" @click="last=!last">{{ last?'截至今天':'截至最新记录' }}</button>
        <div class="periods" role="group" aria-label="统计天数">
          <button v-for="n in spans" :key="n" :aria-pressed="days===n" @click="days=n">{{ n }} 天</button>
        </div>
      </div>
    </div>
    <div v-if="!stats" class="empty" role="status">{{ busy?'正在读取协作记录…':'未能读取协作记录，请点击页面上方的刷新按钮。' }}</div>
    <template v-else>
      <p v-if="stats.capped" class="note">已达到 100 条读取上限，最早一天可能仅含部分记录。未覆盖日期以「—」标示。</p>
      <p v-if="stats.invalid" class="note">有 {{ stats.invalid }} 条记录的时间无法识别，已排除。</p>
      <div v-if="!stats.total" class="empty" role="status">
        {{ stats.invalid&& !stats.latest?'暂无可用的日期数据。':'所选时段暂无协作记录。' }}
        <button v-if="showEnd&&!last" class="plain" @click="last=true">查看 {{ stats.latest }} 及此前的记录</button>
      </div>
      <template v-else>
        <p v-if="failed" class="note" role="alert">图表未能加载，可查看下方每日明细。<button class="plain" @click="redraw">重试</button></p>
        <div class="figures" :class="{unavailable:failed}">
          <section class="panel">
            <div class="charthead">
              <h3>每日对话量</h3>
              <button v-if="selected" class="plain" @click="selected=''">查看全部</button>
            </div>
            <div class="series" aria-live="polite">
              <i :style="{background:tally?.color||'#2865BA'}"></i>{{ selected||'全部类型' }}
              <strong>{{ tally?.n??stats.total }} 轮</strong>
            </div>
            <div ref="lineBox" class="graph" role="img" :aria-label="(selected||'全部类型')+'每日趋势，详细数值见下方表格'"></div>
          </section>
          <section class="panel">
            <div class="charthead"><h3>对话意图分布</h3></div>
            <div class="series">点击类别查看每日趋势，再次点击取消筛选</div>
            <div class="mix">
              <div class="pie">
                <div ref="ringBox" class="graph" aria-hidden="true"></div>
                <div class="center"><strong>{{ stats.total }}</strong>总轮次</div>
              </div>
              <div class="key" role="group" aria-label="按意图筛选每日对话量">
                <button v-for="x in stats.shares.filter(p=>p.n||p.name!=='其他')" :key="x.name" :disabled="!x.n"
                  :aria-pressed="selected===x.name" @click="select(x.name)">
                  <i :style="{background:x.color}"></i><span>{{ x.name }}</span><b>{{ x.n }}</b><span>{{ x.percent }}</span>
                </button>
              </div>
            </div>
          </section>
        </div>
        <details ref="numbers">
          <summary>每日明细<span>每条协作记录计一轮，最多读取最近 100 条</span></summary>
          <div class="scroll" tabindex="0" role="region" aria-label="各类对话轮次，窄屏可左右滑动">
            <table aria-label="按日期和意图统计的全部对话轮次">
              <thead><tr><th>日期</th><th>总轮次</th><th v-for="x in stats.shares" :key="x.name">{{ x.name }}</th></tr></thead>
              <tbody>
                <tr v-for="d in stats.days" :key="d.date"><th scope="row">{{ d.date }}</th><td>{{ d.n??'—' }}</td>
                  <td v-for="(n,i) in d.amounts" :key="i">{{ n??'—' }}</td>
                </tr>
              </tbody>
              <tfoot><tr><th scope="row">合计</th><td>{{ stats.total }}</td><td v-for="x in stats.shares" :key="x.name">{{ x.n }}</td></tr></tfoot>
            </table>
          </div>
        </details>
        <RiskOverview :traces="traces" :period="stats" :zone="zone"
          @range="days=$event" @inspect="emit('inspect',$event)" />
      </template>
    </template>
  </section>
</template>

<style scoped>
.insights{margin-bottom:var(--gap);font-variant-numeric:tabular-nums;color:var(--text)}
.options,.range,.controls,.charthead,.series,.periods{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.options,.charthead{justify-content:space-between}
.options{margin-bottom:14px;gap:10px}
.range{column-gap:16px;row-gap:3px}
.range span,.series,.center,summary span{font-size:13px;color:var(--hint)}
h2,h3{margin:0;line-height:1.4;font-weight:650}
h2{font-size:19px}
h3{font-size:17px}
button{color:inherit;font:inherit;cursor:pointer;border:none;background:transparent;border-radius:9px;min-height:36px;padding:0 10px}
button:focus-visible,summary:focus-visible,.scroll:focus-visible{outline:3px solid #3877cd;outline-offset:-2px}
.plain,summary{color:var(--blue);font-size:13px;cursor:pointer;font-weight:600}
.plain:hover{text-decoration:underline}
.controls{justify-content:flex-end;gap:5px}
.periods{background:white;border:1px solid var(--line);padding:3px;gap:3px;border-radius:12px;color:var(--hint);font-size:13px}
.periods button{min-width:56px;min-height:32px}
.periods button[aria-pressed=true]{color:#fff;background:var(--blue);font-weight:600}
.periods button[aria-pressed=false]:hover,.key button:enabled:hover,.key button[aria-pressed=true]{color:var(--blue);background:var(--soft)}
.figures{display:grid;grid-template-columns:minmax(0,1.32fr) minmax(395px,1fr);gap:var(--gap)}
.panel,.empty,.scroll{background:white;border-radius:19px;border:1px solid var(--line);box-shadow:0 4px 14px #21477504;min-width:0}
.panel{padding:17px var(--pad) 11px;container-type:inline-size}
.charthead{min-height:36px}
.series{gap:8px;min-height:24px;margin-bottom:4px}
.series strong{font-weight:600;color:var(--text)}
i{display:inline-block;height:9px;width:9px;border-radius:50%}
.series i{width:17px;height:3px;border-radius:3px}
.graph{width:100%;height:202px;min-width:0}
.mix{display:grid;grid-template-columns:minmax(128px,1fr) minmax(166px,1.06fr);gap:8px;align-items:center}
.pie{min-width:0;position:relative}
.center{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;pointer-events:none;font-size:12px}
.center strong{color:var(--text);font-size:25px;line-height:1.2;font-weight:650}
.key button{display:grid;width:100%;min-height:44px;grid-template-columns:9px 1fr 26px 48px;gap:5px;align-items:center;padding:0 5px;text-align:left;font-size:13px}
.key button:disabled{cursor:default;color:var(--hint)}
.key button span:last-child,.key b{text-align:right}
.key button span:last-child{font-size:12px;color:var(--hint)}
.empty{text-align:center;color:var(--hint);padding:26px}
.note{background:#fff5df;color:#704614;border-radius:12px;padding:10px 14px;margin:0 0 12px}
.unavailable{height:0;overflow:hidden;visibility:hidden}
summary{line-height:1.7;padding:11px 2px 0}
summary span{font-weight:400;margin-left:14px}
.scroll{overflow:auto;max-height:340px;margin-top:10px}
table{width:100%;font-size:13px;white-space:nowrap;border-spacing:0}
th,td{padding:8px 14px;text-align:right;border-bottom:1px solid var(--line)}
th:first-child{text-align:left}
thead,tfoot{background:var(--soft);position:sticky;top:0;color:var(--blue)}
tfoot{top:auto;bottom:0;font-weight:600}
tbody th{font-weight:400}
@media(max-width:1130px){.figures{grid-template-columns:minmax(0,1fr)}}
@media(max-width:600px){
  .range,.controls{width:100%;justify-content:space-between}
  .periods{flex:1;flex-wrap:nowrap}
  .periods button{flex:1;min-width:44px;padding:0 3px;min-height:38px}
  .panel{padding:13px 14px}
  summary span{display:block;margin:3px 0 0;font-size:12px}
  .series,.range span{font-size:12px}
}
@container (max-width:332px){
  .mix{grid-template-columns:minmax(0,1fr);gap:0}
  .pie .graph{height:164px}
  .key button{padding:0 12px;gap:10px}
}
</style>
