<script setup>
import {computed,ref,watch} from 'vue'
import {ArrowLeft,ArrowRight,ArrowDown,CircleCheck,Lock,Search,Remove} from '@element-plus/icons-vue'
import {formatStamp} from '../composables/useAdminDesk.js'
import {taskTypes} from '../charts/toolQueue.js'
import {countAudits,selectAudits,levels,results} from '../charts/audits.js'

const props=defineProps({config:Object,audits:Array,busy:Boolean,zone:String})
const modes={all:'全部',allow:'已允许',block:'已拦截',fail:'执行失败'}
const mode=ref('all'),kind=ref(''),query=ref(''),page=ref(1),expanded=ref(null)
const all=computed(()=>props.audits||[])
const types=computed(()=>[...new Set(all.value.map(r=>r.type))])
const selected=computed(()=>selectAudits(all.value,{kind:kind.value,query:query.value}))
const counts=computed(()=>countAudits(selected.value))
const rows=computed(()=>selectAudits(selected.value,{mode:mode.value}))
const nPages=computed(()=>Math.max(1,Math.ceil(rows.value.length/7)))
const visible=computed(()=>rows.value.slice((page.value-1)*7,page.value*7))
const stamp=t=>formatStamp(t,props.zone)
const label=x=>x==null?'未知':x?'已允许':'已拦截'
const range=values=>values==null?'未记录':values.map(x=>levels[x]).join('、')||'均不允许'
const narrowed=computed(()=>mode.value!=='all'||query.value||kind.value)
function reset() {
  kind.value=''
  query.value=''
  mode.value='all'
}
watch([kind,query,mode],()=>{page.value=1;expanded.value=null})
watch(page,()=>{expanded.value=null})
watch(all,()=>{
  if (!types.value.includes(kind.value)) kind.value=''
  page.value=1
  expanded.value=null
})
</script>

<template>
  <div class="audit-view">
    <section class="pane">
      <header>
        <div>
          <h2>工具调用权限</h2>
          <small>按报告的系统标记判断工具权限，实际授权由后端执行。</small>
        </div>
        <span class="access" v-if="config"><Lock/>管理员访问已验证</span>
      </header>
      <div v-if="!config" class="empty">{{busy?'正在读取策略…':'无法读取权限策略。请确认已重启更新后的后端。'}}</div>
      <template v-else>
        <div class="policy-head policy-grid">
          <span>工具</span><span v-for="s in levels" :key="s">{{ s }}</span><span>要求报告</span>
        </div>
        <div v-for="rule in config.policies" :key="rule.type" class="policy-grid policy-row">
          <b>{{ taskTypes[rule.type] }}</b>
          <span v-for="(text,key) in levels" :key="key" :class="rule.allowed.includes(key)?'yes':'no'">
            <template v-if="rule.allowed.includes(key)"><CircleCheck/>允许</template>
            <template v-else><Remove/>禁止</template>
          </span>
          <span>{{ rule.requiresReport?'是':'否' }}</span>
        </div>
        <p v-if="!config.policies.length" class="empty">当前没有登记工具。</p>
        <div class="note">
          <b :class="{disabled:config.enabled!==true}">{{config.enabled==null?'队列状态未知':config.enabled?'任务队列已启用':'任务队列已关闭'}}</b>
          <small>上表为当前配置。未登记的工具默认禁止执行。</small>
        </div>
      </template>
    </section>

    <section class="pane">
      <header>
        <div><h2>调用审计</h2>
          <small>仅统计队列调用，最多读取最近 100 条。每次重试单独记录，执行失败也计入已允许。</small>
        </div>
        <span class="zone">{{zone==='UTC'?'UTC':'北京时间'}}</span>
      </header>
      <div class="filters">
        <div class="choices">
          <button v-for="(text,key) in modes" :key="key" :class="key" :aria-pressed="mode===key" @click="mode=key">
            {{text}} <b>{{audits?counts[key]:'—'}}</b>
          </button>
        </div>
        <div class="searches">
          <label><Search/><input type="search" v-model="query" maxlength="20" inputmode="numeric"
            aria-label="按审计、任务或报告编号查找" placeholder="审计/任务/报告号"/></label>
          <select v-model="kind" aria-label="按工具类型筛选">
            <option value="">全部工具</option>
            <option v-for="k in types" :key="k" :value="k">{{ taskTypes[k] }}</option>
          </select>
          <button class="link" v-if="narrowed" @click="reset">重置</button>
        </div>
      </div>
      <template v-if="visible.length">
        <div class="log-grid log-head" aria-hidden="true">
          <span>审计与工具</span><span>关联任务</span><span>策略决策</span><span>执行结果</span><span>记录时间</span><span></span>
        </div>
        <article v-for="r in visible" :key="r.id">
          <button class="log-grid entry" :aria-expanded="expanded===r.id" @click="expanded=expanded===r.id?null:r.id">
            <span class="job"><b>{{taskTypes[r.type]}}</b><small>审计 #{{r.id}}</small></span>
            <span class="number"><em>任务 </em>{{r.job?'#'+r.job:'—'}}</span>
            <span class="decision" :class="r.allowed==null?'':r.allowed?'permit':'deny'">{{label(r.allowed)}}</span>
            <span class="result" :class="r.status">{{results[r.status]}}</span>
            <small class="time">{{stamp(r.created)}}</small>
            <component :is="expanded===r.id?ArrowDown:ArrowRight"/>
          </button>
          <div class="expanded" v-if="expanded===r.id">
            <p>{{r.note}}</p>
            <dl>
              <div><dt>关联报告</dt><dd>{{r.report?'#'+r.report:'—'}}</dd></div>
              <div><dt>报告标记</dt><dd>{{levels[r.risk]||'未记录'}}</dd></div>
              <div><dt>已尝试次数</dt><dd>{{r.attempts??'—'}}</dd></div>
              <div><dt>当时策略允许范围</dt><dd>{{range(r.snapshot)}}</dd></div>
              <div><dt>最后更新</dt><dd>{{stamp(r.updated)}}</dd></div>
            </dl>
          </div>
        </article>
      </template>
      <div class="empty" role="status" v-else>
        <p v-if="busy">正在读取审计记录…</p>
        <p v-else-if="!audits">审计记录暂时无法读取，请点击上方重试。</p>
        <p v-else-if="narrowed">没有匹配记录。<button class="link" @click="reset">重置筛选</button></p>
        <template v-else>
          <b>暂无工具审计记录</b>
          <small>更新前的任务不会补录。{{config?.enabled===false?'当前队列已关闭，直连调用不在此处统计。':'有新任务通过队列进入授权环节后，点击刷新数据。'}}</small>
        </template>
      </div>
      <footer>
        <small aria-live="polite">{{audits?'共 '+rows.length+' 条':'数量未知'}} · 只读</small>
        <div class="pages" v-if="nPages>1">
          <button :disabled="page<=1" aria-label="上一页" @click="page--"><ArrowLeft/></button>
          {{page}} / {{nPages}}
          <button :disabled="page>=nPages" aria-label="下一页" @click="page++"><ArrowRight/></button>
        </div>
      </footer>
    </section>
  </div>
</template>
<style scoped src="../styles/audit-desk.css"></style>
