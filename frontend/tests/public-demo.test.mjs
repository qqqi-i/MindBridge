import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  useAuthStore, sendChat, load, postHandoff, exampleCase, cases, updateChatTitle
} from '../src/demo/session.js'

function start(t) {
  const auth = useAuthStore()
  t.mock.method(globalThis, 'fetch', () => assert.fail('体验模式不应发出网络请求'))
  t.after(() => auth.logout())
  return auth
}

async function chat(auth, message, sessionId) {
  const packets = []
  await sendChat(auth, message, sessionId, (kind, data) => packets.push({kind, ...data}))
  const id = packets[0].sessionId
  assert.equal(packets[0].kind, 'meta')
  assert.equal(packets.at(-1).kind, 'done')
  assert.ok(packets.every(p => p.sessionId === id))
  const reply = packets.slice(1, -1).map(p => p.content).join('')
  const history = (await load(auth, 'chat/sessions/' + id)).messages
  assert.deepEqual(history.slice(-2), [
    {role:'USER', content:message}, {role:'ASSISTANT', content:reply}
  ])
  return { id, reply }
}

test('体验对话按关键词选取知识，短追问保留话题，紧急信号优先', async t => {
  const auth = start(t)
  const { id, reply } = await chat(auth, '期末考试快到了，复习不完')
  assert.equal(cases()[0].source, '考试季心理支持')
  assert.equal(cases()[0].level, 'LOW')
  assert.match(reply, /考试/)
  const next = await chat(auth, '数学', id)
  assert.match(next.reply, /题/)
  assert.notEqual(next.reply, reply)
  const urgent = await chat(auth, '我因为考试不想活了', id)
  assert.equal(cases()[0].level, 'HIGH')
  assert.match(urgent.reply, /紧急服务/)
  assert.match(urgent.reply, /没有真人值守/)
})

test('学生端和管理端共享本页个案，接手后可互发留言，结案后可继续对话', async t => {
  const auth = start(t)
  const id = exampleCase()
  auth.selected = id
  const admin = 'admin/cases/' + id + '/handoff'
  const student = 'chat/sessions/' + id + '/handoff'
  assert.equal(cases()[0].level, 'MEDIUM')
  assert.equal((await load(auth, student)).id, undefined)
  await postHandoff(auth, admin, { action:'claim' })
  assert.equal((await load(auth, student)).active, true)
  await assert.rejects(chat(auth, '暂时中止', id), { status:409 })
  await postHandoff(auth, admin, { action:'note', text:'仅管理端' })
  await postHandoff(auth, admin, { action:'send', text:'模拟老师回复' })
  const studentBox = await postHandoff(auth, student, { id, text:'模拟学生留言' })
  assert.equal(studentBox.notes, undefined)
  const box = await load(auth, admin)
  assert.equal(box.notes[0].text, '仅管理端')
  assert.deepEqual(box.messages.map(m => m.side), ['staff', 'student'])
  assert.deepEqual(box.messages, studentBox.messages)
  await assert.rejects(postHandoff(auth, admin, { action:'close', seen:1, text:'未读' }), { status:409 })
  await postHandoff(auth, admin, { action:'close', seen:2, text:'模拟完成' })
  assert.equal((await load(auth, student)).active, false)
  assert.equal((await load(auth, student)).summary, undefined)
  assert.equal(cases()[0].status, 'CLOSED')
  assert.match((await chat(auth, '和室友吵架了', id)).reply, /人际关系/)
})

test('体验记录支持改名和恢复，清空后不能通过旧编号访问', async t => {
  const auth = start(t)
  const id = exampleCase()
  auth.selected = id
  const title = cases()[0].title
  await updateChatTitle(auth, id, '模拟对话')
  assert.equal((await load(auth, 'chat/sessions'))[0].title, '模拟对话')
  assert.equal(await updateChatTitle(auth, id, null), title)
  auth.logout()
  assert.equal(auth.selected, '')
  assert.deepEqual(cases(), [])
  assert.deepEqual(await load(auth, 'chat/sessions'), [])
  await assert.rejects(load(auth, 'chat/sessions/' + id), { status:404 })
  await assert.rejects(load(auth, 'admin/cases/' + id + '/handoff'), { status:404 })
})
