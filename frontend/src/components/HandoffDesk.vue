<script setup>
import { computed, nextTick, onMounted, onBeforeUnmount, reactive, ref } from 'vue'
import {load,postHandoff} from '../api/xinyu.js'
import {formatStamp} from '../composables/useAdminDesk.js'

const props=defineProps({identity:[Number,String],admin:Boolean,auth:Object,zone:{type:String,default:'Asia/Shanghai'}})
const emit=defineEmits(['expired','state','changed'])
const path=(props.admin?'admin/cases/':'chat/sessions/')+encodeURIComponent(props.identity)+'/handoff'
const info=ref(null), error=ref(''), busy=ref(false), refreshing=ref(false), notice=ref('')
const action=ref(props.admin?'note':'send'), log=ref(null), expanded=ref(false)
const drafts=reactive({note:'',send:'',close:''})
const last=computed(()=>info.value?.messages.at(-1)?.id || 0)
const working=computed(()=>props.admin?info.value?.mine&&info.value?.status==='ACKNOWLEDGED':info.value?.active)
const closed=computed(()=>props.admin?info.value?.status==='CLOSED':info.value?.id&&!info.value.active)
const canTake=computed(()=>['OPEN','ALERT_SENT'].includes(info.value?.status))
const tabs={note:'内部跟进', send:'给学生留言', close:'结案'}
const hints={note:'仅接手人可见。记录本次跟进，不会发给学生。', send:'此条留言学生可见。仅使用虚构内容。', close:'请确认已查看最新留言。结案后恢复 AI，结案说明仅内部可见。'}
const labels={note:'保存跟进',send:props.admin?'发给学生':'发送留言',close:'确认结案'}
let ticket=0, timer, gone=false, retry=null
const seen=ref(0)
function select(mode) {
  action.value=mode
  seen.value=last.value
  notice.value=''
}
function update(data) {
  const was=last.value
  if(info.value?.id && info.value.id!==data.id) {
    drafts.send=''
    retry=null
    expanded.value=false
  }
  info.value=data
  if(!props.admin) emit('state',!!data.active)
  if(last.value!==was) nextTick(()=>{if(log.value) log.value.scrollTop=log.value.scrollHeight})
}
function fail(e) {
  if([401,403].includes(e?.status)) { emit('expired'); return }
  error.value=e?.status===409?'有新的留言或状态变化，请刷新后核对。':e?.status===422?'请检查输入内容。':'状态未确认，请刷新核对后再试。'
}
async function refresh(manual=false) {
  if(gone||busy.value||refreshing.value||(!manual && typeof document!=='undefined' && document.hidden)) return
  const seq=++ticket
  refreshing.value=true
  try {
    const data=await load(props.auth,path)
    if(seq!==ticket) return
    update(data)
    if(manual || !error.value || !props.admin) error.value=''
  } catch(e) { if(seq===ticket) fail(e) }
  finally { if(seq===ticket) refreshing.value=false }
}
async function submit(op) {
  if(gone||busy.value||error.value) return
  const text=drafts[op]?.trim()
  const data=props.admin?{action:op}:{id:info.value.id}
  if(op!=='claim') {
    if(!text||!working.value) return
    data.text=text
    if(op==='close') data.seen=seen.value
    if(op==='send') {
      if(retry?.text!==text) retry={text,key:crypto.randomUUID()}
      data.key=retry.key
    }
  }
  const seq=++ticket
  refreshing.value=false
  busy.value=true
  notice.value=''
  try {
    const result=await postHandoff(props.auth,path,data)
    if(seq!==ticket) return
    update(result)
    if(op!=='claim') drafts[op]=''
    if(op==='send') retry=null
    notice.value=({note:'已保存内部跟进',send:'留言已发送',claim:'已接手本对话',close:'已结案'})[op]
    if(props.admin) emit('changed')
  } catch(e) { if(seq===ticket) fail(e) }
  finally { if(seq===ticket) busy.value=false }
}
onMounted(()=>{ refresh(true); timer=setInterval(()=>refresh(),6000) })
onBeforeUnmount(()=>{ gone=true; ++ticket; clearInterval(timer) })
</script>
<template>
  <section class="handoff" :class="{student:!admin}" v-if="admin||working||closed||error">
    <header>
      <strong>{{admin?'人工跟进':working?'人工留言 · 本对话暂停 AI':'人工跟进已结束 · AI 已恢复'}}</strong>
      <button type="button" v-if="!admin && closed" @click="expanded=!expanded">{{expanded?'收起':'查看留言'}}</button>
      <button type="button" v-else :disabled="busy||refreshing" @click="refresh(true)">刷新</button>
    </header>
    <div v-if="error" role="alert">{{error}} <button type="button" @click="refresh(true)">重新读取</button></div>
    <template v-if="admin && info">
      <template v-if="canTake">
        <p>接手后，仅此对话切换到本地人工留言。已开始的 AI 回复可能继续完成。</p>
        <button type="button" class="primary" :disabled="busy||!!error" @click="submit('claim')">确认接手此对话</button>
      </template>
      <p v-else-if="!info.mine">{{closed?'本个案已结案。':'已有其他管理员接手。'}}</p>
      <template v-else>
        <p>{{closed?'已结案':'由我跟进'}} · {{formatStamp(info.at,zone)}} 接手</p>
        <p v-if="info.summary">{{info.summary}}</p>
      </template>
    </template>
    <p v-if="!admin && working">{{auth?.demo ? '人工留言由你在管理端模拟回复。请只填写虚构内容。' : '仅发送给接手人员，约每 6 秒更新。非实时服务，请勿填写个人信息。'}}</p>
    <template v-if="working || (closed && (admin?info.mine:expanded))">
      <div class="mail" role="log" ref="log">
        <p v-if="!info.messages.length">暂时没有人工留言</p>
        <article v-for="m in info.messages" :key="m.id">
          <small>{{m.side==='staff'?'接手人员':'学生'}} · {{formatStamp(m.at,zone)}}</small>
          <div>{{m.text}}</div>
        </article>
      </div>
      <template v-if="working">
        <div v-if="admin" class="modes"><button type="button" v-for="(label,op) in tabs" :key="op" :aria-pressed="action===op" :disabled="busy" @click="select(op)">{{label}}</button></div>
        <p v-if="admin">{{hints[action]}}</p>
        <textarea v-model="drafts[action]" maxlength="500" :disabled="busy" :aria-label="admin?tabs[action]:'人工留言'" rows="2" :placeholder="admin?tabs[action]+'，限 500 字':'写给接手人员的留言…'"></textarea>
        <div class="submit"><small role="status">{{notice}}</small>
          <button v-if="action==='close'&&last!==seen" type="button" @click="select('close')">有新留言，点此确认已读</button>
          <button v-else type="button" class="primary" :disabled="busy||!!error||!drafts[action].trim()" @click="submit(action)">{{busy?'提交中…':labels[action]}}</button>
        </div>
      </template>
      <details v-if="admin && info.notes.length" open>
        <summary>内部跟进 · 最近 {{info.notes.length}} 条</summary>
        <article v-for="n in info.notes" :key="n.id"><small>{{n.actor}} · {{formatStamp(n.at,zone)}}</small><div>{{n.text}}</div></article>
      </details>
    </template>
  </section>
