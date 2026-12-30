<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ArrowLeft,ArrowRight,VideoPlay,VideoPause,Compass,ChatDotRound,CircleCheck,Reading,EditPen,Setting } from '@element-plus/icons-vue'
import { chartWindow,describeFlow,makePlayer,nextInLane } from '../charts/collaboration.js'

const props=defineProps({steps:{type:Array,required:true},suspended:Boolean})
const icons=[Compass,ChatDotRound,CircleCheck,Reading,EditPen,Setting]
const flow=computed(()=>describeFlow(props.steps))
const at=ref(0), speed=ref(1), playing=ref(false), mode=ref('graph'), pick=ref('all')
const total=computed(()=>flow.value.events.length)
const current=computed(()=>flow.value.events[at.value])
const table=computed(()=>flow.value.events.filter(e=>pick.value==='all'||e.role===pick.value))
const grid=ref(null), width=ref(650), heading=ref(null)
const win=computed(()=>chartWindow(total.value,at.value,width.value))
const shown=computed(()=>flow.value.events.slice(win.value.start,win.value.end))
const x=e=>100*(e.i-win.value.start+.5)/win.value.columns
const y=e=>100*(e.lane+.5)/flow.value.lanes.length
const route=computed(()=>shown.value.map(e=>x(e)+','+y(e)).join(' '))
const player=makePlayer((index,running)=>{at.value=index;playing.value=running})
function pause(){player.stop();playing.value=false}
function go(index){pause();at.value=Math.min(Math.max(0,index),Math.max(0,total.value-1))}
function play(){
  if(playing.value) return pause()
  if(!props.suspended&&total.value>1)player.start(at.value,total.value,speed.value)
}
function switchMode(key){pause();mode.value=key}
function fromList(index){
  go(index)
  switchMode('graph')
  heading.value?.scrollIntoView({block:'nearest'})
  heading.value?.focus({preventScroll:true})
}
function caption(e){
  const fields=[e.actor,e.action]
  if(e.recipient) fields.push(e.recipient==='广播'?'广播':'发送至'+e.recipient)
  if(e.task)fields.push('任务 '+e.task)
  return fields.join(' · ')
}
watch(()=>props.steps,()=>{go(0);mode.value='graph';pick.value='all'})
watch(()=>props.suspended,v=>{if(v)pause()})
watch(speed,()=>{if(playing.value)player.start(at.value,total.value,speed.value)})
let observer
watch(grid,(node,previous)=>{
  if(previous) observer?.unobserve(previous)
  if(node) observer?.observe(node)
},{flush:'post'})
function visibility(){if(document.hidden)pause()}
onMounted(()=>{
  document.addEventListener('visibilitychange',visibility)
  observer=new ResizeObserver(entries=>{
    const w=entries[0]?.contentRect.width
    if(w)width.value=w
  })
  if(grid.value)observer.observe(grid.value)
})
onBeforeUnmount(()=>{
  pause()
  observer?.disconnect()
  document.removeEventListener('visibilitychange',visibility)
})
</script>

