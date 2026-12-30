import {test} from 'node:test'
import assert from 'node:assert/strict'
import {useAdminDesk,sections} from '../src/composables/useAdminDesk.js'
import {projectPolicies,projectAudit,countAudits,selectAudits} from '../src/charts/audits.js'

const policy={name:'ALERT_SEND',allowedRisks:['HIGH'],requiresReport:true}
const config={queueEnabled:false,policies:[policy]}
const row={id:197,jobId:47,reportId:51,toolName:'ALERT_SEND',policy:'ALERT_SEND',allowed:false,
  status:'BLOCKED',reason:'SECRET',createdAt:'2026-12-27T10:12:00Z',updatedAt:'2026-12-27T10:12:02Z',
  payload:{riskLevel:'LOW',attempts:0,policy:{name:'ALERT_SEND',allowed_risks:['HIGH'],description:'SECRET'},text:'SECRET'}}
const records=[row,{...row,id:196,jobId:46,reportId:50,allowed:true,status:'SUCCESS'},
  {...row,id:195,jobId:46,reportId:50,allowed:true,status:'FAILED'},
  {...row,id:194,jobId:45,reportId:49,toolName:'EXCEL_REPORT',allowed:true,status:'AUTHORIZED'}].map(projectAudit)
const desk=(get,expired=assert.fail)=>useAdminDesk({},expired,(_,path)=>get(path))

test('只读取服务端策略，关闭、未知和禁止分别显示',()=>{
  assert.deepEqual(projectPolicies(config),{enabled:false,policies:[{type:'ALERT_SEND',allowed:['HIGH'],requiresReport:true}]})
  assert.equal(projectPolicies({policies:[]}).enabled,null)
  for(const item of [{name:'constructor'},{allowedRisks:['UNKNOWN']},{requiresReport:'false'}])
    assert.throws(()=>projectPolicies({policies:[{...policy,...item}]}))
  assert.throws(()=>projectPolicies({policies:[policy,policy]}))
})
test('审计摘要仅保留受限字段，未知工具和异常信息不透传',()=>{
  const extra=projectAudit({...row,toolName:'SECRET',policy:'unknown',updatedAt:'SECRET',jobId:'SECRET',payload:{attempts:'SECRET'}})
  assert.doesNotMatch(JSON.stringify([...records,extra]),/SECRET/)
  assert.equal(extra.type,'OTHER')
  assert.match(extra.note,/未登记/)
  assert.equal(records[0].attempts,0)
  assert.match(records[0].note,/范围/)
  assert.deepEqual(records[0].snapshot,['HIGH'])
  assert.equal(records[3].snapshot,null)
})
test('拦截、授权和失败分开统计，计数允许重叠',()=>{
  assert.deepEqual(countAudits(records),{all:4,block:1,allow:3,fail:1})
  assert.deepEqual(selectAudits(records,{mode:'block'}),[records[0]])
  assert.deepEqual(selectAudits(records,{mode:'fail'}),[records[2]])
  assert.match(records[1].note,/实际送达/)
  assert.match(records[2].note,/策略已允许/)
  assert.match(records[3].note,/尚无最终/)
})
test('组合筛选按编号精确匹配，保留同一任务各次尝试',()=>{
  assert.deepEqual(selectAudits(records,{kind:'ALERT_SEND',query:' #46 '}),records.slice(1,3))
  assert.deepEqual(selectAudits(records,{query:'50',mode:'fail'}),[records[2]])
  assert.deepEqual(selectAudits(records,{query:'197'}),[records[0]])
  assert.deepEqual(selectAudits(records,{query:'19'}),[])
})
test('未知状态、冲突的结果及缺失标记均不误报成功',()=>{
  for(const fields of [{allowed:null},{allowed:'false'},{status:'SUCCESS'},{status:'constructor'},{allowed:true,status:'BLOCKED'}])
    assert.equal(projectAudit({...row,...fields}).status,'OTHER')
  assert.match(projectAudit({...row,allowed:true,status:'INTERRUPTED'}).note,/重启/)
  assert.equal(projectAudit({...row,payload:{riskLevel:'other'}}).risk,null)
})
test('权限与审计仅请求两项资源，策略出错仍可查看历史',async()=>{
  assert.equal(sections.filter(([k])=>k==='audit').length,1)
  const calls=[]
  const d=desk(p=>{calls.push(p);return p.endsWith('audits')?[row]:null})
  await d.change('audit')
  assert.deepEqual(calls.sort(),['admin/tool-audits','admin/tool-policies'])
  assert.deepEqual(d.errors.value,['工具权限策略'])
  assert.deepEqual(d.data.value.audits,[records[0]])
})
test('审计失败与零条记录区分，重试后恢复',async()=>{
  let response=null
  const d=desk(p=>p.endsWith('audits')?response:config)
  await d.change('audit')
  assert.equal(d.data.value.audits,undefined)
  assert.deepEqual(d.errors.value,['工具审计记录'])
  response=[]
  await d.change()
  assert.deepEqual(d.data.value.audits,[])
  assert.deepEqual(d.errors.value,[])
})
test('审计请求返回 401 或 403 时丢弃全部数据并退出',async()=>{
  for(const status of [401,403]){
    let expired=0
    const d=desk(p=>p.endsWith('audits')?Promise.reject({status}):config,()=>expired++)
    await d.change('audit')
    assert.equal(expired,1)
    assert.deepEqual(d.data.value,{})
  }
})
test('离开审计页后迟到的返回值不会覆盖新页面',async()=>{
  let resume
  const d=desk(p=>p.endsWith('audits')?new Promise(resolve=>resume=resolve):config)
  const pending=d.change('audit')
  await d.change('settings')
  resume([row])
  await pending
  assert.deepEqual(d.data.value,{})
  assert.equal(d.tab.value,'settings')
})
