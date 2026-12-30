import {test} from 'node:test'
import assert from 'node:assert/strict'
import {useAdminDesk, sections, formatStamp} from '../src/composables/useAdminDesk.js'
import {projectJob,projectLetter,summary,filterQueue,linkedJob,dependencyOf,attemptText,reasonLabel,stateHint,watchQueue} from '../src/charts/toolQueue.js'

const row={id:48,reportId:19,kind:'ALERT_SEND',status:'PENDING',dependsOnJobId:47,attempts:0,maxAttempts:3,
  createdAt:'2026-12-26T17:00:00.882032',updatedAt:'2026-12-26T17:01:00Z',runAfter:'2026-12-26T17:02:30+00:00',
  lastError:'等待风险个案创建成功后再发送预警',recipient:'SECRET'}
const dead={id:3,jobId:44,kind:'ALERT_SEND',reportId:17,reason:'ConnectionError: SECRET',payload:'SECRET'}
const raw=[row,{...row,id:47,kind:'CASE_CREATE',status:'RUNNING',dependsOnJobId:null},
  {...row,id:46,kind:'EXCEL_REPORT',status:'SUCCESS',dependsOnJobId:null},
  {...row,id:44,reportId:17,status:'DEAD',attempts:3,lastError:'SECRET',dependsOnJobId:43}]
const jobs=raw.map(projectJob)
const letter=projectLetter(dead)
const make=(get,expired=assert.fail)=>useAdminDesk({},expired,(_,path)=>get(path))
test('状态统计区分空列表、请求失败和未知状态',()=>{
  assert.equal(summary(undefined),null)
  assert.deepEqual(summary([]),{PENDING:0,RUNNING:0,SUCCESS:0,DEAD:0,OTHER:0})
  assert.deepEqual(summary([...jobs,projectJob({status:'constructor'})]),{PENDING:1,RUNNING:1,SUCCESS:1,DEAD:1,OTHER:1})
  assert.match(stateHint(jobs[3]),/停止自动重试/)
  assert.match(stateHint(projectJob({...row,status:'SUCCESS'})),/实际送达/)
})
test('保留零次尝试和最早调度时间，按管理员的时区转换',()=>{
  assert.equal(attemptText(jobs[0]),'0 / 3')
  assert.equal(attemptText(projectJob({attempts:-1,maxAttempts:0})),'— / —')
  assert.equal(formatStamp(jobs[0].created),'2026-12-27 01:00')
  assert.equal(formatStamp(jobs[0].earliest,'UTC'),'2026-12-26 17:02')
  assert.equal(jobs[0].reason,'等待个案创建')
})
test('隐藏异常原文、死信载荷、邮箱、未知工具名与非法日期',()=>{
  const unsafe=projectJob({kind:'SECRET',status:'SECRET',createdAt:'2026-12-25T18:00 SECRET',lastError:'SECRET'})
  assert.doesNotMatch(JSON.stringify({unsafe,jobs,letter}),/SECRET/)
  assert.equal(unsafe.kind,'OTHER')
  assert.equal(unsafe.created,null)
  assert.equal(letter.reason,'连接异常')
  assert.equal(reasonLabel('邮件预警限流中，稍后重试'),'邮件限流，稍后重试')
  assert.equal(reasonLabel('PermissionError: SECRET'),'文件访问异常')
})
test('按编号、类型和状态组合筛选，不改变顺序，不使用模糊编号',()=>{
  assert.deepEqual(filterQueue(jobs,{query:' #19 ',kind:'ALERT_SEND'}).map(r=>r.id),[48])
  assert.deepEqual(filterQueue(jobs,{query:'19',state:'SUCCESS'}).map(r=>r.id),[46])
  assert.equal(filterQueue(jobs,{state:'DEAD',query:'4'}).length,0)
  assert.equal(filterQueue([letter],{query:'44'}).length,1)
  assert.equal(filterQueue([letter],{query:'3'}).length,1)
  assert.equal(jobs.length,4)
})
test('前置任务必须与报告相符，缺少记录不推断结果',()=>{
  assert.equal(dependencyOf(jobs[0],jobs).id,47)
  assert.equal(dependencyOf(jobs[0],[{id:47,report:35}]),null)
  assert.equal(dependencyOf(jobs[3],jobs),null)
  assert.equal(dependencyOf({...jobs[0],dependency:48},jobs),null)
})
test('死信只关联同编号、同报告和同类工具，允许缺失关联',()=>{
  assert.equal(linkedJob(letter,jobs).id,44)
  assert.equal(linkedJob({...letter,kind:'EXCEL_REPORT'},jobs),null)
  assert.equal(linkedJob({...letter,report:19},jobs),null)
  assert.equal(linkedJob({...letter,job:null},jobs),null)
  assert.equal(linkedJob(letter,undefined),null)
})
test('任务页只读两个管理接口，最多显示各 100 条并过滤敏感字段',async()=>{
  assert.equal(sections.filter(x=>x[0]==='tools').length,1)
  const calls=[]
  const desk=make(path=>{
    calls.push(path)
    return Array.from({length:103},(_,i)=>({...(path.endsWith('jobs')?row:dead),id:i+1}))
  })
  await desk.change('tools')
  assert.deepEqual(calls,['admin/tool-jobs','admin/dead-letters'])
  assert.equal(desk.data.value.letters.length,100)
  assert.equal(desk.data.value.queue.length,100)
  assert.doesNotMatch(JSON.stringify(desk.data.value),/SECRET/)
})
test('两接口独立报错，刷新后可恢复，失败时不会显示旧的成功结果',async()=>{
  let mode=0
  const desk=make(path=>{
    const isJob=path.endsWith('jobs')
    if(mode===1&&isJob) return [null]
    if(mode===2&&!isJob) throw Error('SECRET')
    return isJob?raw:[dead]
  })
  await desk.change('tools')
  mode=1
  await desk.change()
  assert.deepEqual(desk.errors.value,['任务队列'])
  assert.equal(desk.data.value.queue,undefined)
  assert.equal(desk.data.value.letters.length,1)
  mode=2
  await desk.change()
  assert.deepEqual(desk.errors.value,['死信记录'])
  assert.equal(desk.data.value.letters,undefined)
  assert.equal(desk.data.value.queue.length,4)
  mode=0
  await desk.change()
  assert.deepEqual(desk.errors.value,[])
})
test('拒绝访问时清空整个管理页，切换后忽略晚到队列响应',async()=>{
  let expired=0
  const desk=make(path=>path.endsWith('jobs')?raw:Promise.reject({status:403}),()=>expired++)
  await desk.change('tools')
  assert.equal(expired,1)
  assert.deepEqual(desk.data.value,{})
  let release
  const gate=new Promise(resolve=>{release=resolve})
  const other=make(path=>path.endsWith('jobs')?gate:[dead])
  const pending=other.change('tools')
  await other.change('settings')
  release(raw)
  await pending
  assert.deepEqual(other.data.value,{})
})
test('自动刷新每 15 秒检查一次，暂停时跳过，关闭后释放定时器',()=>{
  let times=0, ready=false, tick
  const clock={
    setInterval(fn,ms){assert.equal(ms,15000);tick=fn;return 4},
    clearInterval(id){assert.equal(id,4);tick=null}
  }
  const stop=watchQueue(()=>times++,()=>ready,clock)
  tick()
  ready=true
  tick()
  ready=false
  tick()
  assert.equal(times,1)
  stop()
  assert.equal(tick,null)
})
