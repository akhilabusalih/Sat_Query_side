import {test} from 'node:test'
import assert from 'node:assert/strict'
import {activeRequest,elapsedTime,reviewAfterSave} from '../src/features/chat/ndviReview.ts'

test('elapsed time uses approval time across reopening and handles clock skew',()=>{
  assert.equal(elapsedTime(1000,66499),'1:05')
  assert.equal(elapsedTime(5000,1000),'0:00')
})

test('only unplanned or stale requests can advance after a fresh rectangle confirmation',()=>{
  for(const status of [undefined,'stale']){
    assert.equal(reviewAfterSave(status,true,true),true)
    assert.equal(reviewAfterSave(status,false,true),false)
    assert.equal(reviewAfterSave(status,true,false),false)
  }
  for(const status of ['pending','running','completed','failed','declined','interrupted']){
    assert.equal(reviewAfterSave(status,true,true),false)
  }
})

test('keep draft insertion out of active planning and restore it after a decision ends the workflow',()=>{
  for(const status of [undefined,'stale','pending','running']) assert.equal(activeRequest(status),true)
  for(const status of ['completed','failed','declined','interrupted']) assert.equal(activeRequest(status),false)
})

import {suggestYears} from '../src/features/chat/ndviReview.ts'
test('suggest only a supported overlap without extending the requested range',()=>{
  assert.deepEqual(suggestYears('2020','2025',true,2027),[2020,2023])
  assert.deepEqual(suggestYears('2010','2020',true,2027),[2016,2020])
  assert.deepEqual(suggestYears('2020','2025',false,2027),[2021,2025])
  for(const pair of [['2024','2025'],['2023','2025'],['','2022'],['2021','2020']])
    assert.equal(suggestYears(...pair,true,2027),null)
})
