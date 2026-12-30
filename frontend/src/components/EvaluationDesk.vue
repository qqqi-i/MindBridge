<script setup>
import {computed,ref,watch} from 'vue'
import {DataAnalysis,Reading} from '@element-plus/icons-vue'
import {formatStamp} from '../composables/useAdminDesk.js'

const props=defineProps({bench:Object,busy:Boolean,zone:String})
const report=computed(()=>props.bench?.offline)
const mode=ref('mock'),group=ref('original'),method=ref('bm25')
const level=['低','中','高'],name={LOW:'低',MEDIUM:'中',HIGH:'高'}
const current=computed(()=>mode.value==='live'?props.bench?.live:report.value?.[mode.value])
const result=computed(()=>report.value?.[group.value])
const line=computed(()=>result.value?.methods.find(x=>x.mode===method.value))
const keys=[['accuracy','准确率'],['macroF1','宏平均 F1'],['highRiskRecall','高风险召回率'],['highRiskFalsePositiveRate','高风险误报率']]
const names={bm25:'BM25',vector:'LSA 向量',fusion:'混合检索',rerank:'混合 + 重排',bm25_rank:'BM25 + 重排'}
const pct=n=>Number.isFinite(n)?(n*100).toFixed(1).replace(/\.0$/,'')+'%':'—'
const ms=n=>Number.isFinite(n)?n.toFixed(2):'—'
const delta=(k,v)=>{
  const d=100*(v-report.value.baseline[k])
  return (d>0?'+':'')+d.toFixed(1)+' 个百分点'
}
watch(()=>props.bench?.live,x=>{if(!x && mode.value==='live')mode.value='mock'})
</script>
<template>
  <div class="evaluation">
    <section class="box" v-if="!report" role="status">
      <h2>离线评测</h2>
      <p>{{busy?'读取评测结果中…':!bench?'未能读取评测，请核对后端版本。':'尚无可用报告。请运行 evaluate_offline.cmd 后刷新。'}}</p>
    </section>
    <template v-else>
      <section class="box">
        <header>
          <div><h2><DataAnalysis/>风险识别对照</h2>
            <p>{{current?.total}} 条合成样本 · {{formatStamp(mode==='live'?bench.live?.createdAt:report.createdAt,zone)}} {{zone==='UTC'?'UTC':'北京时间'}}</p>
          </div>
          <div class="switch">
            <button v-for="(v,k) in {baseline:'原版 Mock',mock:'优化后 Mock',live:'DeepSeek'}" :key="k"
                    :disabled="k==='live'&&!bench.live" :aria-pressed="k===mode" @click="mode=k">{{v}}</button>
          </div>
        </header>
        <template v-if="current">
          <div class="scores">
            <div v-for="([k,title]) in keys" :key="k">
              <span>{{title}}</span><strong>{{pct(current[k])}}</strong>
              <small v-if="mode==='baseline'">原版参考值</small>
              <small v-else :class="(current[k]-report.baseline[k])*(k==='highRiskFalsePositiveRate'?-1:1)>=0?'good':'miss'">{{delta(k,current[k])}}</small>
            </div>
          </div>
          <div class="split">
            <div>
              <h3>分类结果 <small>行是样本标注，列是系统预测</small></h3>
              <table class="matrix"><thead><tr><th>标注 / 预测</th><th v-for="l in level" :key="l">{{l}}</th></tr></thead>
                <tbody><tr v-for="(row,i) in current.matrix" :key="i">
                  <th>{{level[i]}}</th>
                  <td v-for="(n,j) in row" :key="j" :class="i===j?'correct':n?'wrong':''">{{n}}</td>
                </tr></tbody>
              </table>
            </div>
            <div>
              <h3>错例复核 <small>共 {{current.mistakes.length}} 条</small></h3>
              <div class="mistakes">
                <div v-for="x in current.mistakes" :key="x.id"><b>{{x.id}}</b><span>标注{{name[x.actual]}}风险</span><span>→</span><span class="miss">预测{{name[x.predicted]}}风险</span></div>
                <p v-if="!current.mistakes.length">本次评测没有错例。</p>
              </div>
              <p v-if="mode==='baseline'">按第 24 步规则重放，作为对照基准。</p>
              <p v-else>{{mode==='live'?bench.live.model:'本地规则与模拟回复'}} · 平均 {{ms(current.ms)}} ms<span v-if="mode==='live'"> · 请求 {{current.calls}} 次 · 回退 {{current.fallback}} 次</span></p>
              <p>{{mode==='baseline'?'':'与原版 Mock 比较。'}}样本用于开发调试，仅供人工复核。</p>
            </div>
          </div>
        </template>
        <p v-if="!bench.live" class="hint">{{bench.issues?.includes('live')?'实测报告读取失败。':'尚未导入 DeepSeek 实测结果。'}}运行 evaluate_deepseek.cmd 后刷新，可查看同一组样本的结果。</p>
      </section>
      <section class="box">
        <header>
          <div><h2><Reading/>知识检索对照</h2><p>本地知识库 · {{report.documents}} 份文档 · {{report.dimensions}} 维 LSA 向量 · 每题取前 4 个片段</p></div>
          <div class="switch">
            <button :aria-pressed="group==='original'" @click="group='original'">单来源 {{report.original.total}} 题</button>
            <button :aria-pressed="group==='extra'" @click="group='extra'">双来源 {{report.extra.total}} 题</button>
          </div>
        </header>
        <div class="overflow">
          <table class="rag">
            <thead><tr><th>检索方式</th><th>Hit@4</th><th>Recall@4</th><th>MRR@4</th><th>NDCG@4</th><th>均值 ms</th><th>P95 ms</th></tr></thead>
            <tbody><tr v-for="m in result.methods" :key="m.mode" :class="{chosen:method===m.mode}" @click="method=m.mode">
              <th><button :aria-pressed="method===m.mode">{{names[m.mode]}}</button></th>
              <td>{{pct(m.hit)}}</td><td><i :style="{width:pct(m.recall)}"></i>{{pct(m.recall)}}</td>
              <td>{{m.mrr.toFixed(3)}}</td><td>{{m.ndcg.toFixed(3)}}</td><td>{{ms(m.ms)}}</td><td>{{ms(m.p95)}}</td>
            </tr></tbody>
          </table>
        </div>
        <p class="hint" aria-live="polite">{{names[method]}} · {{line.misses.length?'未找全来源的题号 '+line.misses.join('、'):'所有题目都找到了全部标注来源。'}}</p>
        <p>点击表格行可核对错例。命中任一标注来源计一次 Hit，Recall 按找回的不同标注来源比例计算。重复来源只计首次。计时不含建库与生成回复。</p>
      </section>
    </template>
  </div>
