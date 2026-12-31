import {test} from 'node:test'
import assert from 'node:assert/strict'
import {questions,readingIndex} from '../src/features/chat/navigation.ts'

test('question markers keep repeated requests distinct and only preview the matching answer',()=>{
  const messages=[
    {role:'user',run:'1',text:'Where?'},
    {role:'assistant',run:'1',text:'**Kerala**\n[map](https://example.com)'},
    {role:'user',run:'2',text:'Where?'},
    {role:'assistant',run:'3',text:'unrelated'},
    {role:'user',run:'4',text:'Why?'}
  ]
  assert.deepEqual(questions(messages),[
    {run:'1',question:'Where?',answer:'Kerala map'},
    {run:'2',question:'Where?',answer:''},
    {run:'4',question:'Why?',answer:''}
  ])
})

test('active question tracks top, jumps and bottom even with a short last answer',()=>{
  assert.equal(readingIndex([],0,0),-1)
  const offsets=[16,310,810,1050]
  assert.equal(readingIndex(offsets,0,900),0)
  assert.equal(readingIndex(offsets,294,900),1)
  assert.equal(readingIndex(offsets,800,900),2)
  assert.equal(readingIndex(offsets,899.6,900),3)
})
