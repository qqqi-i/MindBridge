import { ref } from 'vue'
import { projectAudit, projectPolicies } from '../charts/audits.js'
import { projectJob, projectLetter } from '../charts/toolQueue.js'
import { projectKnowledge } from '../charts/retrieval.js'
import { agentLabels,projectEvents } from '../charts/collaboration.js'
import { gradeOf } from '../charts/risk.js'
import { load } from '../api/xinyu.js'

export const sections = [
  ['home', '数据概览'], ['cases', '个案管理'], ['reports', '咨询报告'],
  ['knowledge', '知识库'], ['agents', '智能体监控'], ['tools', '工具任务'], ['audit', '权限与审计'], ['review', '评测中心'], ['settings', '系统设置']
]
export const intents = { CHAT:'日常交流', CONSULT:'心理支持', RISK:'风险关注' }
const levels = { LOW:'低', MEDIUM:'中', HIGH:'高' }
const stages = { OPEN:'待处理', ALERT_SENT:'已记录提醒', ACKNOWLEDGED:'已接手', CLOSED:'已结案' }
const text = v => typeof v === 'string' ? v : ''
const id = x => Number.isSafeInteger(x) && x > 0 ? x : null
const count = x => Number.isSafeInteger(x) && x >= 0 ? x : null
const flag = x => typeof x === 'boolean' ? x : null
function rows(value) {
  if (!Array.isArray(value) || value.some(x => !x || typeof x !== 'object' || Array.isArray(x))) {
    throw new TypeError('列表格式不符')
  }
  return value.slice(0, 100)
}
function label(map, x, other='未知') {
  return typeof x === 'string' && Object.hasOwn(map,x) ? map[x] : other
}

// 项目旧版 Python 服务的无时区时间为 UTC。已有偏移量的时间不再追加 Z。
export function formatStamp(value, zone='Asia/Shanghai', short=false) {
  const raw = text(value).trim()
  if (!/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d/.test(raw)) return '—'
  const time = new Date(/(Z|[+-]\d\d:?\d\d)$/i.test(raw) ? raw : raw + 'Z')
  if (!Number.isFinite(time.valueOf())) return '—'
  const out = time.toLocaleString('sv-SE', { timeZone:zone, year:'numeric', month:'2-digit',
    day:'2-digit', hour:'2-digit', minute:'2-digit', hourCycle:'h23' })
  return short ? out.slice(5) : out
}

// 管理界面只把摘要放入 Vue 状态，不缓存原文、账号、会话标识或评估内容。
export function summarizeTrace(row) {
  const steps=projectEvents(row.agentSteps)
  const evidence=projectKnowledge(row.retrievedKnowledge)
  return {
    id:id(row.id), created:text(row.createdAt),
    kind:label(intents,row.intent,'其他'), risk:gradeOf(row.riskLevel).key,
    sources:evidence?.length ?? null, evidence,
    steps
  }
}
function checkIds(data) {
  const result = rows(data)
  if (result.some(x=>!id(x.id))) throw new TypeError('缺少编号')
  return result
}
const sources = {
  status:['agent/status','智能体状态',data=>{
    const agents=rows(data.agents).map(a=>({
      label:label(agentLabels,a.name,'未识别智能体'),
      name:Object.hasOwn(agentLabels,a.name) ? a.name : 'Agent',
      ready:a.status==='READY'
    }))
    return { agents, provider:text(data.provider), model:text(data.model) }
  }],
  traces:['admin/agent-traces','协作记录',data=>checkIds(data).map(summarizeTrace)],
  bench:['admin/day4-evaluation','评测报告',value=>{
    if(!value || !Array.isArray(value.issues)) throw new Error('评测数据格式不正确')
    return {offline:value.offline??null,live:value.live??null,issues:value.issues,...(value.comparison?{comparison:value.comparison}:{})}
  }],
  policies:['admin/tool-policies','工具权限策略',projectPolicies],
  audits:['admin/tool-audits','工具审计记录',data=>checkIds(data).map(projectAudit)],
  queue:['admin/tool-jobs','任务队列',data=>checkIds(data).map(projectJob)],
  letters:['admin/dead-letters','死信记录',data=>checkIds(data).map(projectLetter)],
  jobs:['admin/tool-jobs','工具任务',data=>{
    const items=rows(data)
    if (items.some(x=>!text(x.status))) throw new TypeError('缺少任务状态')
    return { pending:items.filter(x=>x.status==='PENDING').length,
      running:items.filter(x=>x.status==='RUNNING').length }
  }],
  cases:['admin/cases','个案列表',data=>checkIds(data).map(x=>({
    id:x.id, report:id(x.reportId), level:label(levels,x.riskLevel), created:text(x.updatedAt),
    status:label(stages,x.status)
  }))],
  reports:['admin/reports','咨询报告',data=>checkIds(data).map(x=>({
    id:x.id, kind:label(intents,x.intent,'其他'), level:label(levels,x.riskLevel),
    created:text(x.createdAt)
  }))],
  knowledge:['admin/knowledge/status','知识库状态',data=>{
    if (count(data?.databaseChunks)===null) throw new TypeError('缺少知识片段数')
    return { chunks:data.databaseChunks, enabled:flag(data.vectorEnabled),
      available:flag(data.vectorAvailable), vectors:count(data.vectorChunks),
      rerank:flag(data.rerankEnabled), candidates:count(data.candidateK) }
  }]
}
const needs = {
  home:['status','traces','jobs'], agents:['status','traces'], cases:['cases'],
  tools:['queue','letters'], audit:['policies','audits'], reports:['reports'], knowledge:['knowledge'], review:['traces','bench'], settings:[]
}

export function useAdminDesk(auth, expired, get=load) {
  const tab=ref('home'), busy=ref(false), data=ref({}), errors=ref([]), updated=ref('')
  let seq=0
  function dispose() {
    seq++
    busy.value=false
    data.value={}
    errors.value=[]
    updated.value=''
  }
  async function change(key=tab.value, {withRetrieval=false}={}) {
    if (!Object.hasOwn(needs,key)) return
    if (busy.value && key===tab.value) return
    const ticket=++seq
    if (tab.value!==key) data.value={}
    tab.value=key
    errors.value=[]
    updated.value=''
    const requested=key==='knowledge' && withRetrieval ? ['knowledge','traces'] : needs[key]
    busy.value=requested.length>0
    if (!busy.value) return
    const results=await Promise.allSettled(requested.map(async item=>{
      const [path,,project]=sources[item]
      return project(await get(auth,path))
    }))
    if (ticket!==seq) return
    if (results.some(r=>[401,403].includes(r.reason?.status))) {
      dispose()
      expired()
      return
    }
    const next={}
    results.forEach((r,i)=>{
      const name=requested[i]
      if (r.status==='fulfilled') next[name]=r.value
      else errors.value.push(sources[name][1])
    })
    data.value=next
    if (Object.keys(next).length) updated.value=new Date().toISOString()
    busy.value=false
  }
  return { tab, busy, data, errors, updated, change, dispose }
}
