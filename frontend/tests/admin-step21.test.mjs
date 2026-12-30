import {test} from 'node:test'
import assert from 'node:assert/strict'
import {summarizeTrace,useAdminDesk} from '../src/composables/useAdminDesk.js'
import {projectEvents,describeFlow,nextInLane,chartWindow,makePlayer} from '../src/charts/collaboration.js'
const event=(type,actor='CoordinatorAgent',data={})=>({kind:'agent_event',actor,type,...data})
const run=[
  event('TURN_STARTED'),event('TASK_CREATED',undefined,{taskId:'private-task'}),
  event('ROUND_STARTED',undefined,{metadata:{round:1}}),
  event('TASK_CLAIMED','SafetyAgent',{taskId:'private-task'}),
  event('MESSAGE_SENT','SafetyAgent',{taskId:'private-task',metadata:{recipient:'CoordinatorAgent',private:'private-meta'}}),
  event('TASK_CLOSED','SafetyAgent',{taskId:'private-task'}),
  event('TASK_CREATED',undefined,{taskId:'private-other'}),
  event('ROUND_STARTED',undefined,{metadata:{round:2}}),event('FINAL_ACCEPTED')
]
test('顺序与原始事件一致，任务使用本条记录内的匿名编号',()=>{
  const s=summarizeTrace({id:1,agentSteps:[...run,{kind:'agent_task',id:'private-task'}]})
  assert.deepEqual(s.steps.map(e=>e.code),run.map(e=>e.type))
  assert.deepEqual(s.steps.map(e=>e.task),[null,1,null,1,1,1,2,null,null])
  assert.equal(s.steps[4].recipient,'协调与仲裁')
  assert.doesNotMatch(JSON.stringify(s),/private/)
  assert.equal(projectEvents([run[6]])[0].task,1)
})
test('按事件计算参与者，未出现的智能体不算入，不假定检索发生',()=>{
  const f=describeFlow(projectEvents(run))
  assert.equal(f.participants,2)
  assert.equal(f.schedules,2)
  assert.equal(f.events[4].round,1)
  assert.deepEqual(f.lanes[2].points,[3,4,5])
  assert.deepEqual(f.lanes[3].points,[])
  assert.equal(f.decision.code,'FINAL_ACCEPTED')
})
test('广播、目标不明及未知类型不泄露私有信息，原文和产物不写入摘要',()=>{
  const p=projectEvents([{kind:'agent_artifact',payload:'private'},null,
    event('MESSAGE_SENT','ResponseAgent',{metadata:{recipient:'*'}}),
    event('MESSAGE_SENT','private',{metadata:{recipient:'private'}}),
    event('private','constructor',{message:'private',metadata:{round:7}}),
    event(['FINAL_ACCEPTED'],'__proto__')])
  assert.equal(p.length,4)
  assert.equal(p[0].recipient,'广播')
  assert.equal(p[1].recipient,'')
  assert.equal(p[2].actor,'系统')
  assert.equal(p[3].code,'')
  const f=describeFlow(p)
  assert.equal(f.participants,1)
  assert.equal(f.lanes.length,6)
  assert.equal(f.decision,undefined)
  assert.doesNotMatch(JSON.stringify(f),/private|constructor|__proto__/)
})
test('保留修订、干预、达到上限事件，缺少结论时不标记为已采纳',()=>{
  const f=describeFlow(projectEvents(['ROUND_STARTED','REVISION_REQUESTED','SAFETY_OVERRIDE','BUDGET_EXHAUSTED'].map(t=>event(t))))
  assert.equal(f.milestones.length,4)
  assert.equal(f.decision.code,'BUDGET_EXHAUSTED')
  assert.equal(f.events[3].round,null)
  assert.equal(describeFlow(projectEvents(run.slice(0,-1))).decision,undefined)
  assert.deepEqual(projectEvents(null),[])
  assert.equal(describeFlow([]).participants,0)
})
test('点击角色跳转下一事件并循环，空角色保持原位置',()=>{
  assert.equal(nextInLane([2,6,9],4),6)
  assert.equal(nextInLane([2,6,9],9),2)
  assert.equal(nextInLane([],8),8)
})
test('29 个事件在宽屏完整展示，窄屏分段不重不漏',()=>{
  assert.equal(chartWindow(29,28,700).end,29)
  assert.equal(chartWindow(29,28,700).start,0)
  for(const total of [1,25,29,96,277]){
    for(const width of [180,260,510,900]){
      const indices=[]
      for(let i=0;i<total;){
        const w=chartWindow(total,i,width)
        assert.ok(w.start===i&&w.end>i&&w.end-i<=w.columns)
        while(i<w.end) indices.push(i++)
      }
      assert.equal(indices.length,total)
    }
  }
})
function clock(){
  const events=[]
  let callback=null,delay=0
  const player=makePlayer((n,playing)=>events.push([n,playing]),{
    setInterval(cb,ms){assert.equal(callback,null);callback=cb;delay=ms;return 0},
    clearInterval(){callback=null}
  })
  return {player,events,tick(){callback?.()},delay(){return delay}}
}
test('回放到末尾自动停止，重播从头开始，单条记录不定时播放',()=>{
  const {events,player,tick}=clock()
  player.start(0,1,1)
  tick()
  assert.equal(events.length,0)
  player.start(0,3,1)
  tick();tick();tick()
  assert.deepEqual(events,[[0,true],[1,true],[2,false]])
  player.start(2,3,1)
  assert.deepEqual(events.at(-1),[0,true])
})
test('切换速度时旧定时器已清除，切换记录后停止推进',()=>{
  const {events,player,tick,delay}=clock()
  player.start(4,9,1)
  assert.equal(delay(),1050)
  tick()
  player.start(5,9,2)
  assert.equal(delay(),525)
  player.stop()
  tick()
  assert.deepEqual(events,[[4,true],[5,true],[5,true]])
})
test('监控只读取原有接口，回放事件不保留文本内容',async()=>{
  const paths=[]
  const desk=useAdminDesk({},()=>assert.fail(),async(_,key)=>{
    paths.push(key)
    return key==='agent/status'?{agents:[]}:[{id:9,originalInput:'private',agentSteps:run}]
  })
  await desk.change('agents')
  assert.deepEqual(paths,['agent/status','admin/agent-traces'])
  assert.equal(desk.data.value.traces[0].steps.length,run.length)
  assert.doesNotMatch(JSON.stringify(desk.data.value),/private/)
  desk.dispose()
  assert.deepEqual(desk.data.value,{})
})
