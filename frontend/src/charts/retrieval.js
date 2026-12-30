// 只翻译项目内置文档。自定义文件名可能带有个人信息，不能直接展示。
const documents = new Map([
  ['academic-stress-and-burnout.md', '学业压力与倦怠'],
  ['adjustment-and-transition.md', '校园适应与转变'],
  ['anxiety-panic-grounding.md', '焦虑与情绪稳定'],
  ['campus-mental-health.md', '校园心理健康'],
  ['counselor-referral-and-resources.md', '咨询转介与校园资源'],
  ['exam-season-guidance.md', '考试季心理支持'],
  ['low-mood-depression-support.md', '低落情绪与日常支持'],
  ['privacy-boundaries-and-ethics.md', '隐私与伦理'],
  ['relationships-and-family.md', '人际关系与家庭'],
  ['risk-policy.md', '风险处置原则'],
  ['sleep-routine-self-care.md', '睡眠与自我照顾']
])

function sourceName(value) {
  if (typeof value !== 'string' || !value.trim()) return '来源未记录'
  return documents.get(value) || '其他来源'
}

export function projectKnowledge(items) {
  if (!Array.isArray(items) || items.some(x => !x || typeof x !== 'object' || Array.isArray(x))) return null
  return items.map(({chunk_id, source, score}) => ({
    chunk: Number.isSafeInteger(chunk_id) && chunk_id > 0 ? chunk_id : null,
    name: sourceName(source),
    score: Number.isFinite(score) ? score : null
  }))
}

export function statusOf(row) {
  if (!Array.isArray(row.evidence)) return 'unknown'
  return row.evidence.length ? 'found' : 'empty'
}

export const labels = {found:'有片段', empty:'无片段', unknown:'未记录'}

export function overview(rows) {
  const counts = {found:0, empty:0, unknown:0}
  const tally = new Map()
  let total = 0
  for (const row of rows) {
    counts[statusOf(row)]++
    for (const {name} of row.evidence || []) {
      total++
      tally.set(name, (tally.get(name) || 0) + 1)
    }
  }
  const known = counts.found + counts.empty
  const sources = Array.from(tally, ([name, count]) => ({name, count}))
    .sort((a,b) => b.count - a.count || a.name.localeCompare(b.name,'zh-CN'))
  return { counts, total, known, sources, ratio: known ? counts.found / known : null }
}

export function selectRows(rows, {kind='', state='', source=''} = {}) {
  return rows.filter(row => (!kind || row.kind === kind)
    && (!state || statusOf(row) === state)
    && (!source || row.evidence?.some(x => x.name === source)))
}

export function vectorLabel(k) {
  if (k?.enabled === false) return '未开启'
  if (k?.enabled !== true) return '—'
  if (k.available == null) return '已开启'
  return k.available ? '可用' : '不可用'
}

export function vectorNote(k) {
  if (!k || k.enabled == null) return '向量状态未知'
  if (!k.enabled) return '可用本地 BM25 检索'
  if (k.available == null) return '服务状态未知'
  if (!k.available) return '请检查向量服务配置'
  return k.vectors == null ? '索引数量未知' : '索引片段 ' + k.vectors + ' 条'
}
