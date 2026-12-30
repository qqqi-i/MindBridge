import { taskTypes } from './toolQueue.js'

export const levels = { LOW:'低风险', MEDIUM:'中风险', HIGH:'高风险' }
export const results = {
  SUCCESS:'执行成功', FAILED:'执行失败', BLOCKED:'未执行', AUTHORIZED:'待确认',
  INTERRUPTED:'执行中断', OTHER:'结果未知'
}
const types=Object.keys(taskTypes).filter(k=>k!=='OTHER')
const kind=x=>types.includes(x)?x:'OTHER'
const validId=n=>Number.isSafeInteger(n)&&n>0?n:null
const stamp=x=>typeof x==='string' && /^\d{4}-\d\d-\d\d[T ]\d\d:\d\d(:\d\d(\.\d{1,9})?)?(Z|[+-]\d\d:?\d\d)?$/i.test(x)
  && Number.isFinite(Date.parse(x))?x:null
const flag=x=>typeof x==='boolean'?x:null
const risks=x=>Array.isArray(x)&&x.every(t=>typeof t==='string'&&Object.hasOwn(levels,t))
  ? Object.keys(levels).filter(t=>x.includes(t)) : null

export function projectPolicies(data) {
  if (!Array.isArray(data?.policies)) throw new TypeError('策略列表缺失')
  const names=new Set()
  const policies=data.policies.map(item=>{
    const type=kind(item?.name)
    const allowed=risks(item?.allowedRisks)
    if (type==='OTHER'||!allowed||names.has(type)||flag(item.requiresReport)===null)
      throw new TypeError('策略数据无法识别')
    names.add(type)
    return {type,allowed,requiresReport:item.requiresReport}
  })
  return {enabled:flag(data.queueEnabled),policies}
}

// 仅取策略快照中的已知枚举。审计载荷、异常原文和策略说明均不进入页面状态。
export function projectAudit(r) {
  const payload=r.payload??{}
  const allowed=flag(r.allowed), type=kind(r.toolName)
  const code=typeof r.status==='string'&&Object.hasOwn(results,r.status)?r.status:'OTHER'
  const status=allowed==null || (allowed && code==='BLOCKED') || (!allowed && code!=='BLOCKED') ? 'OTHER' : code
  const policy=kind(r.policy)
  const snapshot=policy===type && type!=='OTHER' && payload.policy?.name===type ? risks(payload.policy.allowed_risks) : null
  const risk=typeof payload.riskLevel==='string'&&Object.hasOwn(levels,payload.riskLevel)?payload.riskLevel:null
  const attempts=Number.isSafeInteger(payload.attempts)&&payload.attempts>=0 ? payload.attempts : null
  let note='未能核对本条记录的执行结果。'
  if (status==='BLOCKED') {
    if (type==='OTHER'&&r.policy==='unknown') note='未登记的工具，策略拒绝调用。'
    else if (r.reason==='工具执行需要心理报告，但未找到 report') note='未找到所需报告，策略拒绝调用。'
    else if (snapshot && risk && !snapshot.includes(risk)) note='报告等级不在当时策略允许的范围内。'
    else note='策略未授权，工具未执行。'
  }
  if (status==='FAILED') note='策略已允许本次调用，工具执行失败。请按任务编号核对重试情况。'
  if (status==='AUTHORIZED') note='已登记授权，尚无最终执行结果。'
  if (status==='INTERRUPTED') note='服务重启时本次调用尚未记录结果，需核对后续任务。'
  if (status==='SUCCESS') note=['ALERT_SEND','RISK_ALERT'].includes(type)?
    '后台已完成本次调用。实际送达情况取决于通知渠道和发送模式。':'后台已完成本次调用。'
  return {id:validId(r.id),job:validId(r.jobId),report:validId(r.reportId),type,status,allowed,
    risk,snapshot,attempts,note,created:stamp(r.createdAt),updated:stamp(r.updatedAt)}
}
export function countAudits(list) {
  return {all:list.length,allow:list.filter(x=>x.allowed===true).length,
    block:list.filter(x=>x.allowed===false).length,fail:list.filter(x=>x.status==='FAILED').length}
}
export function selectAudits(list,{query='',kind='',mode='all'}={}) {
  const value=query.trim().replace(/^#/,'')
  return list.filter(x=>(!kind||x.type===kind) &&
    (!value||[x.id,x.job,x.report].some(n=>n!=null&&String(n)===value))&&
    (mode==='all'||(mode==='allow'&&x.allowed===true)||(mode==='block'&&x.allowed===false)||(mode==='fail'&&x.status==='FAILED')))
}
