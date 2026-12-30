import { init, use } from 'echarts/core'
import { LineChart, PieChart } from 'echarts/charts'
import { GridComponent, TooltipComponent } from 'echarts/components'
import { SVGRenderer } from 'echarts/renderers'
import { lineOptions, ringOptions } from './insights.js'

use([GridComponent,TooltipComponent,LineChart,PieChart,SVGRenderer])
export function mountCharts(a,b,select){
  let line,ring,observer,frame,stats,focus,dead=false
  function draw(s,selected){
    stats=s
    focus=selected
    line.setOption(lineOptions(s,selected,a.clientWidth),true)
    ring.setOption(ringOptions(s,selected),true)
  }
  function destroy(){
    dead=true
    cancelAnimationFrame(frame)
    observer?.disconnect()
    line?.dispose()
    ring?.dispose()
  }
  try{
    line=init(a,null,{renderer:'svg'})
    ring=init(b,null,{renderer:'svg'})
    ring.on('click',ev=>select(ev.name))
    observer=new ResizeObserver(()=>{
      cancelAnimationFrame(frame)
      frame=requestAnimationFrame(()=>{
        if(dead||!a.clientWidth||!b.clientWidth) return
        line.resize()
        ring.resize()
        if(stats) draw(stats,focus)
      })
    })
    observer.observe(a)
    observer.observe(b)
  }catch(e){ destroy(); throw e }
  return {draw,destroy}
}
