import {test} from 'node:test'
import assert from 'node:assert/strict'
import {summarizeTrace, useAdminDesk} from '../src/composables/useAdminDesk.js'
import {projectKnowledge, overview, selectRows, statusOf, vectorLabel, vectorNote} from '../src/charts/retrieval.js'

const item={chunk_id:8,source:'exam-season-guidance.md',content:'SECRET',score:0.8183}
const run=(id,items,intent='CONSULT')=>({id,sessionId:'SECRET',originalInput:'SECRET',retrievedKnowledge:items,intent})
const set=[
  run(9,[item,{...item,chunk_id:12},{source:'sleep-routine-self-care.md',score:0}]),
  run(8,[],'CHAT'), run(7,null), run(6,[item])
].map(summarizeTrace)
const k={databaseChunks:33,vectorEnabled:false,vectorAvailable:false,candidateK:8,rerankEnabled:true,vectorError:'SECRET',chromaPersistDir:'SECRET'}
const open=s=>s.change('knowledge',{withRetrieval:true})

test('仅展示已知来源和检索元数据，保留原始顺序与零分',()=>{
  assert.deepEqual(set[0].evidence,[
    {name:'考试季心理支持',chunk:8,score:0.8183},
    {name:'考试季心理支持',chunk:12,score:0.8183},
    {name:'睡眠与自我照顾',chunk:null,score:0}
  ])
  assert.equal(set[0].sources,3)
  assert.doesNotMatch(JSON.stringify(set),/SECRET/)
})
test('未知文件名、异常分数和非法片段号不直接显示',()=>{
  const entries=projectKnowledge([{source:'SECRET.pdf',score:Infinity,chunk_id:-1},{score:'SECRET'}, {source:'constructor'}])
  assert.deepEqual(entries[0],{name:'其他来源',score:null,chunk:null})
  assert.equal(entries[1].name,'来源未记录')
  assert.equal(entries[2].name,'其他来源')
  assert.doesNotMatch(JSON.stringify(entries),/SECRET/)
})
test('空列表与未记录分开，异常数据不算零片段',()=>{
  assert.equal(statusOf(set[1]),'empty')
  assert.equal(statusOf(set[2]),'unknown')
  for(const v of [undefined,{},[null],[1],[[]]])assert.equal(projectKnowledge(v),null)
  assert.equal(overview([]).ratio,null)
  assert.equal(overview([set[2]]).ratio,null)
  assert.equal(overview([set[1]]).ratio,0)
})
test('分母排除缺失记录，同一来源可在同一轮出现多次',()=>{
  const s=overview(set)
  assert.deepEqual(s.counts,{found:2,empty:1,unknown:1})
  assert.equal(s.ratio,2/3)
  assert.equal(s.total,4)
  assert.deepEqual(s.sources.map(v=>v.count),[3,1])
})
test('来源按整轮检索，组合筛选保留抽屉顺序且不修改原数据',()=>{
  assert.deepEqual(selectRows(set,{source:'考试季心理支持'}).map(v=>v.id),[9,6])
  assert.deepEqual(selectRows(set,{source:'睡眠与自我照顾'}).map(v=>v.id),[9])
  assert.deepEqual(selectRows(set,{kind:'心理支持',state:'unknown'}).map(v=>v.id),[7])
  assert.deepEqual(selectRows(set,{kind:'日常交流',state:'found'}),[])
  assert.equal(set.length,4)
})
test('向量开关、可用性及索引数各自判断，不根据历史片段数推断',()=>{
  assert.equal(vectorLabel(), '—')
  assert.equal(vectorLabel({enabled:false,available:true}), '未开启')
  assert.equal(vectorLabel({enabled:true,available:false}), '不可用')
  assert.equal(vectorLabel({enabled:true,available:true}), '可用')
  assert.match(vectorNote({enabled:true,available:true,vectors:0}), /0 条/)
})
test('知识库按需只读两个接口，刷新时不保留过期结果，局部错误可恢复',async()=>{
  const calls=[]
  let down=''
  const desk=useAdminDesk({},assert.fail,async(_,path)=>{
    calls.push(path)
    if(path===down)throw Error('SECRET')
    return path==='admin/knowledge/status'?k:[run(9,[item])]
  })
  await open(desk)
  assert.deepEqual(calls,['admin/knowledge/status','admin/agent-traces'])
  assert.equal(desk.data.value.knowledge.chunks,33)
  assert.equal(desk.data.value.traces[0].sources,1)
  assert.doesNotMatch(JSON.stringify(desk.data.value),/SECRET/)
  down='admin/agent-traces'
  await open(desk)
  assert.equal(desk.data.value.traces,undefined)
  assert.deepEqual(desk.errors.value,['协作记录'])
  down='admin/knowledge/status'
  await open(desk)
  assert.equal(desk.data.value.knowledge,undefined)
  assert.equal(desk.data.value.traces[0].id,9)
  down=''
  await open(desk)
  assert.deepEqual(desk.errors.value,[])
})
test('权限失效清空两组数据，延迟响应不会覆盖切换后的页面',async()=>{
  let expired=0
  const desk=useAdminDesk({},()=>expired++,async(_,path)=>{
    if(path==='admin/agent-traces')throw {status:403}
    return k
  })
  await open(desk)
  assert.equal(expired,1)
  assert.deepEqual(desk.data.value,{})
  let resolve
  const gate=new Promise(r=>{resolve=r})
  const other=useAdminDesk({},assert.fail,(_,path)=>path==='admin/knowledge/status'?k:gate)
  const pending=open(other)
  await other.change('settings')
  resolve([run(9,[item])])
  await pending
  assert.deepEqual(other.data.value,{})
  assert.equal(other.tab.value,'settings')
})
