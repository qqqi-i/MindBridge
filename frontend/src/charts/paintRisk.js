import { init, use } from 'echarts/core'
import { BarChart } from 'echarts/charts'
import { GridComponent, TooltipComponent } from 'echarts/components'
import { SVGRenderer } from 'echarts/renderers'
import { riskOptions } from './risk.js'

use([GridComponent,TooltipComponent,BarChart,SVGRenderer])
export function mountRisk(box,inspect){
  const chart=init(box,null,{renderer:'svg'})
  let obs,frame,data,key,disposed=false
  function draw(summary,selected){
    data=summary
    key=selected
    chart.setOption(riskOptions(summary,selected,box.clientWidth),true)
  }
  function destroy(){
    disposed=true
    obs?.disconnect()
    cancelAnimationFrame(frame)
    chart.dispose()
  }
  try{
    chart.on('click',e=>{
      if(e.componentType==='series' && e.value>0) inspect(e.seriesId,data.days[e.dataIndex].date)
    })
    obs=new ResizeObserver(()=>{
      cancelAnimationFrame(frame)
      frame=requestAnimationFrame(()=>{
        if(disposed||!box.clientWidth||!data) return
        chart.resize()
        draw(data,key)
      })
    })
    obs.observe(box)
  }catch(e){destroy();throw e}
  return {draw,destroy}
}