<template>
  <div class="flow">
    <p v-if="!total" class="blank">本次运行未记录协作事件，无法回放。</p>
    <template v-else>
      <div class="topline" ref="heading" tabindex="-1">
        <div class="tabs" role="group" aria-label="展示方式">
          <button :aria-pressed="mode==='graph'" @click="switchMode('graph')">协作流程</button>
          <button :aria-pressed="mode==='list'" @click="switchMode('list')">事件清单</button>
        </div>
        <div class="stats">
          <span>{{ flow.participants }} 个智能体参与</span>
          <span>{{ total }} 个事件</span>
          <span v-if="flow.schedules">{{ flow.schedules }} 次调度</span>
          <span v-if="flow.decision" :class="flow.decision.code==='FINAL_ACCEPTED'?'done':'alert'">
            {{ flow.decision.code==='FINAL_ACCEPTED'?'已采纳回复':'达到执行上限' }}
          </span>
        </div>
      </div>

      <div v-show="mode==='graph'" class="graph">
        <div class="map">
          <div class="lanes">
            <button v-for="(lane,i) in flow.lanes" :key="lane.name" :disabled="!lane.points.length"
              :class="{active:i===current.lane}" :style="{'--tone':lane.color}"
              :title="lane.name+' · '+lane.points.length+' 个事件'"
              :aria-label="lane.name+'，'+lane.points.length+' 个事件，跳到该角色下一个事件'"
              @click="go(nextInLane(lane.points,at))">
              <component :is="icons[i]"/>
              <span class="long">{{ lane.name }}</span><span class="short">{{ lane.short }}</span>
              <b>{{ lane.points.length||'—' }}</b>
            </button>
          </div>
          <div class="board" ref="grid" :style="{'--rows':flow.lanes.length,'--cols':win.columns}">
            <div v-for="lane in flow.lanes" :key="lane.name" class="guide"></div>
            <span class="cursor" :style="{left:x(current)+'%', '--tone':current.color}"></span>
            <svg class="route" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              <polyline :points="route" vector-effect="non-scaling-stroke" fill="none" stroke="#aec2d9" stroke-width="1.8" stroke-linejoin="round"/>
            </svg>
            <button v-for="e in shown" :key="e.i" class="point" :title="(e.i+1)+' · '+caption(e)"
              :aria-label="'第 '+(e.i+1)+' 个事件，'+caption(e)" :aria-current="at===e.i?'step':undefined"
              :style="{left:x(e)+'%',top:y(e)+'%','--tone':e.color}" @click="go(e.i)">
              <span :class="{flag:e.flag}"></span>
            </button>
            <span v-for="e in shown" :key="'tick'+e.i" class="tick" :class="{now:e.i===at}"
              :style="{left:x(e)+'%'}">{{ e.i+1 }}</span>
          </div>
        </div>
        <div class="explain">
          <span>横轴为事件序号，连线表示先后顺序</span>
          <div v-if="win.capacity<total" class="pages">
            <button :disabled="!win.start" @click="go(win.start-1)" aria-label="上一段事件"><ArrowLeft/></button>
            {{ win.start+1 }}–{{ win.end }} / {{ total }}
            <button :disabled="win.end>=total" @click="go(win.end)" aria-label="下一段事件"><ArrowRight/></button>
          </div>
          <span v-else>点击角色或节点定位事件</span>
        </div>
        <div class="readout" :style="{'--tone':current.color}" :aria-live="playing?'off':'polite'">
          <strong>第 {{ at+1 }} 步</strong>
          <span class="actor">{{ current.actor }}</span>
          <b>{{ current.action }}</b>
          <span v-if="current.recipient" class="to">{{ current.recipient==='广播'?'广播':'→ '+current.recipient }}</span>
          <span class="context" v-if="current.round">第 {{ current.round }} 轮调度</span>
          <span v-if="current.task" class="context">任务 {{ current.task }}</span>
        </div>
        <div class="player">
          <button class="play" @click="play" :disabled="total<2||suspended">
            <component :is="playing?VideoPause:VideoPlay"/>{{ playing?'暂停':at===total-1?'重播':'播放' }}
          </button>
          <button class="step" aria-label="上一步" :disabled="!at" @click="go(at-1)"><ArrowLeft/></button>
          <button class="step" aria-label="下一步" :disabled="at===total-1" @click="go(at+1)"><ArrowRight/></button>
          <input aria-label="事件进度" type="range" :min="1" :max="total" :disabled="total<2" :value="at+1"
            :aria-valuetext="(at+1)+' / '+total+' '+current.action" @input="go(Number($event.target.value)-1)"/>
          <span>{{ at+1 }} / {{ total }}</span>
          <select v-model.number="speed" aria-label="回放速度">
            <option v-for="rate in [.5,1,2]" :key="rate" :value="rate">{{ rate }}×</option>
          </select>
        </div>
        <div v-if="flow.milestones.length" class="markers">
          <span>关键节点</span>
          <button v-for="e in flow.milestones" :key="e.i" :aria-pressed="at===e.i"
            :class="{warn:e.flag&&e.code!=='FINAL_ACCEPTED'}" @click="go(e.i)">
            <b>{{ e.i+1 }}</b>{{ e.code==='ROUND_STARTED'&&e.round?'第 '+e.round+' 轮调度':e.action }}
          </button>
        </div>
      </div>
      <div v-if="mode==='list'">
        <div class="line">
          <b>事件顺序 · {{ table.length }} 条</b>
          <select v-model="pick" aria-label="按执行者筛选">
            <option value="all">全部执行者</option>
            <option v-for="l in flow.lanes.filter(l=>l.points.length)" :key="l.name" :value="l.key">{{ l.name }}</option>
          </select>
        </div>
        <div class="list" tabindex="0" role="region" aria-label="事件清单，选择一项在流程图中定位">
          <button v-for="e in table" :key="e.i" @click="fromList(e.i)" :aria-current="at===e.i?'step':undefined"
            :style="{'--tone':e.color}">
            <b>{{ e.i+1 }}</b>
            <span>{{ e.action }}<small v-if="e.recipient">{{ e.recipient==='广播'?'广播':'发送至 '+e.recipient }}</small></span>
            <span>{{ e.actor }}</span><ArrowRight/>
          </button>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.flow{container-type:inline-size;color:var(--text);font-size:14px;font-variant-numeric:tabular-nums}
