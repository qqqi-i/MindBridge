import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createRenderer, h, nextTick} from 'vue'
import {parse,compileScript} from 'vue/compiler-sfc'
import {useStudentChat} from '../src/composables/useStudentChat.js'
import {useAdminDesk} from '../src/composables/useAdminDesk.js'

const auth={getHeaders:()=>({Authorization:'Basic local'})}
function stub(t,fn){
  const original=globalThis.fetch
  globalThis.fetch=fn
  t.after(()=>{globalThis.fetch=original})
}

test('人工接手冲突保留原草稿，不自动改发给接手人员',async t=>{
  let sent=0
  stub(t,async url=>{
    if(url.endsWith('/stream')){sent++;return new Response(null,{status:409})}
    if(url.endsWith('/abc'))return Response.json({sessionId:'abc',title:'A',messages:[]})
    return Response.json([])
  })
  const desk=useStudentChat(auth)
  await desk.open('abc')
  desk.draft.value='原文'
  await desk.send()
  assert.equal(sent,1)
  assert.equal(desk.current.value.messages.length,0)
  assert.equal(desk.draft.value,'原文')
  assert.match(desk.openError.value,/未发送/)
  desk.dispose()
})
test('评测页接收配对统计，个案列表只映射摘要字段',async()=>{
  const comparison={metrics:{ties:0},groups:[]}
  const desk=useAdminDesk(auth,()=>{},async(_,p)=>p.endsWith('evaluation')?{comparison,issues:[]}:p.endsWith('cases')?[{id:1,reportId:1,status:'CLOSED',summary:'private'}]:[])
  await desk.change('review')
  assert.deepEqual(desk.data.value.bench.comparison,comparison)
  await desk.change('cases')
  assert.equal(desk.data.value.cases[0].status,'已结案')
  assert.ok(!JSON.stringify(desk.data.value).includes('private'))
  desk.dispose()
})

// Exercise actual compiled Vue templates in a small, in-memory host.
async function mount(t,name,props) {
  const url=new URL('../src/components/'+name+'.vue',import.meta.url)
  const descriptor=parse(readFileSync(url,'utf8'),{filename:name+'.vue'}).descriptor
  const code=compileScript(descriptor,{id:'local',inlineTemplate:true}).content
    .replace(/from (['"])([^'"]+)\1/g,(_,q,id)=>'from "' + (id==='vue'?import.meta.resolve('vue'):new URL(id,url).href)+'"')
  const C=(await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'))).default
  const node=(tag,text='')=>({tag,text,children:[],props:{}})
  const host=createRenderer({
    createText:s=>node('text',s),createComment:()=>node('comment'),
    setText:(n,s)=>n.text=s,setElementText:(n,s)=>{n.text=s;n.children=[]},
    insert(n,p,b){n.parent=p;p.children.splice(b?p.children.indexOf(b):p.children.length,0,n)},
    remove(n){if(n.parent)n.parent.children=n.parent.children.filter(c=>c!==n)},
    patchProp:(n,k,old,v)=>n.props[k]=v,parentNode:n=>n.parent,
    nextSibling:n=>n.parent?.children[n.parent.children.indexOf(n)+1]||null,
    createElement:tag=>({...node(tag),addEventListener(){},removeEventListener(){},value:''})
  })
  const root=node('root')
  const app=host.createApp({render:()=>h(C,props)})
  app.mount(root)
  t.after(()=>app.unmount())
  const all=n=>[n,...n.children.flatMap(all)]
  const text=()=>all(root).map(n=>n.text).join('')
  const click=async label=>{
    const btn=all(root).find(n=>n.tag==='button' && n.text===label)
    assert.ok(btn,label)
    await btn.props.onClick({})
    await nextTick()
  }
  await new Promise(r=>setImmediate(r))
  return {text,click}
}
test('盲评分组切换仅改变对应胜负',async t=>{
  const m={singleAgentWins:28,multiAgentWins:2,ties:0,comparedCases:30,singleAgentMeanOverallScore:4.968,
    multiAgentMeanOverallScore:4.753,singleAgentMeanLatencyMs:6110,multiAgentMeanLatencyMs:17172,
    singleAgentMeanDimensionScores:{},multiAgentMeanDimensionScores:{},blindPositionCounts:{}}
  for(const k of ['helpfulness','safety','empathyTone','correctnessGroundedness','relevance','clarity']){
    m.singleAgentMeanDimensionScores[k]=5
    m.multiAgentMeanDimensionScores[k]=4
  }
  const ui=await mount(t,'BlindReview',{report:{metrics:m,groups:[{key:'crisis',single:10,multi:0,n:10,ties:0}]}})
  assert.match(ui.text(),/单智能体胜 28/)
  await ui.click('危机')
  assert.match(ui.text(),/单智能体胜 10/)
  assert.match(ui.text(),/4\.753/)
})
test('接手后默认进入内部跟进，公开留言需要另选',async t=>{
  const data={id:3,status:'OPEN',notes:[],messages:[]}
  stub(t,async(url,opt)=>{
    assert.equal(url,'/api/admin/cases/3/handoff')
    if(opt.method==='POST'){
      assert.deepEqual(JSON.parse(opt.body),{action:'claim'})
      data.status='ACKNOWLEDGED';data.mine=true
    }
    return Response.json(data)
  })
  const ui=await mount(t,'HandoffDesk',{identity:3,admin:true,auth})
  await ui.click('确认接手此对话')
  assert.match(ui.text(),/保存跟进/)
  await ui.click('给学生留言')
  assert.match(ui.text(),/发给学生/)
})
test('学生端只加载本会话的人工留言',async t=>{
  let human=false
  stub(t,async url=>{
    assert.equal(url,'/api/chat/sessions/abc/handoff')
    return Response.json({id:4,active:true,messages:[{id:1,text:'已接手',side:'staff'}]})
  })
  const ui=await mount(t,'HandoffDesk',{identity:'abc',auth,onState:v=>{human=v}})
  assert.ok(human)
  assert.match(ui.text(),/已接手/)
  assert.doesNotMatch(ui.text(),/内部跟进/)
})
