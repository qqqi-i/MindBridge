export const taskTypes = {
  EXCEL_REPORT:'写入 Excel 台账', CASE_CREATE:'创建风险个案',
  ALERT_SEND:'发送个案预警', RISK_ALERT:'发送风险预警', OTHER:'其他工具'
}
export const taskStates = {
  PENDING:'待处理', RUNNING:'执行中', SUCCESS:'已成功', DEAD:'已转死信', OTHER:'未知状态'
}

const validId = n => Number.isSafeInteger(n) && n>0 ? n : null
const code = (map, value) => typeof value==='string' && Object.hasOwn(map,value) ? value : 'OTHER'
const time = x => typeof x==='string' && /^\d{4}-\d\d-\d\d[T ]\d\d:\d\d(:\d\d(\.\d{1,9})?)?(Z|[+-]\d\d:?\d\d)?$/i.test(x)
  && Number.isFinite(Date.parse(x)) ? x : null

// 只保存已知原因的分类。后端异常和死信载荷可能带有文件路径、邮箱等原始信息。
const reasons = new Map([
  ['等待风险个案创建成功后再发送预警','等待个案创建'],
  ['等待 Excel 台账写入成功后再发送预警','等待台账写入'],
  ['邮件预警限流中，稍后重试','邮件限流，稍后重试'],
  ['服务重启后恢复未完成任务','服务重启后恢复']
])
export function reasonLabel(value) {
  if (typeof value!=='string'||!value.trim()) return ''
  if (reasons.has(value)) return reasons.get(value)
  if (/^RuntimeError: report \d+ not found$/.test(value)) return '未找到关联报告'
  if (/^(PermissionError|FileNotFoundError):/.test(value)) return '文件访问异常'
  if (/^(TimeoutError|ConnectTimeout|ReadTimeout):/.test(value)) return '操作超时'
  if (/^(ConnectionError|ConnectionRefusedError|ConnectionResetError):/.test(value)) return '连接异常'
  return '其他异常（已隐藏原文）'
}
function common(r) {
  return { id:validId(r.id), report:validId(r.reportId), kind:code(taskTypes,r.kind), created:time(r.createdAt) }
}
export function projectJob(r) {
  return {
    ...common(r), state:code(taskStates,r.status),
    attempts:Number.isSafeInteger(r.attempts) && r.attempts>=0 ? r.attempts : null,
    limit:validId(r.maxAttempts), dependency:validId(r.dependsOnJobId),
    earliest:time(r.runAfter), updated:time(r.updatedAt), reason:reasonLabel(r.lastError)
  }
}
export function projectLetter(r) {
  return { ...common(r), job:validId(r.jobId), reason:reasonLabel(r.reason) }
}

export function summary(jobs) {
  if (!Array.isArray(jobs)) return null
  const counts = {PENDING:0,RUNNING:0,SUCCESS:0,DEAD:0,OTHER:0}
  for (const job of jobs) counts[code(taskStates,job.state)]++
  return counts
}

export function filterQueue(items,{state='',kind='',query=''}={}) {
  const term = query.trim().replace(/^#/, '')
  return items.filter(item => (!state || item.state===state) && (!kind || item.kind===kind)
    && (!term || [item.id,item.job,item.report].some(x=> x != null && String(x)===term)))
}

export function linkedJob(letter, jobs) {
  if (!letter?.job || !letter.report || letter.kind==='OTHER') return null
  return jobs?.find(job=>job.id===letter.job && job.report===letter.report && job.kind===letter.kind) || null
}

export function dependencyOf(job,jobs) {
  if (!job?.dependency || !job.report || job.dependency===job.id) return null
  return jobs?.find(x=>x.id===job.dependency && x.report===job.report) || null
}

export function attemptText(job) {
  return (job.attempts??'—') + ' / ' + (job.limit??'—')
}

export function stateHint(job) {
  if (job.state==='SUCCESS') return ['ALERT_SEND','RISK_ALERT'].includes(job.kind)
    ? '后台已完成预警任务，实际送达情况取决于通知渠道和发送模式。'
    : '后台已将任务标为成功。'
  if (job.state==='DEAD') return '任务已停止自动重试。可在死信记录中按任务编号查找。'
  if (job.state==='RUNNING') return '任务已被调度，后台尚未记录最终结果。'
  if (job.state==='PENDING') return '等待调度。最早可执行时间不代表实际启动时间。'
  return '无法确认任务状态，请刷新后核对。'
}

// 每次触发前核对页面是否可见、是否有在途请求或详情对话框。
export function watchQueue(tick, canRead, clock=globalThis) {
  const timer=clock.setInterval(()=>{ if(canRead()) tick() },15000)
  return ()=>clock.clearInterval(timer)
}
