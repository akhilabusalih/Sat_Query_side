import { test } from 'node:test'
import assert from 'node:assert/strict'
import {empty, submit} from '../src/features/chat/session.ts'

test('independent messages and drafts across new and existing chats', () => {
  const first = submit({...empty, drafts: {'': 'Roads'}}, '', 'a')
  const second = submit({...first, drafts: {a:'pending', '':'Trees'}}, '', 'b')
  assert.equal(second.drafts.a, 'pending')
  const updated = submit({...second, drafts: {...second.drafts,b:'another'}}, 'a', 'a')
  assert.deepEqual(updated.chats.map(c => c.messages.map(m=>m.text)), [['Trees'],['Roads','pending']])
  assert.equal(updated.drafts.b, 'another')
  assert.equal(updated.drafts.a, '')
})
test('attachments stay with the submitted message and other drafts survive', () => {
  const file = new File(['sample'], 'scene.png')
  const sent = submit({...empty, files:{'':[file],other:[file]}}, '', 'a')
  assert.equal(sent.chats[0].title, file.name)
  assert.equal(sent.chats[0].messages[0].files[0], file)
  assert.deepEqual(sent.files[''], [])
  assert.equal(sent.files.other[0], file)
})
test('blank draft creates no entry', () => {
  assert.equal(submit({...empty, drafts:{'':'  '}}, '', 'a').chats.length, 0)
})
