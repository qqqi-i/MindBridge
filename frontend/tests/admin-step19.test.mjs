import test from 'node:test'
import assert from 'node:assert/strict'
import {init} from 'echarts'
import {dateKey,aggregate,lineOptions,ringOptions} from '../src/charts/insights.js'

const anchor='2026-12-26T09:00:00Z'
const row=(date='2026-12-26',kind='心理支持')=>({created:date+'T01:30:00',kind})
const sample=[row(),row('2026-12-25','日常交流'),row(),row('2026-12-22','风险关注'),row('2026-12-24','未知')]
test('按协作轮次计数，事件和知识片段不计入，不暴露原文',()=>{
  const s=aggregate([{...row(),steps:Array(29).fill('内部事件'),sources:4,text:'内部原文'}],anchor)
  assert.equal(s.total,1)
  assert.equal(s.shares[0].percent,'100%')
  assert.doesNotMatch(JSON.stringify(s),/内部|steps|sources/)
})
test('时间转换与管理端一致，拒绝异常日期',()=>{
  assert.equal(dateKey('2026-12-25T16:00:00.123456'),'2026-12-26')
  assert.equal(dateKey('2026-12-25T16:00:00Z','UTC'),'2026-12-25')
  assert.equal(dateKey('2026-12-26T00:00:00+08:00','UTC'),'2026-12-25')
  for(const val of ['2026-02-31T15:00:00Z',null,'unknown',''])assert.equal(dateKey(val),null)
})
test('按自然日补零，未知意图并入其他，核对份额',()=>{
  const s=aggregate(sample,anchor)
  assert.deepEqual(s.days.map(d=>d.n),[0,0,1,0,1,1,2])
  assert.deepEqual(s.shares.map(d=>d.n),[2,1,1,1])
  assert.equal(s.shares[0].percent,'40%')
  assert.equal(s.total,5)
})
test('切换 7、14、30 天，包含起止边界并支持跨年',()=>{
  for(const [days,first,n] of [[7,'2026-12-28',0],[14,'2026-12-21',5],[30,'2026-12-05',5]]){
    const s=aggregate(sample,'2027-01-03T05:00:00Z','Asia/Shanghai',days)
    assert.equal(s.start,first)
    assert.equal(s.days.length,days)
    assert.equal(s.total,n)
    assert.equal(aggregate([row(first),row(s.end)],'2027-01-03T05:00:00Z','Asia/Shanghai',days).total,2)
  }
})
test('读取失败与空记录分开显示，可回看最后一次记录',()=>{
  assert.equal(aggregate(undefined,anchor),null)
  assert.equal(aggregate([],''),null)
  assert.equal(aggregate([],anchor).total,0)
  assert.equal(aggregate([row(),{}],anchor).invalid,1)
  const s=aggregate(sample,'2027-01-03T05:00:00Z','UTC',7,true)
  assert.equal(s.end,'2026-12-26')
  assert.equal(s.total,5)
})
test('最近 100 条的截断不伪装成零轮',()=>{
  const s=aggregate(Array(101).fill(row()),anchor)
  assert.equal(s.total,100)
  assert.equal(s.capped,true)
  assert.equal(s.days[0].n,null)
  assert.equal(lineOptions(s,'日常交流').series[0].data[0],null)
})
test('意图筛选只改变折线和扇区高亮，保留各类占比',()=>{
  const s=aggregate(sample,anchor)
  const line=lineOptions(s,'心理支持',310),ring=ringOptions(s,'心理支持')
  assert.deepEqual(line.series[0].data,[0,0,0,0,0,0,2])
  assert.equal(ring.series[0].data.reduce((n,x)=>n+x.value,0),5)
  assert.equal(ring.series[0].data[0].itemStyle.opacity,1)
  assert.match(line.tooltip.formatter([{dataIndex:6}]),/2 轮/)
})
test('使用项目 ECharts 在服务器端绘制折线与环图 SVG',()=>{
  const s=aggregate(sample,anchor)
  const chart=init(null,null,{renderer:'svg',ssr:true,width:500,height:216})
  try{
    for(const opt of [lineOptions(s),ringOptions(s)]){
      chart.setOption(opt,true)
      const svg=chart.renderToSVGString()
      assert.match(svg,/<path/)
      assert.doesNotMatch(svg,/NaN|Infinity/)
    }
  }finally{chart.dispose()}
})
