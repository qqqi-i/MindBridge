<script setup>
import { computed, nextTick, ref } from 'vue'

const props = defineProps({ rename: { type:Function, required:true } })
const dialog = ref(null)
const field = ref(null)
const id = ref('')
const value = ref('')
const saving = ref(false)
const error = ref('')
const length = computed(() => Array.from(value.value.trim()).length)
const valid = computed(() => length.value > 0 && length.value <= 48)

async function show(item) {
  if (saving.value || dialog.value?.open) return
  id.value = item.id
  value.value = item.title
  error.value = ''
  await nextTick()
  dialog.value?.showModal()
  field.value?.focus()
  field.value?.select()
}
function clear() {
  id.value = ''
  value.value = ''
  error.value = ''
}
async function save(reset = false) {
  if (!id.value || saving.value || (!reset && !valid.value)) return
  saving.value = true
  error.value = ''
  try {
    const ok = await props.rename(id.value, reset ? null : value.value.trim())
    if (ok) dialog.value?.close()
  } catch (err) {
    error.value = ({
      403:'只能修改自己的学生对话。',
      404:'找不到这段对话，请关闭并刷新历史列表。',
      405:'后端还未加载重命名接口，请重启后端后重试。',
      409:'这段对话还没有首条消息，暂时无法恢复。',
      422:'请输入 1 至 48 个可见字符，名称不能换行。'
    })[err?.status] || '暂时无法确认保存结果，请检查后端连接后重试。'
  } finally {
    saving.value = false
  }
}
defineExpose({ show })
</script>

<template>
  <dialog ref="dialog" aria-labelledby="session-name-heading" @close="clear"
    @keydown.esc.stop @cancel="saving && $event.preventDefault()">
    <form @submit.prevent="save()">
      <h2 id="session-name-heading">重命名对话</h2>
      <label for="session-name">对话名称</label>
      <input id="session-name" ref="field" v-model="value" :readonly="saving" type="text"
        autocomplete="off" placeholder="例如，数据挖掘复习计划" aria-describedby="session-name-help"
        :aria-invalid="!valid" @input="error = ''"
        @keydown.enter="($event.isComposing || $event.keyCode === 229) && $event.stopPropagation()" />
      <div id="session-name-help" class="help">
        <span>请勿填写真实姓名、学号等隐私信息。</span>
        <span :class="{invalid:!valid}">{{ length }}/48</span>
      </div>
      <p v-if="error" class="invalid" role="alert">{{ error }}</p>
      <div class="actions">
        <button class="reset" type="button" :disabled="saving" @click="save(true)">恢复首句</button>
        <button type="button" :disabled="saving" @click="dialog.close()">取消</button>
        <button type="submit" class="confirm" :disabled="saving || !valid">{{ saving ? '保存中…' : '保存' }}</button>
      </div>
    </form>
  </dialog>
</template>

<style scoped>
dialog{width:min(410px,calc(100vw - 28px));max-width:none;max-height:90dvh;overflow:auto;
  border:1px solid var(--rule);border-radius:20px;padding:clamp(16px,4.5vw,26px);
  color:var(--ink);box-shadow:0 16px 56px #103f3730;margin:auto;background:#fcfefc}
dialog::backdrop{background:rgb(12 48 43 / 32%)}
h2{font-size:21px;margin:0 0 20px}
label{display:block;color:var(--muted);font-size:14px;font-weight:600}
input{display:block;width:100%;margin:6px 0;padding:11px 12px;border-radius:12px;
  border:1px solid #93b3a7;color:var(--ink);font-size:16px;background:#fff}
input:focus{outline:2px solid var(--sea);outline-offset:1px}
.help{color:var(--muted);font-size:12px;display:flex;gap:6px;justify-content:space-between}
.help span:last-child{white-space:nowrap}
.invalid{color:var(--err);font-size:13px}
p.invalid{margin-top:10px}
.actions{display:flex;align-items:center;gap:6px;margin-top:22px;flex-wrap:wrap}
button{font-size:14px;font-weight:600;min-height:42px;padding:0 13px;border-radius:11px}
.reset{color:var(--sea);margin-right:auto;padding-inline:4px}
button:hover:enabled{background:var(--mint)}
.confirm{background:var(--sea);color:white;padding-inline:19px}
.confirm:hover:enabled{background:var(--deep)}
</style>
