import { dateKey } from './insights.js'

export const grades=[
  {key:'LOW',name:'低风险',color:'#189582'},
  {key:'MEDIUM',name:'中风险',color:'#DF952C'},
  {key:'HIGH',name:'高风险',color:'#D45765'},
  {key:'UNKNOWN',name:'未标记',color:'#8897AE'}
]

export function gradeOf(value){
  return grades.find(x=>x.key===value)??grades[3]
}

// 复用对话分析的日期轴与截断标记。只保留回查协作详情所需的编号。
export function summarizeRisk(rows,period,zone='Asia/Shanghai'){
  if(!Array.isArray(rows)||!period?.days?.length) return null
  const days=period.days.map(day=>({
    date:day.date, n:day.n==null?null:0, amounts:grades.map(()=>day.n==null?null:0)
  }))
  const index=new Map(days.map(d=>[d.date,d]))
  const totals=grades.map(g=>({...g,n:0}))
  const items=[]
  for(const trace of rows.slice(0,100)){
    const date=dateKey(trace?.created,zone)
    const day=index.get(date)
    if(day?.n==null) continue
    const group=gradeOf(trace.risk)
    const i=grades.indexOf(group)
    day.n++
    day.amounts[i]++
    totals[i].n++
    items.push({date,key:group.key,id:trace.id})
  }
  const total=items.length
  const shares=totals.map(g=>({...g,ratio:total?g.n/total:0,
    percent:total?Math.round(g.n*1000/total)/10+'%':'—'}))
  return {total,days,shares,items}
}
export function matchingIds(summary, key='', date=''){
  if(!summary) return []
  return summary.items.filter(item=>(!key||item.key===key)&&(!date||item.date===date))
    .map(item=>item.id).filter(id=>Number.isSafeInteger(id)&&id>0)
}
export function riskOptions(summary,selected='',width=600){
  const visible=summary.shares.filter(g=>selected?g.key===selected:g.n>0)
  const values=visible.map(g=>{
    const i=grades.findIndex(x=>x.key===g.key)
    return summary.days.map(day=>day.amounts[i])
  })
  const count=summary.days.length
  const step=Math.ceil((count-1)/(width<400?3:6))
  const peak=Math.max(2,...summary.days.map((d,i)=>values.reduce((n,v)=>n+(v[i]??0),0)))
  return {
    animation:false, grid:{left:32,right:12,top:18,bottom:35},
    tooltip:{
      trigger:'axis',renderMode:'richText',confine:true,axisPointer:{type:'shadow',shadowStyle:{color:'#eaf2fa88'}},
      backgroundColor:'#193552',borderWidth:0,textStyle:{fontSize:13,color:'#fff',lineHeight:21},padding:[9,13],
      formatter:params=>{
        const i=params[0]?.dataIndex, d=summary.days[i]
        if(!d)return ''
        if(d.n===null)return d.date+'\n样本未覆盖'
        return [d.date,...visible.map((g,k)=>g.name+'   '+values[k][i]+' 轮')].join('\n')
      }
    },
    xAxis:{type:'category',data:summary.days.map(d=>d.date),axisTick:{show:false},
      axisLine:{lineStyle:{color:'#dce5ef'}},
      axisLabel:{fontSize:12,color:'#50687f',hideOverlap:true,showMaxLabel:true,margin:11,
        interval:i=>i===count-1||(i%step===0&&count-1-i>=step*.6),formatter:v=>v.slice(5).replace('-','/')}},
    yAxis:{type:'value',min:0,max:peak,minInterval:1,splitNumber:4,
      axisLabel:{color:'#50687f',fontSize:12},splitLine:{lineStyle:{color:'#e0eaf4',type:'dashed'}}},
    series:visible.map((g,k)=>({
      type:'bar',stack:'daily',name:g.name,id:g.key,data:values[k],
      barMaxWidth:32,barCategoryGap:'35%',itemStyle:{color:g.color},
      emphasis:{itemStyle:{opacity:.85}}
    }))
  }
}
