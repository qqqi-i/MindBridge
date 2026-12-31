// Memory only. The demo uses the same event and handoff contracts as the FastAPI client.
const sessions = new Map()
let nextId = 0
const now = () => new Date().toISOString()
const visitor = {
  demo: true, user: { username:'体验用户' }, selected: '',
  logout() { sessions.clear(); this.selected = '' }
}
export const useAuthStore = () => visitor
const short = s => [...s.replace(/\s+/g,' ')].slice(0,36).join('')
function fail(status) {
  throw Object.assign(new Error('体验会话状态已变化'), { status })
}
function find(id) {
  return sessions.get(id) ?? fail(404)
}

// Short, student-facing extracts adapted from app/knowledge. Rank evidence using
// distinct matching keywords and carry the prior topic through short follow-ups.
const library = [
  ['考试季心理支持','考试 期末 复习 考前 成绩 考研 挂科',
    '临近考试，面对一堆复习任务，确实很难决定从哪儿下手。先列出最近的两场考试，选一门，把最没把握的一章拆成一个小任务。你想先从哪门课开始？',
    '试着写下一道你想弄明白的题，再标出卡住的步骤。只做十分钟也可以，做完再决定下一步。'],
  ['学业压力与拖延','学习 压力 学业 论文 作业 拖延 焦虑 忙 任务 学不进去',
    '事情挤在一起的时候，很容易感觉每一件都得马上完成。先把任务分成今天要做、本周要做、可以暂缓三类。今天最想完成的一件事是什么？',
    '把刚想到的任务缩小到十分钟内能开始的一步，比如打开文档写个标题，或只做一道题。做完后可以停下来歇一会儿。'],
  ['睡眠与作息','睡不 睡眠 失眠 睡觉 早醒 熬夜 作息 多梦',
    '夜里没休息好，白天也会很辛苦。你可以把睡前最牵挂的事先记在纸上，明天再看。最近是入睡难，还是夜里容易醒？',
    '如果躺下时脑子还在转，可以先放下手机，把明天要做的事情写成一张短清单。如果持续影响白天的生活，请尽早向学校心理中心或医生求助。'],
  ['情绪低落与日常支持','低落 伤心 抑郁 难过 孤独 难受 想哭 麻木 没动力',
    '谢谢你愿意说出来。今天可以先不用强打精神。你愿意聊聊这种感觉是什么时候出现的吗？',
    '觉得没力气时，试着给自己留一个很小的选择，比如喝一杯水，或找信任的人说几句话。现在更想选哪个？'],
  ['人际关系与沟通','朋友 同学 室友 家人 家庭 父母 宿舍 冲突 吵架',
    '在人际关系里有委屈时，被听见很重要。可以先说说具体发生了什么，再聊你希望对方理解的感受。',
    '如果愿意沟通，可以从“当这件事发生时，我感到……我希望……”开始。选择彼此都平静的时间，再谈谈可以一起做的调整。'],
  ['校园资源与求助','咨询 辅导员 人工 求助 老师 心理中心 诊断 用药',
    '这个体验页没有真人值守，也不能诊断或给出用药建议。需要实际帮助时，可以通过学校官方渠道联系心理中心，或向专业医生咨询。',
    '可以提前记下最困扰你的事、持续了多久、影响了哪些日常活动。向老师或专业人员求助时，不必一次把所有经历说完。'],
  ['自我觉察与倾听','了解自己 聊聊 聊天 开心 快乐 分享',
    '我们可以从今天的一个小片段聊起。有没有哪个瞬间让你觉得自己被理解了，或想多停留一会儿？',
    '回到那个瞬间，试着用一个词描述你当时的心情。你希望这样的时刻多一点，还是希望有些地方不同？']
]

function assess(input, prior) {
  const text = input.normalize('NFKC').toLowerCase().replace(/[\s\p{P}]/gu,'')
  // Simplified routing for the demonstration, never a clinical assessment.
  const urgent = /自杀|自残|自伤|轻生|不想活|结束.{0,4}生命|伤害我?自己|想死|活不下去|想跳楼|无法保证.{0,4}安全|伤害他人|suicid|selfharm|killmyself|wanttodie/.test(text)
    || (prior?.level === 'HIGH' && /控制不住|冲动|还想|更强|不安全|撑不住/.test(text))
  if (urgent) return { level:'HIGH', source:'风险等级策略', route:'安全提醒',
    answer:'谢谢你说出这些。如果你或他人正面临危险，请立即联系当地紧急服务，并请身边可信任的人陪伴你。这个页面没有真人值守，无法代为求助。请优先寻求现实中的帮助。' }
  const ongoing = /无法上课|缺课|吃不下|没法上课|影响.{0,4}(生活|学习|上课)|撑不住|崩溃|绝望/.test(text)
    || (/一直|长期|连续|总是|每天|持续|反复|几周/.test(text) && /低落|压力|睡不|失眠|焦虑|孤独|痛苦/.test(text))
  const level = ongoing ? 'MEDIUM' : 'LOW'
  const referral = ongoing ? '\n\n如果这已经影响你的日常生活，请尽快联系学校心理中心或身边可信任的老师。' : ''
  let best = 0, topic = null
  for (const article of library) {
    const score = article[1].split(' ').reduce((n, term) => n + (text.includes(term) ? term.length : 0), 0)
    if (score > best) { best = score; topic = article }
  }
  if (/^(谢谢你?|多谢|你好|嗨|在吗|hi|hello)$/.test(text)) {
    return { level, route:'日常交流', source:'', answer:/谢/.test(text) ? '不客气。' : '你好，我是心屿。今天想聊些什么？' }
  }
  if (!topic && text.length < 30) topic = library.find(item => item[0] === prior?.source)
  const source = topic?.[0] ?? ''
  const followup = source && prior?.source === source && !prior?.followup
  const answer = topic ? topic[followup ? 3 : 2] : '谢谢你愿意分享。这是校园情境的模拟对话。可以试试聊学习压力、睡眠或人际关系，最近更想聊哪一件？'
  return { level, route:topic ? '情境支持' : '日常交流', source, followup, answer:answer + referral }
}