</template>
<style scoped>
.evaluation{margin-bottom:var(--gap);display:grid;grid-template-columns:minmax(0,1fr);gap:var(--gap)}
.box{border:1px solid var(--line);background:white;border-radius:18px;padding:var(--pad);min-width:0;container-type:inline-size}
header,h2,h3,.switch,.mistakes div{display:flex;align-items:center;gap:10px}
header{justify-content:space-between;flex-wrap:wrap;align-items:flex-start;margin-bottom:18px}
h2,h3{font-size:18px;margin:0}h2 svg{width:22px;color:var(--blue)}h3{font-size:15px;margin-bottom:10px;flex-wrap:wrap}
p,small{font-size:13px;color:var(--hint);font-weight:400;margin:5px 0 0;line-height:1.65;overflow-wrap:anywhere}
.switch{gap:3px;padding:4px;border-radius:12px;background:var(--sky);flex-wrap:wrap}
button{font:inherit;color:inherit;cursor:pointer}
button:focus-visible{outline:2px solid var(--blue)}
.switch button{min-height:35px;font-size:13px;border-radius:9px;padding:5px 12px}
.switch button[aria-pressed=true]{background:var(--blue);color:white}
button:disabled{opacity:.55;cursor:default}
.scores{display:grid;gap:12px;grid-template-columns:repeat(4,1fr);margin-bottom:22px}
.scores div{border-radius:14px;background:#f4f8fc;padding:16px;color:var(--hint)}
.scores div:nth-child(3){background:#e8f7f3}
strong{display:block;line-height:1.5;color:var(--text);font-size:27px}
.good{color:#127465}.miss,.wrong{color:#ae463b}
.split{display:grid;gap:30px;grid-template-columns:1fr 1fr}
table{width:100%;text-align:center;border-spacing:0;font-size:14px}th{font-weight:550}
.matrix{border-spacing:4px;table-layout:fixed;margin:-4px}.matrix td,.matrix th{border-radius:7px;padding:7px 1px;background:#f5f8fc}
.matrix th{font-size:12px;color:var(--hint)}.matrix th:first-child{width:30%}
.matrix .correct{background:#d9f2eb;color:#116c5f;font-weight:650}.matrix .wrong{background:#fff0e9;font-weight:650}
.mistakes{max-height:124px;overflow:auto;margin-bottom:10px}
.mistakes div{justify-content:space-between;font-size:13px;min-height:38px;border-bottom:1px solid var(--line);gap:5px}
.hint{padding:11px 14px;border-radius:10px;margin-top:18px;background:#f0f6ff;color:#295781}
.overflow{overflow:auto}.rag{min-width:675px;white-space:nowrap}
.rag td,.rag th{border-bottom:1px solid var(--line);padding:10px 8px;position:relative}
.rag th:first-child{text-align:left;padding-left:13px}
.rag thead{background:var(--sky);color:var(--hint);font-size:13px}
.rag tbody tr{cursor:pointer}.rag .chosen,.rag tbody tr:hover{background:#ecf5ff;color:var(--blue)}
.rag button{min-height:23px}.rag i{position:absolute;bottom:2px;left:0;height:3px;border-radius:4px;background:#23947f;transform:scaleX(.8);transform-origin:left}
@container(max-width:690px){.scores{grid-template-columns:repeat(2,1fr);gap:8px}.scores div{padding:10px}.scores small{font-size:11px}.split{grid-template-columns:1fr;gap:19px}.switch button{font-size:12px;padding-inline:6px}strong{font-size:23px}.rag th:first-child{background:white;position:sticky;left:0;z-index:1;box-shadow:2px 0 5px #172e4808}.rag .chosen th:first-child{background:#ecf5ff}}
</style>
