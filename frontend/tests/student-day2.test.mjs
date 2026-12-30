import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readStream } from '../src/api/xinyu.js'
import { useStudentChat } from '../src/composables/useStudentChat.js'

// 所有数据均为本地构造。每个用例结束时还原 fetch，不访问用户数据库。
const auth = { getHeaders:() => ({ Authorization:'Basic offline-test' }) }
const event = (type, sessionId, content='') =>
  'event: ' + type + '\r\ndata: ' + JSON.stringify({ type, sessionId, content }) + '\r\n\r\n'
const meta = id => event('meta', id)
const reply = (id, text) => event('token', id, text)
const done = id => event('done', id)
const stream = body => new Response(body, {headers:{'content-type':'text/event-stream; charset=utf-8'}})
const detail = (id,text) => Response.json({ sessionId:id, title:text, messages:[
  { role:'SYSTEM', content:'不显示' }, { role:'USER', content:text }, { role:'ASSISTANT', content:'答复' }
]})
function deferred() {
  let resolve
  const promise = new Promise(r => { resolve = r })
  return { promise, resolve }
}
function stub(t, fn) {
  const initial = globalThis.fetch
  const requests = []
  globalThis.fetch = async (url, args) => {
    requests.push(url)
    const result = fn(url, args)
    return result ?? Response.json([])
  }
  t.after(() => { globalThis.fetch = initial })
  return requests
}

