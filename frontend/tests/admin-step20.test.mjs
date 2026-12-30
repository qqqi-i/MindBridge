import {test} from 'node:test'
import assert from 'node:assert/strict'
import {init} from 'echarts'
import {aggregate} from '../src/charts/insights.js'
import {summarizeRisk,matchingIds,gradeOf,riskOptions} from '../src/charts/risk.js'
import {summarizeTrace,useAdminDesk,sections} from '../src/composables/useAdminDesk.js'

const anchor='2026-12-26T08:00:00Z'
const row=(id,riskLevel,intent='CHAT',createdAt=anchor)=>summarizeTrace({
  id,intent,createdAt,riskLevel,originalInput:'SECRET',username:'SECRET',assessment:{risk:'SECRET'},sessionId:'SECRET',
  agentSteps:[{type:'SAFETY_OVERRIDE',actor:'SafetyAgent',kind:'agent_event'}]
})
const rows=[row(9,'LOW','RISK'),row(8,'HIGH','CONSULT'),row(7,'MEDIUM','CHAT','2026-12-23T09:15:00'),row(6,'LOW')]
const get=(list,span=7,zone='Asia/Shanghai',last=false)=>summarizeRisk(list,aggregate(list,anchor,zone,span,last),zone)
test('风险等级取自后端标记，意图和安全事件不用于推断',()=>{
  assert.equal(rows[0].risk,'LOW')
  assert.equal(rows[1].risk,'HIGH')
  const s=get(rows)
  assert.deepEqual(s.shares.map(g=>g.n),[2,1,1,0])
  assert.equal(s.shares[0].percent,'50%')
  assert.equal(s.total,4)
  assert.deepEqual(s.days.at(-1).amounts,[2,0,1,0])
  assert.doesNotMatch(JSON.stringify([rows,s]),/SECRET|sessionId|originalInput/)
})
test('未知或缺失等级单独计入未标记，未知文本不进入页面状态',()=>{
  for(const raw of ['constructor','SECRET',undefined,null,7,'high']){
    assert.equal(row(1,raw).risk,'UNKNOWN')
    assert.equal(gradeOf(raw).name,'未标记')
  }
  assert.equal(get([row(1,null),row(2,'MEDIUM')]).shares[3].percent,'50%')
})
test('日期、等级可组合筛选，详情仅取对应编号并保留顺序',()=>{
  const s=get(rows)
  assert.deepEqual(matchingIds(s,'LOW'),[9,6])
  assert.deepEqual(matchingIds(s,'','2026-12-26'),[9,8,6])
  assert.deepEqual(matchingIds(s,'MEDIUM','2026-12-26'),[])
  assert.deepEqual(matchingIds(s,'MEDIUM','2026-12-23'),[7])
  assert.deepEqual(matchingIds(s,'HIGH'),[8])
})
test('日期轴复用对话分析，切换时区、时间跨度和历史截止日',()=>{
  const list=[row(1,'HIGH','CHAT','2026-12-19T16:00:00'),row(2,'MEDIUM','CONSULT','2026-12-10T06:00:00')]
  assert.equal(get(list).total,1)
  assert.equal(get(list,7,'UTC').total,0)
  assert.equal(get(list,14,'UTC').total,1)
  assert.equal(get(list,30).total,2)
  assert.equal(get(list,7,'UTC',true).total,1)
  assert.equal(get(list,7,'UTC',true).days.at(-1).date,'2026-12-19')
})
test('前端遇到无效日期、无数据和请求失败时不补造记录',()=>{
  assert.equal(summarizeRisk(null,null),null)
  assert.equal(get([]).total,0)
  assert.equal(get([row(1,'HIGH','RISK','2026-02-30T06:00:00')]).total,0)
  assert.deepEqual(matchingIds(null,'HIGH'),[])
})
test('读取上限前的未知日期保留空值，日合计与对话图一致',()=>{
  const list=Array.from({length:101},(_,i)=>row(i+1,i%2?'HIGH':'LOW'))
  const s=get(list)
  assert.equal(s.total,100)
  assert.equal(s.days[0].n,null)
  assert.equal(riskOptions(s).series[0].data[0],null)
  assert.deepEqual(s.days.map(d=>d.n),aggregate(list,anchor).days.map(d=>d.n))
})
test('筛选等级时保持分布的统计基数，柱状图支持 SVG 渲染和窄屏',()=>{
  const s=get(rows)
  const chart=init(null,null,{renderer:'svg',ssr:true,width:310,height:202})
  try{
    for(const selected of ['','HIGH']){
      const opt=riskOptions(s,selected,310)
      assert.equal(opt.series.length,selected?1:3)
      assert.equal(opt.series.flatMap(x=>x.data).reduce((a,b)=>a+b,0),selected?1:4)
      assert.match(opt.tooltip.formatter([{dataIndex:6}]),/高风险   1 轮/)
      chart.setOption(opt,true)
      const svg=chart.renderToSVGString()
      assert.match(svg,/<path/)
      assert.doesNotMatch(svg,/NaN|Infinity/)
    }
    assert.equal(s.total,4)
  }finally{chart.dispose()}
})
test('概览不额外请求个案或咨询报告，侧栏各入口唯一',async()=>{
  const paths=[]
  const desk=useAdminDesk({},()=>assert.fail(),async(_,path)=>{
    paths.push(path)
    if(path==='agent/status')return {agents:[]}
    if(path==='admin/agent-traces')return [{id:3,createdAt:anchor,intent:'CHAT',riskLevel:'MEDIUM'}]
    return []
  })
  await desk.change()
  assert.deepEqual(paths,['agent/status','admin/agent-traces','admin/tool-jobs'])
  assert.equal(get(desk.data.value.traces).shares[1].n,1)
  assert.equal(new Set(sections.map(x=>x[1])).size,sections.length)
  desk.dispose()
  assert.deepEqual(desk.data.value,{})
})
