/** 第 18 步的协作摘要按运行计数。绝不按消息片段或事件数计数。 */
export const kinds=[
  {name:'心理支持',color:'#2B68C3'}, {name:'日常交流',color:'#169887'},
  {name:'风险关注',color:'#D87936'}, {name:'其他',color:'#8773BA'}
]
export const spans=[7,14,30]
const formats=new Map()
export function dateKey(input, zone='Asia/Shanghai'){
  const raw=typeof input==='string'?input.trim():''
  const valid=/^(\d{4}-\d\d-\d\d)[T ]\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:?\d\d)?$/i.exec(raw)
  if(!valid) return null
  const day=new Date(valid[1]+'T00:00:00Z')
  if(!Number.isFinite(+day)||day.toISOString().slice(0,10)!==valid[1]) return null
  // Python 旧数据用 utcnow()，无时区的时间需补 UTC 标识。
  const time=new Date(/(Z|[+-]\d\d:?\d\d)$/i.test(raw)?raw:raw+'Z')
  if(!Number.isFinite(+time)) return null
  const timeZone=zone==='UTC'?'UTC':'Asia/Shanghai'
  if(!formats.has(timeZone)) formats.set(timeZone,new Intl.DateTimeFormat('sv-SE',{
    year:'numeric',month:'2-digit',day:'2-digit',timeZone
  }))
  return formats.get(timeZone).format(time)
}
export function aggregate(rows,anchor,zone='Asia/Shanghai',span=7,useLatest=false){
  const today=dateKey(anchor,zone)
  if(!Array.isArray(rows)||!spans.includes(span)||!today) return null
  const good=[]
  let invalid=0
  for (const item of rows.slice(0,100)){
    const date=dateKey(item?.created,zone)
    if(!date){invalid++;continue}
    const i=kinds.findIndex(x=>x.name===item.kind)
    good.push({date,i:i<0?3:i})
  }
  const keys=good.map(x=>x.date).sort(), earliest=keys[0], latest=keys.at(-1)
  const capped=rows.length>=100, end=useLatest&&latest?latest:today
  const epoch=Date.parse(end+'T00:00:00Z')
  const days=Array.from({length:span},(_,i)=>{
    const date=new Date(epoch-(span-1-i)*86400000).toISOString().slice(0,10)
    const n=capped&&(!earliest||date<earliest)?null:0
    return {date,n,amounts:kinds.map(()=>n)}
  })
  const byDay=new Map(days.map(d=>[d.date,d]))
  const totals=kinds.map(x=>({...x,n:0}))
  let total=0
  for(const row of good){
    const d=byDay.get(row.date)
    if(!d) continue
    d.n++
    d.amounts[row.i]++
    totals[row.i].n++
    total++
  }
  const shares=totals.map(x=>({...x,percent:total?Math.round(1000*x.n/total)/10+'%':'—'}))
  return {days,total,shares,today,end,start:days[0].date,latest,capped,invalid}
}

const tip={renderMode:'richText',confine:true,backgroundColor:'#193552',borderWidth:0,
  textStyle:{fontSize:13,color:'#fff',lineHeight:21},padding:[9,13]}
export function lineOptions(s,selected='',width=600){
  const picked=kinds.findIndex(k=>k.name===selected)
  const values=s.days.map(x=>picked<0?x.n:x.amounts[picked])
  const color=kinds[picked]?.color || '#2865BA', n=s.days.length
  const step=Math.ceil((n-1)/(width<400?3:6))
  return {
    animation:false,grid:{left:31,right:25,top:16,bottom:35},
    tooltip:{...tip,trigger:'axis',axisPointer:{type:'line',lineStyle:{type:'dashed',color:'#88a4c5'}},
      formatter:args=>{
        const index=args[0]?.dataIndex, day=s.days[index]
        if(!day) return ''
        return day.date+'\n'+(values[index]==null?'样本未覆盖':(selected||'全部类型')+'   '+values[index]+' 轮')
      }},
    xAxis:{type:'category',data:s.days.map(d=>d.date),boundaryGap:false,axisTick:{show:false},
      axisLine:{lineStyle:{color:'#dce5ef'}},
      axisLabel:{color:'#50687f',fontSize:12,hideOverlap:true,showMaxLabel:true,margin:12,
        interval:i=>i===n-1||(i%step===0&&n-1-i>=step*.6),formatter:v=>v.slice(5).replace('-','/')}},
    yAxis:{type:'value',min:0,minInterval:1,splitNumber:4,max:Math.max(2,...values.map(x=>x??0)),
      axisLabel:{color:'#50687f',fontSize:12},splitLine:{lineStyle:{color:'#e0eaf4',type:'dashed'}}},
    series:[{type:'line',name:selected||'全部类型',data:values,smooth:false,connectNulls:false,
      symbol:'circle',symbolSize:7,showSymbol:n<=14||values.filter(x=>x!=null).length===1,
      itemStyle:{color:'#fff',borderColor:color,borderWidth:2},lineStyle:{color,width:2.5},
      areaStyle:{color:{type:'linear',x:0,y:0,x2:0,y2:1,colorStops:[
        {offset:0,color:color+'44'},{offset:1,color:color+'04'}
      ]}}}]
  }
}
export function ringOptions(s,selected=''){
  return {animation:false,tooltip:{...tip,trigger:'item',formatter:p=>p.name+'   '+p.value+' 轮'},
    series:[{type:'pie',center:['50%','50%'],radius:['64%','87%'],startAngle:90,
      label:{show:false},labelLine:{show:false},emphasis:{scaleSize:3},
      stillShowZeroSum:false,showEmptyCircle:false,
      data:s.shares.filter(p=>p.n).map(p=>({name:p.name,value:p.n,
        itemStyle:{color:p.color,opacity:!selected||p.name===selected?1:.32,
          borderWidth:p.n===s.total?0:3,borderColor:'#fff'}}))}]}
}
