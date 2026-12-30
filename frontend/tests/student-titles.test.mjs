import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parse,compileStyle,compileScript } from 'vue/compiler-sfc'
import { useStudentChat } from '../src/composables/useStudentChat.js'

const auth = { getHeaders: () => ({ Authorization:'Basic offline-test' }) }
const makeIndex=()=>Response.json([{sessionId:'a',title:'原问题'},{sessionId:'b',title:'运动'}])
const makeThread=(id='a')=>Response.json({sessionId:id,title:id==='a'?'原问题':'运动',messages:[{role:'USER',content:'保留正文'}]})
function stub(t, fn) {
  const prev=globalThis.fetch
  globalThis.fetch=async(url,options)=>{
    if(options.method === 'PATCH') return fn(url,options)
    if(url.endsWith('/sessions')) return makeIndex()
    return makeThread(url.at(-1))
  }
  t.after(()=>{globalThis.fetch=prev})
  return useStudentChat(auth)
}
test('密码框只保留一个自定义按钮，图标与显示状态一致',()=>{
  const source=readFileSync(new URL('../src/views/LoginView.vue',import.meta.url),'utf8')
  const {descriptor,errors}=parse(source)
  assert.deepEqual(errors,[])
  const {code}=compileStyle({filename:'LoginView.vue',id:'data-v-test',scoped:true,source:descriptor.styles[0].content})
  assert.match(code,/#password\[data-v-test\]::-ms-reveal\s*\{\s*display:\s*none/)
  assert.equal(source.match(/class="eye"/g)?.length,1)
  assert.match(source,/:type="visible \? 'text' : 'password'"/)
  assert.match(source,/<el-icon v-if="visible"[^>]*><View \/>/)
  assert.match(source,/<svg v-else class="closed-eye"/)
  compileScript(descriptor,{id:'test',inlineTemplate:true})
})
test('保存名称后立即更新当前会话和搜索，保留草稿和正文',async t=>{
  let captured
  const s=stub(t,(url,options)=>{
    captured=[url,options.headers.Authorization,JSON.parse(options.body)]
    return Response.json({sessionId:'a',title:'KNN 复习'})
  })
  await s.reload()
  await s.open('a')
  s.draft.value='明天继续'
  s.query.value='原问题'
  assert(await s.rename('a','KNN 复习'))
  assert.deepEqual(captured,['/api/chat/sessions/a','Basic offline-test',{title:'KNN 复习'}])
  assert.equal(s.query.value,'')
  s.query.value='knn'
  assert.deepEqual(s.matching.value.map(x=>x.title),['KNN 复习'])
  assert.equal(s.current.value.title,'KNN 复习')
  assert.equal(s.current.value.messages[0].text,'保留正文')
  assert.equal(s.draft.value,'明天继续')
})
test('修改其他会话和恢复首句不切换当前对话',async t=>{
  let body
  const s=stub(t,(url,options)=>{
    body=JSON.parse(options.body)
    return Response.json({sessionId:'b',title:body.title??'运动'})
  })
  await s.reload()
  await s.open('a')
  await s.rename('b','游泳')
  assert.equal(s.matching.value[1].title,'游泳')
  await s.rename('b',null)
  assert.deepEqual(body,{title:null})
  assert.equal(s.matching.value[1].title,'运动')
  assert.equal(s.current.value.title,'原问题')
})
test('失败时保留原名及草稿，不造成假成功',async t=>{
  const s=stub(t,()=>new Response(null,{status:403}))
  await s.reload()
  await s.open('a')
  s.draft.value='不能消失'
  await assert.rejects(s.rename('a','改名'),{status:403})
  assert.equal(s.matching.value[0].title,'原问题')
  assert.equal(s.current.value.title,'原问题')
  assert.equal(s.draft.value,'不能消失')
})
test('较早发起的列表和详情请求不会覆盖刚保存的名称',async t=>{
  let list, detail
  const prev=globalThis.fetch
  t.after(()=>{globalThis.fetch=prev})
  globalThis.fetch=async(url,opts)=>{
    if(opts.method==='PATCH')return Response.json({sessionId:'a',title:'新标题'})
    return new Promise(resolve=>{if(url.endsWith('sessions'))list=resolve;else detail=resolve})
  }
  const s=useStudentChat(auth)
  const loading=Promise.all([s.reload(),s.open('a')])
  await s.rename('a','新标题')
  list(makeIndex());detail(makeThread())
  await loading
  assert.equal(s.matching.value[0].title,'新标题')
  assert.equal(s.current.value.title,'新标题')
})
test('生成过程中改名，结束时不丢失新标题',async t=>{
  const prev=globalThis.fetch
  t.after(()=>{globalThis.fetch=prev})
  let controller,signal
  const started=new Promise(resolve=>signal=resolve)
  const bytes=v=>new TextEncoder().encode('data: '+JSON.stringify({sessionId:'s',...v})+'\n\n')
  globalThis.fetch=async(url,opts)=>{
    if(opts.method==='PATCH')return Response.json({sessionId:'s',title:'复习'})
    if(opts.method==='POST')return new Response(new ReadableStream({
      start(c){controller=c;c.enqueue(bytes({type:'meta'}));c.enqueue(bytes({type:'token',content:'内容'}))}
    }),{headers:{'Content-Type':'text/event-stream'}})
    return Response.json([{sessionId:'s',title:'复习'}])
  }
  const s=useStudentChat(auth,{onAppend:force=>{if(!force)signal()}})
  s.draft.value='开始'
  const pending=s.send()
  await started
  await s.rename('s','复习')
  controller.enqueue(bytes({type:'done'}));controller.close()
  await pending
  assert.equal(s.current.value.title,'复习')
  assert.equal(s.matching.value[0].title,'复习')
})
