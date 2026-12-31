import { test } from 'node:test'
import assert from 'node:assert/strict'
import {accepted, empty} from '../src/features/chat/session.ts'
import {stream} from '../src/features/chat/api.ts'

test('accepting a draft preserves other chats and newer edits', () => {
  const session={...empty,drafts:{a:'one',b:'two'}}
  assert.deepEqual(accepted(session,'a','one',[]).drafts,{a:'',b:'two'})
  assert.equal(accepted(session,'a','old',[]).drafts.a,'one')
})
test('only submitted previews leave the composer', () => {
  const a=new File(['a'],'a'), b=new File(['b'],'b')
  const session={...empty,files:{'':[a,b]}}
  assert.deepEqual(accepted(session,'','text',[a]).files[''],[b])
})
test('stream handles split Unicode and multiple events per packet', async t => {
  const bytes=new TextEncoder().encode('{"delta":"കേരളം"}\n{"done":"complete"}\n')
  t.mock.method(globalThis,'fetch',async()=>new Response(new ReadableStream({
    start(c){ c.enqueue(bytes.slice(0,12)); c.enqueue(bytes.slice(12)); c.close() }
  })))
  const events=[]
  await stream('a',{},e=>events.push(e))
  assert.deepEqual(events,[{delta:'കേരളം'},{done:'complete'}])
})
test('premature stream end is reported',async t=>{
  t.mock.method(globalThis,'fetch',async()=>new Response('{"delta":"first"}\n'))
  await assert.rejects(stream('a',{},()=>{}),/interrupted/)
})