test('中文、表情和事件分隔符跨数据块时仍能完整还原', async () => {
  for (const size of [1, 5, 31, 65536]) {
    const bytes = new TextEncoder().encode(meta('a')+reply('a','白帆⛵')+reply('a','入海').replaceAll('\r','')+done('a'))
    const body = new ReadableStream({start(c) {
      for(let i=0; i<bytes.length; i+=size) c.enqueue(bytes.slice(i,i+size))
      c.close()
    }})
    const parts = []
    await readStream(body, (type,p) => parts.push([type,p.content]))
    assert.deepEqual(parts,[['meta',''],['token','白帆⛵'],['token','入海'],['done','']])
  }
})
test('新建后沿用服务端会话号，阻止空消息及重复点击', async t => {
  const posted = []
  const paths = stub(t,(url,options) => {
    if (url.endsWith('/stream')) {
      posted.push([JSON.parse(options.body),options.headers.Authorization])
      return stream(meta('sid')+reply('sid','你好')+done('sid'))
    }
    return Response.json([{ sessionId:'sid',title:'第一问' }])
  })
  const s = useStudentChat(auth)
  s.draft.value = '  '
  await s.send()
  assert.equal(paths.length,0)
  s.draft.value = ' 第一问 '
  await Promise.all([s.send(),s.send()])
  s.draft.value = '第二问'
  await s.send()
  assert.deepEqual(posted,[[{message:'第一问',sessionId:null},'Basic offline-test'],
    [{message:'第二问',sessionId:'sid'},'Basic offline-test']])
  assert.equal(s.current.value.messages.length,4)
  assert.equal(s.current.value.messages.at(-1).text,'你好')
  assert.equal(s.current.value.waiting,false)
})
test('筛选历史标题，只显示学生和助手消息，按会话保留草稿',async t => {
  stub(t,url=>{
    if(url.endsWith('/sessions'))return Response.json([{sessionId:'a',title:'Python 字典'},{sessionId:'b',title:'考试'}])
    if(url.endsWith('/status'))return Response.json({provider:'mock'})
    return detail(url.at(-1),'问题')
  })
  const s=useStudentChat(auth)
  await Promise.all([s.reload(),s.loadStatus()])
  assert.equal(s.mock.value,true)
  s.query.value=' PYTHON '
  assert.deepEqual(s.matching.value.map(x=>x.id),['a'])
  s.draft.value='新会话草稿'
  await s.open('a')
  assert.deepEqual(s.current.value.messages.map(m=>m.text),['问题','答复'])
  s.draft.value='A'
  await s.open('b')
  assert.equal(s.draft.value,'')
  s.draft.value='B'
  await s.open('a')
  assert.equal(s.draft.value,'A')
  await s.open(null)
  assert.equal(s.draft.value,'新会话草稿')
  s.dispose()
  assert.equal(s.draft.value,'')
  assert.equal(s.matching.value.length,0)
})
test('历史请求乱序返回不会覆盖较新的选择',async t=>{
  const first=deferred()
  stub(t,url=>url.endsWith('/a')?first.promise:detail('b','后选择'))
  const s=useStudentChat(auth)
  const pending=s.open('a')
  await s.open('b')
  first.resolve(detail('a','先选择'))
  await pending
  assert.equal(s.active.value,'b')
  assert.equal(s.current.value.title,'后选择')
})
test('生成时切换页面，回复与下一条草稿保留在正确会话',async t=>{
  let controller
  const body=new ReadableStream({start(c){controller=c}})
  const ready=deferred()
  stub(t,url=>{
    if(url.endsWith('/stream'))return stream(body)
    if(url.endsWith('/b'))return detail('b','其他会话')
    return Response.json([{sessionId:'a',title:'新提问'}])
  })
  const s=useStudentChat(auth,{onAppend:force=>{if(!force)ready.resolve()}})
  s.draft.value='新提问'
  const sent=s.send()
  s.draft.value='下一条'
  controller.enqueue(new TextEncoder().encode(meta('a')+reply('a','前半')))
  await ready.promise
  const a=s.current.value
  assert.equal(s.draft.value,'下一条')
  assert.equal(a.messages[1].text,'前半')
  await s.open('b')
  s.draft.value='另一份'
  controller.enqueue(new TextEncoder().encode(reply('a','后半')+done('a')))
  controller.close()
  await sent
  assert.equal(a.messages[1].text,'前半后半')
  assert.equal(s.current.value.title,'其他会话')
  assert.equal(s.draft.value,'另一份')
})
test('缺少 done 时保留部分回复，核对已保存的历史，不自动重发',async t=>{
  const calls=stub(t,url=>{
    if(url.endsWith('/stream'))return stream(meta('a')+reply('a','只有一半'))
    if(url.endsWith('/a'))return detail('a','服务器记录')
  })
  const s=useStudentChat(auth)
  s.draft.value='测试'
  await s.send()
  assert(s.current.value.failure)
  assert(s.current.value.messages.at(-1).partial)
  await s.open('a',true)
  assert.equal(s.current.value.messages.at(-1).text,'答复')
  assert(!s.current.value.failure)
  assert.equal(calls.filter(x=>x.endsWith('/stream')).length,1)
})
test('未收到会话编号时可取回原文，不会自动重发',async t=>{
  const paths=stub(t,url=>url.endsWith('/stream')?new Response('offline',{status:503}):undefined)
  const s=useStudentChat(auth)
  s.draft.value='原文'
  await s.send()
  assert(s.current.value.failure)
  s.recover()
  assert.equal(s.current.value,null)
  assert.equal(s.draft.value,'原文')
  assert.equal(paths.filter(x=>x.endsWith('/stream')).length,1)
})
test('会话编号冲突或回复为空时不显示假成功',async t=>{
  const raw=[meta('a')+reply('b','其他会话')+done('a'),meta('z')+done('z')]
  stub(t,url=>url.endsWith('/stream')?stream(raw.shift()):undefined)
  for(let i=0;i<2;i++){
    const s=useStudentChat(auth)
    s.draft.value='测试'
    await s.send()
    assert(s.current.value.failure)
    assert.equal(s.current.value.messages.length,1)
  }
})
test('登录失效时清除页面内存并通知路由',async t=>{
  stub(t,()=>new Response(null,{status:401}))
  let n=0
  const s=useStudentChat(auth,{onExpired:()=>n++})
  s.draft.value='草稿'
  await Promise.all([s.loadStatus(),s.reload()])
  assert.equal(n,1)
  assert.equal(s.draft.value,'')
})
test('历史加载出错允许重试，退出后迟到的结果不再显示',async t=>{
  const gate=deferred()
  let n=0
  stub(t,()=>++n===1?new Response(null,{status:503}):gate.promise)
  const s=useStudentChat(auth)
  await s.reload()
  assert(s.listError.value)
  const request=s.reload()
  s.dispose()
  gate.resolve(Response.json([{sessionId:'x',title:'迟到的内容'}]))
  await request
  assert.equal(s.matching.value.length,0)
})