</template>
<style scoped>
.handoff{--tone:#235fa3;margin-top:16px;border:1px solid #d8e4ef;border-radius:16px;padding:16px;color:#203e59;font:14px/1.6 system-ui,sans-serif;background:white;overflow-wrap:anywhere;text-align:left}
.handoff.student{--tone:#136c60;color:#174d44;max-height:47dvh;overflow:auto;overscroll-behavior:contain;margin:0 auto 6px;border-color:#c9e1d8;padding:10px 14px}
.handoff header,.submit,.modes{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap}
.handoff button{border-radius:9px;font:inherit;cursor:pointer;background:#f1f6f8;color:var(--tone);border:1px solid transparent;padding:6px 11px}
.handoff button.primary,.handoff button[aria-pressed=true]{background:var(--tone);color:white}
.handoff button:disabled{opacity:.5;cursor:default}
.handoff p,.handoff small{font-size:13px;color:#526877;line-height:1.55;margin:7px 0}
.handoff textarea{box-sizing:border-box;display:block;width:100%;border:1px solid #acc5ca;font:inherit;color:inherit;background:white;resize:vertical;border-radius:10px;padding:10px;margin:6px 0;min-height:60px}
.mail{max-height:190px;overflow:auto;overscroll-behavior:contain;margin:9px 0;background:#f4f8fa;border-radius:12px;padding:4px 12px}
.student .mail{max-height:16dvh;background:#eff8f5}
.handoff article{padding:6px 0;white-space:pre-wrap}
.handoff article+article{border-top:1px solid #dce8eb}
.modes{justify-content:flex-start}.handoff summary{cursor:pointer;color:var(--tone);font-weight:600;margin-top:14px}
[role=alert]{color:#963f23}
@media(max-height:580px){.handoff.student{max-height:60dvh}}
</style>
