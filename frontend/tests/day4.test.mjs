import {test} from 'node:test'
import assert from 'node:assert/strict'
import {useAdminDesk} from '../src/composables/useAdminDesk.js'
import {useStudentChat} from '../src/composables/useStudentChat.js'
const run=[{id:1,intent:'CHAT'}]
test('学生侧识别当前云端或模拟模式',async t=>{
  let provider='openai'
  t.mock.method(globalThis,'fetch',async()=>({ok:true,json:async()=>({provider})}))
  const chat=useStudentChat({getHeaders:()=>({})})
  await chat.loadStatus()
  assert.equal(chat.cloud.value,true)
  assert.equal(chat.mock.value,false)
  provider='mock'
  await chat.loadStatus()
  assert.equal(chat.cloud.value,false)
  assert.equal(chat.mock.value,true)
})
const desk=(get,onExpire=assert.fail)=>useAdminDesk({},onExpire,(_,path)=>get(path))
test('评测和原协作记录独立加载，接口异常不会伪装成空成绩',async()=>{
  const d=desk(p=>p.endsWith('traces')?run:null)
  await d.change('review')
  assert.equal(d.data.value.traces.length,1)
  assert.equal(d.data.value.bench,undefined)
  assert.deepEqual(d.errors.value,['评测报告'])
})
test('没有真实模型成绩时保留空值，不能拿模拟成绩代替',async()=>{
  const d=desk(p=>p.endsWith('traces')?run:{issues:[],offline:{mock:{total:100}},live:null})
  await d.change('review')
  assert.equal(d.data.value.bench.live,null)
  assert.equal(d.data.value.bench.offline.mock.total,100)
})
test('学生访问被拒绝时退出，清空评测和协作信息',async()=>{
  let exits=0
  const d=desk(p=>p.endsWith('traces')?run:Promise.reject({status:403}),()=>exits++)
  await d.change('review')
  assert.equal(exits,1)
  assert.deepEqual(d.data.value,{})
})
test('重试后显示正式报告，切换至其他页面后清除',async()=>{
  const d=desk(p=>p.endsWith('traces')?run:{issues:[],live:{model:'deepseek-flash',calls:67}})
  await d.change('review')
  assert.equal(d.data.value.bench.live.calls,67)
  await d.change('settings')
  assert.deepEqual(d.data.value,{})
})