.flow button,.flow select{font:inherit;color:inherit;display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:36px;border-radius:9px}
.flow select{background:#fff;cursor:pointer;border:1px solid var(--line);padding:0 9px}
.flow button:disabled{opacity:.44;cursor:default}
.flow button:focus-visible,.flow select:focus-visible,.list:focus-visible,.flow input:focus-visible{outline:2px solid #3877cd;outline-offset:-2px}
.flow button:enabled:hover{background:var(--soft);color:var(--blue)}
.flow svg{width:17px;height:17px;flex:none}
.flow b,.flow strong{font-weight:650}
.blank{margin:10px 0 18px;color:var(--hint)}
.topline,.stats,.tabs,.line,.readout,.player,.markers,.explain,.pages{display:flex;flex-wrap:wrap;align-items:center;gap:10px}
.topline,.line,.explain{justify-content:space-between}
.topline{margin:0 0 14px;outline:none;scroll-margin-top:16px}
.stats{color:var(--hint);font-size:13px;gap:12px}
.stats .done,.stats .alert{font-size:12px;font-weight:600;color:#116d57;background:#e6f7ef;border-radius:20px;padding:4px 11px}
.stats .alert{color:#874b0a;background:#fff3dc}
.tabs{padding:4px;border-radius:11px;background:#edf3fa;gap:3px;color:#4b637b}
.tabs button{padding:0 13px;min-height:32px;font-weight:600;font-size:13px}
.tabs button[aria-pressed=true]{color:var(--blue);background:white;box-shadow:0 1px 4px #183c6e16}
.map{--rh:43px;display:grid;grid-template-columns:165px minmax(0,1fr);border:1px solid var(--line);border-radius:15px;overflow:hidden;padding:9px 12px 30px 8px;background:#fbfdff}
.lanes{padding-right:8px;border-right:1px solid var(--line)}
.lanes button{height:var(--rh);padding:0 9px;gap:8px;width:100%;justify-content:flex-start;font-size:13px}
.lanes svg,.lanes b{color:var(--tone)}
.lanes b{margin-left:auto;font-weight:600}
.lanes .active{color:var(--tone);background:color-mix(in srgb,var(--tone) 9%,white);font-weight:600}
.short{display:none}
.board{position:relative;min-width:0;margin-left:7px;height:calc(var(--rh)*var(--rows));background:linear-gradient(90deg,transparent calc(50% - .5px),#eaf0f7 50%,transparent calc(50% + .5px)) 0 0/calc(100% / var(--cols)) 100%}
.guide{height:var(--rh);display:flex;align-items:center}
.guide:before{content:"";width:100%;border-top:1px dashed #d9e4f0}
.board .route{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
.cursor{width:calc(100% / var(--cols));background:color-mix(in srgb,var(--tone) 8%,transparent);position:absolute;top:0;bottom:0;transform:translateX(-50%);border-radius:6px;pointer-events:none}
.board .point{position:absolute;transform:translate(-50%,-50%);width:calc(100% / var(--cols));height:var(--rh);padding:0;min-height:0}
.board .point:enabled:hover{background:transparent}
.point span{border-radius:50%;width:12px;height:12px;background:var(--tone);border:1.75px solid white;box-shadow:0 0 0 1px var(--tone)}
.point span.flag{border-radius:3px;transform:rotate(45deg)}
.point:hover span,.point[aria-current] span{box-shadow:0 0 0 2px var(--tone),0 0 0 6px color-mix(in srgb,var(--tone) 15%,transparent)}
.tick{position:absolute;top:100%;transform:translateX(-50%);color:#5a7188;font-size:11px;line-height:25px}
.tick.now{color:var(--blue);font-weight:750}
.explain,.markers,.pages{color:var(--hint);font-size:12px}
.explain{margin:8px 0 12px;gap:4px}
.pages button{height:30px;min-height:30px;width:32px}
.readout{padding:12px 15px;background:#f4f8fc;border-radius:10px;min-height:46px;gap:9px 14px}
.readout strong,.readout .actor{color:var(--tone);font-weight:600}
.readout .actor{border-left:1px solid #cedae9;padding-left:14px}
.context,.to{color:var(--hint);font-size:13px}
.player{margin:14px 0;gap:7px;flex-wrap:nowrap}
.player .play{color:#fff;background:var(--blue);font-weight:600;padding:0 14px;min-height:39px}
.player .play:enabled:hover{background:#174c8a;color:white}
.player .step{width:36px;flex-shrink:0;border:1px solid var(--line)}
.player input{flex:1;min-width:40px;accent-color:var(--blue);height:26px;cursor:pointer}
.player>span{min-width:56px;text-align:center;font-size:13px;color:var(--hint);white-space:nowrap}
.player select{font-size:13px;padding-inline:7px}
.markers{border-top:1px solid var(--line);padding-top:11px;gap:7px}
.markers button{min-height:31px;padding:0 10px;border:1px solid var(--line);color:#375b7d}
.markers b{color:var(--blue)}
.markers button.warn{color:#96441f;background:#fff6e9}
.markers button[aria-pressed=true]{border-color:var(--blue);color:var(--blue);background:var(--soft)}
.line{margin-bottom:8px}
.list{max-height:min(495px,53dvh);overflow-y:auto;overscroll-behavior:contain}
.list button{display:flex;width:100%;min-height:48px;padding:6px 10px;gap:12px;text-align:left;border-top:1px solid #eaf0f7;border-radius:0}
.list button[aria-current]{background:#f2f7ff}
.list button span:last-of-type{margin-left:auto;color:var(--tone);font-size:13px}
.list button b{color:var(--tone);min-width:26px;text-align:center}
.list small{display:block;font-size:12px;color:var(--hint)}
.list svg{width:14px;color:#8298ae}
@container(max-width:625px){
  .map{grid-template-columns:87px minmax(0,1fr);--rh:41px;padding:6px 6px 27px 4px}
  .board{margin-left:2px}
  .lanes{padding-right:4px}
  .lanes button{font-size:12px;gap:4px;padding-inline:4px}
  .lanes svg{width:14px}
  .long{display:none}
  .short{display:inline}
  .stats{gap:5px 9px;font-size:12px}
  .stats .done,.stats .alert{padding:3px 6px}
  .player{flex-wrap:wrap;gap:6px}
  .player input{order:-1;flex-basis:100%;width:100%;margin:0}
  .player .play{padding-inline:9px}
  .player select{margin-left:auto}
  .readout{font-size:13px;padding:10px 9px;gap:6px 9px}
  .readout .actor{padding-left:9px}
  .list button{gap:5px;padding:5px 0;font-size:13px}
  .list button span:last-of-type{font-size:12px}
  .explain{justify-content:flex-start}
  .pages{margin-left:auto}
  .markers{gap:5px}
}
@container(max-width:325px){
  .player .step{width:31px}
  .player .play svg,.list svg,.lanes svg{display:none}
  .map{grid-template-columns:63px minmax(0,1fr)}
  .stats{font-size:11px}
}
</style>
