import {test} from 'node:test'
import assert from 'node:assert/strict'
import {activeRequest,reviewAfterSave} from '../src/features/chat/ndviReview.ts'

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
