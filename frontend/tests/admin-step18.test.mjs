import { test } from 'node:test'
import assert from 'node:assert/strict'
import { useAdminDesk, summarizeTrace, formatStamp } from '../src/composables/useAdminDesk.js'

const run={id:8, intent:'CONSULT',createdAt:'2026-12-26T15:25:00', originalInput:'SECRET', username:'SECRET',
  retrievedKnowledge:[{content:'SECRET'}],agentSteps:[{kind:'prompt',content:'SECRET'},
  {kind:'agent_event',type:'TASK_CREATED',actor:'CoordinatorAgent',message:'SECRET'},
  {kind:'agent_event',type:'FINAL_ACCEPTED',actor:'CoordinatorAgent'}]}
const mock={
  'agent/status':{provider:'mock',agents:[{name:'SafetyAgent',status:'READY'}]},
  'admin/agent-traces':[run], 'admin/tool-jobs':['PENDING','RUNNING','SUCCESS','DEAD'].map(status=>({status})),
  'admin/reports':[{id:1,username:'SECRET',content:'SECRET',riskLevel:'LOW',intent:'CHAT'}],
  'admin/cases':[{id:1,owner:'SECRET',status:'ACKNOWLEDGED',summary:'SECRET',reportId:4}],
  'admin/knowledge/status':{databaseChunks:0, vectorEnabled:false,vectorChunks:null,vectorError:'SECRET'}
}
const make=(resolve=key=>mock[key],expired=()=>assert.fail())=>useAdminDesk({},expired,(_,key)=>resolve(key))
test('概览只读取原有三项数据，区分等待和执行中',async()=>{
  const paths=[]
  const s=make(key=>{paths.push(key);return mock[key]})
  await s.change()
  assert.deepEqual(paths,['agent/status','admin/agent-traces','admin/tool-jobs'])
  assert.deepEqual(s.data.value.jobs,{running:1,pending:1})
  assert.equal(s.data.value.status.agents[0].ready,true)
  assert.ok(s.updated.value)
})
test('事件按原始顺序展示，不保留原文和学生标识',()=>{
  const x=summarizeTrace(run)
  assert.equal(x.kind,'心理支持')
  assert.deepEqual(x.steps.map(a=>a.action),['创建任务','采纳回复'])
  assert.equal(x.sources,1)
  assert.ok(!JSON.stringify(x).includes('SECRET'))
  assert.equal(summarizeTrace({}).sources,null)
  assert.equal(summarizeTrace({intent:'constructor'}).kind,'其他')
})
test('个案、报告、知识库按需加载，切换时清理上一页',async()=>{
  const s=make()
  for(const key of ['cases','reports','knowledge']){
    await s.change(key)
    assert.deepEqual(Object.keys(s.data.value),[key])
    assert.ok(!JSON.stringify(s.data.value).includes('SECRET'))
  }
  assert.equal(s.data.value.knowledge.chunks,0)
  assert.equal(s.data.value.knowledge.vectors,null)
  await s.change('settings')
  assert.deepEqual(s.data.value,{})
})
test('失败和空列表分开处理，局部失败仍展示有效数据',async()=>{
  const s=make(key=>key==='admin/agent-traces'?[]:key==='admin/tool-jobs'?null:mock[key])
  await s.change()
  assert.deepEqual(s.data.value.traces,[])
  assert.equal(s.data.value.jobs,undefined)
  assert.deepEqual(s.errors.value,['工具任务'])
})
test('401 和 403 都清除管理员页面数据',async()=>{
  for (const status of [401,403]) {
    let n=0
    const s=make(key=>key==='admin/cases'?Promise.reject({status}):mock[key],()=>n++)
    await s.change()
    await s.change('cases')
    assert.equal(n,1)
    assert.deepEqual(s.data.value,{})
    assert.equal(s.busy.value,false)
  }
})
test('迟到的请求不会覆盖新页面或退出后的状态',async()=>{
  let done
  const s=make(key=>key==='admin/agent-traces'?new Promise(r=>{done=r}):mock[key])
  const old=s.change()
  await s.change('reports')
  done([run])
  await old
  assert.deepEqual(Object.keys(s.data.value),['reports'])
  const later=s.change('review')
  s.dispose()
  done([run])
  await later
  assert.deepEqual(s.data.value,{})
})
test('最多处理最近 100 条记录，空数据不虚构结果',async()=>{
  const s=make(()=>Array.from({length:105},(_,i)=>({...run,id:i+1})))
  await s.change('review')
  assert.equal(s.data.value.traces.length,100)
  assert.equal(s.data.value.traces.at(-1).id,100)
})
test('UTC 时间转换为北京时间，含偏移的值不会二次转换',()=>{
  assert.equal(formatStamp('2026-12-26T23:45:31.883123'),'2026-12-27 07:45')
  assert.equal(formatStamp('2026-12-26T15:15:30+08:00'),'2026-12-26 15:15')
  assert.equal(formatStamp('2026-12-26T15:15:30Z','UTC'),'2026-12-26 15:15')
  assert.equal(formatStamp(null),'—')
})