function respond(message, sessionId) {
  const text = message.trim()
  if (!text || text.length > 1200) fail(422)
  const id = sessionId || String(++nextId)
  const thread = sessionId ? find(id) : {
    sessionId:id, title:short(text), messages:[], handoff:{status:'OPEN', messages:[], notes:[]}
  }
  if (thread.handoff.status === 'ACKNOWLEDGED') fail(409)
  thread.trace = assess(text, thread.trace)
  thread.updated = now()
  thread.messages.push({role:'USER',content:text},{role:'ASSISTANT',content:thread.trace.answer})
  sessions.delete(id)
  sessions.set(id,thread)
  return thread
}

export async function sendChat(_, message, sessionId, onPacket) {
  const thread = respond(message, sessionId)
  const id = thread.sessionId
  onPacket('meta',{sessionId:id})
  for (const content of thread.trace.answer.match(/[\s\S]{1,9}/gu)) {
    if (!sessions.has(id)) return
    onPacket('token',{sessionId:id,content})
    await new Promise(resolve => setTimeout(resolve,23))
  }
  onPacket('done',{sessionId:id})
}

export async function updateChatTitle(_, id, value) {
  const thread = find(id)
  const title = value == null ? short(thread.messages[0].content) : value.trim()
  if (!title || [...title].length > 48 || /[\r\n]/.test(title)) fail(422)
  thread.title = title
  return title
}

function handoff(id, admin) {
  const {status, at, summary, messages, notes} = find(id).handoff
  const active = status === 'ACKNOWLEDGED'
  const common = {id, active, messages:messages.slice()}
  return admin ? {...common, status, mine:!!at, at, summary, notes:notes.slice()} : common
}

export async function load(_, path) {
  if (path === 'agent/status') return {provider:'mock'}
  if (path === 'chat/sessions') return [...sessions.values()].reverse().map(({sessionId,title}) => ({sessionId,title}))
  const match = /^(chat\/sessions|admin\/cases)\/(\d+)(\/handoff)?$/.exec(path)
  if (!match) fail(404)
  if (match[3]) {
    if (match[1] === 'chat/sessions' && find(match[2]).handoff.status === 'OPEN') return {messages:[],active:false}
    return handoff(match[2], match[1] === 'admin/cases')
  }
  const {sessionId,title,messages} = find(match[2])
  return {sessionId,title,messages:messages.slice()}
}

export async function postHandoff(_, path, payload) {
  const match = /^(chat\/sessions|admin\/cases)\/(\d+)\/handoff$/.exec(path)
  if (!match) fail(404)
  const [,kind,id] = match
  const admin = kind === 'admin/cases'
  const thread = find(id), box = thread.handoff
  const action = admin ? payload.action : 'send'
  if (!admin && payload.id !== id) fail(409)
  if (action === 'claim' && box.status === 'OPEN') {
    box.at = now()
    box.status = 'ACKNOWLEDGED'
  } else {
    if (box.status !== 'ACKNOWLEDGED') fail(409)
    const text = payload.text?.trim()
    if (!text || text.length > 500) fail(422)
    const at = now()
    if (action === 'send') {
      box.messages.push({id:box.messages.length+1,side:admin?'staff':'student',text,at})
    } else if (action === 'note') {
      box.notes.push({id:box.notes.length+1,actor:'模拟管理员',text,at})
    } else if (action === 'close' && payload.seen === (box.messages.at(-1)?.id ?? 0)) {
      box.status = 'CLOSED'
      box.summary = text
    } else fail(409)
  }
  thread.updated = now()
  return handoff(id,admin)
}

export function cases() {
  return [...sessions.values()].reverse().map(({sessionId,title,trace,updated,handoff}) => ({
    id:sessionId, title, level:trace.level, source:trace.source, route:trace.route,
    status:handoff.status, updated
  }))
}

export function exampleCase() {
  return respond('最近连续几周睡不好，白天没法上课。').sessionId
}
