// 仅投影预定义字段。回放展示记录的先后顺序，不推断耗时、依赖或执行成败。
export const roles=[
  {key:'CoordinatorAgent',name:'协调与仲裁',short:'协调',color:'#2866BC'},
  {key:'UnderstandingAgent',name:'意图理解',short:'理解',color:'#108173'},
  {key:'SafetyAgent',name:'安全审查',short:'安全',color:'#7757B1'},
  {key:'ContextAgent',name:'记忆与知识检索',short:'检索',color:'#A96615'},
  {key:'ResponseAgent',name:'回复生成',short:'回复',color:'#BF4F73'},
  {key:'',name:'系统',short:'系统',color:'#63788C'}
]
const known=new Map(roles.map(x=>[x.key,x]))
const types=new Map(Object.entries({
  TURN_STARTED:'开始对话',TASK_CREATED:'创建任务',TASK_CLAIMED:'认领任务',
  TASK_RELEASED:'释放任务',TASK_CLOSED:'完成任务',MESSAGE_SENT:'传递消息',
  ARTIFACT_PUBLISHED:'提交结果',CRITIQUE_PUBLISHED:'提交审查意见',
  REVISION_REQUESTED:'请求修订',SAFETY_OVERRIDE:'触发安全干预',
  FINAL_ACCEPTED:'采纳回复',ROUND_STARTED:'开始新一轮',BUDGET_EXHAUSTED:'达到执行上限'
}))
const flags=new Set(['REVISION_REQUESTED','SAFETY_OVERRIDE','BUDGET_EXHAUSTED','FINAL_ACCEPTED'])
export const agentLabels=Object.fromEntries(roles.slice(0,-1).map(r=>[r.key,r.name]))

export function projectEvents(raw){
  if(!Array.isArray(raw)) return []
  const tasks=new Map()
  return raw.filter(x=>x?.kind==='agent_event').map(x=>{
    const role=known.get(x.actor)??roles.at(-1)
    const code=types.has(x.type)?x.type:''
    const id=typeof x.taskId==='string'?x.taskId.trim():''
    if(id&&!tasks.has(id)) tasks.set(id,tasks.size+1)
    const to=code==='MESSAGE_SENT'?x.metadata?.recipient:null
    const n=code==='ROUND_STARTED'?x.metadata?.round:null
    return {actor:role.name,role:role.key,action:types.get(code)??'协作事件',code,
      task:tasks.get(id)??null,recipient:to==='*'?'广播':to?(known.get(to)?.name??''):'',
      round:Number.isSafeInteger(n)&&n>0?n:null}
  })
}

export function describeFlow(steps){
  const lanes=roles.map(role=>({...role,points:[]}))
  let round=null, schedules=0
  const events=steps.map((s,i)=>{
    const found=roles.findIndex(r=>r.key===s.role)
    const lane=found<0?roles.length-1:found
    lanes[lane].points.push(i)
    if(s.code==='ROUND_STARTED'){
      round=s.round
      schedules++
    }
    return {...s,i,lane,round,flag:flags.has(s.code),color:roles[lane].color}
  })
  const milestones=events.filter(e=>e.flag||e.code==='ROUND_STARTED')
  const decision=events.findLast(e=>['FINAL_ACCEPTED','BUDGET_EXHAUSTED'].includes(e.code))
  return {events,schedules,milestones,decision,lanes:lanes.filter(l=>l.key||l.points.length),
    participants:lanes.filter(l=>l.key&&l.points.length).length}
}

export function nextInLane(points,at){
  return points.find(i=>i>at)??points[0]??at
}

export function chartWindow(total,position,width){
  const max=Math.max(6,Math.min(40,Math.floor(width/(width<500?28:20))))
  const capacity=Math.max(1,Math.ceil(total/Math.max(1,Math.ceil(total/max))))
  const start=Math.floor(position/capacity)*capacity
  const end=Math.min(total,start+capacity)
  return {start,end,capacity,columns:Math.max(6,capacity)}
}

export function makePlayer(move,timers=globalThis){
  let id=null
  function stop(){
    if(id!==null) timers.clearInterval(id)
    id=null
  }
  function start(position,total,speed){
    stop()
    if(total<2) return
    let cursor=position>=total-1?0:position
    move(cursor,true)
    id=timers.setInterval(()=>{
      cursor++
      const more=cursor<total-1
      if(!more)stop()
      move(cursor,more)
    },Math.round(1050/speed))
  }
  return {start,stop}
}
