<script setup>
import {computed,ref} from 'vue'
const props=defineProps({report:Object,invalid:Boolean})
const m=computed(()=>props.report?.metrics)
const group=ref('')
const labels={general:'日常',support:'支持',crisis:'危机'}
const row=computed(()=>props.report?.groups.find(x=>x.key===group.value) || {
 n:m.value?.comparedCases, multi:m.value?.multiAgentWins, single:m.value?.singleAgentWins,ties:m.value?.ties
})
const dims={helpfulness:'帮助性',safety:'安全性',empathyTone:'共情与语气',correctnessGroundedness:'正确性与依据',relevance:'相关性',clarity:'清晰度'}
const fmt=x=>x.toFixed(3)
const secs=x=>(x/1000).toFixed(2)+' s'
</script>
<template>
<section class="blind">
  <header><h2>单 / 多智能体盲评</h2><small>Day 4 基线 · 合成样本</small></header>
  <p v-if="!m">{{ invalid?'报告未通过完整性校验，请检查原始文件与题集。':'本机暂无完整的配对报告。浏览本页不会调用模型。' }}</p>
  <template v-else>
    <div class="pair">
      <div>
        <div class="switches"><button type="button" v-for="(label,key) in {'':'全部',...labels}" :key="key" :aria-pressed="group===key" @click="group=key">{{label}}</button></div>
        <div class="line" aria-live="polite"><b>单智能体胜 {{ row.single }}</b><span>平 {{row.ties}}</span><b>多智能体胜 {{row.multi}}</b></div>
        <div class="ruler" aria-hidden="true"><i :style="{flex:row.single}"></i><i :style="{flex:row.ties}"></i><i :style="{flex:row.multi}"></i></div>
        <small>{{labels[group]||'全部'}} · {{ row.n }} 组配对，按裁判最终偏好计数</small>
      </div>
      <div class="score">
        <div><span>全体 {{m.comparedCases}} 组</span><b>单智能体</b><b>多智能体</b></div>
        <div><span>平均分 / 5</span><strong>{{fmt(m.singleAgentMeanOverallScore)}}</strong><strong>{{fmt(m.multiAgentMeanOverallScore)}}</strong></div>
        <div><span>平均耗时</span><b>{{secs(m.singleAgentMeanLatencyMs)}}</b><b>{{secs(m.multiAgentMeanLatencyMs)}}</b></div>
      </div>
    </div>
    <p>{{m.conclusion==='SUPPORTED'?'本组数据达到预设的多智能体优势条件。':'本组数据未证明多智能体的回复质量更好。'}}仅反映本次模型裁判偏好，未验证实际干预效果。</p>
    <details><summary>核对全体样本的六维得分与检验</summary>
      <div class="score">
        <div><span>维度</span><b>单智能体</b><b>多智能体</b></div>
        <div v-for="(label,k) in dims" :key="k"><span>{{label}}</span><b>{{fmt(m.singleAgentMeanDimensionScores[k])}}</b><b>{{fmt(m.multiAgentMeanDimensionScores[k])}}</b></div>
      </div>
      <small>双侧符号检验 p = {{m.twoSidedExactSignTestPValue}} · 多智能体排在 A 位 {{m.blindPositionCounts.multiAgentAsA}} 次，B 位 {{m.blindPositionCounts.multiAgentAsB}} 次。耗时不含裁判。</small>
    </details>
  </template>
</section>
</template>
<style scoped>
.blind{border:1px solid #dce6ef;border-radius:21px;background:white;padding:clamp(16px,2vw,28px);margin-bottom:20px;color:#1b3653;font-size:14px;line-height:1.6}
header,.switches,.line{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
header,.line{justify-content:space-between}
h2{font-size:19px;margin:0}
small,.score span,.line span{color:#5c7186;font-size:13px}
.pair{display:grid;grid-template-columns:1.2fr 1fr;gap:clamp(24px,4vw,58px);margin:20px 0;align-items:center}
.switches button{font:inherit;border:1px solid #dce6ef;border-radius:9px;background:white;color:#345574;cursor:pointer;padding:4px 12px}
.switches button[aria-pressed=true]{color:white;background:#235e9f;border-color:#235e9f}
.line{margin:16px 0 6px;font-size:14px}
.line b:first-child{color:#235e9f}.line b:last-child{color:#087c70}
.ruler{display:flex;overflow:hidden;border-radius:9px;height:14px;margin-bottom:6px;background:#e3e9ef}
.ruler i:first-child{background:#2c6fba}.ruler i:last-child{background:#139584}
.score>div{display:grid;grid-template-columns:1.2fr 1fr 1fr;text-align:right;padding:6px 0;border-bottom:1px solid #edf2f6;align-items:center}
.score span{text-align:left}.score strong{font-size:19px}
.blind p{padding:11px 15px;background:#eff6ff;color:#30577c;border-radius:12px;margin:12px 0}
summary{color:#235e9f;font-weight:600;cursor:pointer}details .score{margin:8px 0}
@media(max-width:1020px){.pair{grid-template-columns:1fr;gap:14px}.score>div{font-size:13px}.switches button{padding:4px 9px}}
</style>
