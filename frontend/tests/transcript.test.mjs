import {test} from 'node:test'
import assert from 'node:assert/strict'
import {blank,PreviewGate,reconcile,recoveryText,stitch} from '../src/features/chat/transcript.ts'

test('previews accumulate without duplicating overlapping words or freezing mistakes',()=>{
  const first=reconcile(blank,'Compare vegetation in Carribean')
  assert.equal(first.stable,'')
  const next=reconcile(first,'Compare vegetation in Kerala between 2020')
  assert.deepEqual(next,{stable:'Compare vegetation in',pending:'Kerala between 2020'})
  const third=reconcile(next,'Compare vegetation in Kerala between 2020 and 2025.')
  assert.equal(third.stable,'Compare vegetation in Kerala between 2020')
  assert.equal(third.pending,'and 2025.')
  assert.equal(reconcile(third,''),third)
  assert.equal(reconcile(third,'Compare vegetation'),third)
  assert.equal(reconcile(third,'Compare vegetation in Kerala between 2020 and 2025, please').pending,'please')
})

test('preview gate ignores silence, steady hum, isolated click and concurrent work',()=>{
  for(const level of [0,90,800]){
    const gate=new PreviewGate()
    for(let n=1;n<=60;n++) assert.equal(gate.observe(n===20?2000:level,n*100,false),false)
  }
  const gate=new PreviewGate()
  for(let n=1;n<=20;n++) assert.equal(gate.observe(n%2?300:600,n*100,true),false)
  assert.equal(gate.observe(500,2100,false),true)
  for(let n=22;n<39;n++) assert.equal(gate.observe(n%2?300:600,n*100,false),false)
  assert.equal(gate.observe(500,3900,false),true)
})

test('slow inference backs off and falls back to final only after two consecutive slow results',()=>{
  const gate=new PreviewGate()
  gate.completed(2400,4000)
  for(let n=41;n<52;n++) assert.equal(gate.observe(n%2?300:600,n*100,false),false)
  assert.equal(gate.observe(500,5200,false),true)
  gate.completed(800,6000)
  gate.completed(2300,10000)
  assert.equal(gate.disabled,false)
  gate.completed(3000,15000)
  assert.equal(gate.disabled,true)
  for(let n=200;n<250;n++) assert.equal(gate.observe(n%2?300:600,n*100,false),false)
})

test('only agreed words can be offered for a substantially shorter nonempty final result',()=>{
  const stable='Compare vegetation for the same district between 2020 and 2025.'
  const preview={stable,pending:'Possibly misheard words'}
  assert.equal(recoveryText(preview,'Compare vegetation'),stable)
  assert.equal(recoveryText(preview,''),'')
  assert.equal(recoveryText(preview,stable),'')
  assert.equal(recoveryText(blank,stable),'')
})

test('sliding previews retain earlier speech and ignore a clipped leading word',()=>{
  const previous={stable:'Compare vegetation in Kerala',pending:'from 2020 to'}
  const joined=stitch(previous,'rala from 2020 to 2025.',1800,6000)
  assert.deepEqual(joined,{stable:'Compare vegetation in Kerala from 2020 to',pending:'2025.'})
  const next=stitch(joined,'2020 to 2025, please include rainfall.',3600,7800)
  assert.equal(next.stable,'Compare vegetation in Kerala from 2020 to 2025,')
  assert.equal(next.pending,'please include rainfall.')
  assert.equal(stitch(next,'',5400,9600),next)
  assert.equal(stitch(next,'unrelated words',5400,9600),next)
})

test('disjoint speech after silence is appended, even with repeated words',()=>{
  const earlier={stable:'Show Kerala',pending:'on a map'}
  const joined=stitch(earlier,'Show Kerala in detail',9000,7500)
  assert.equal(joined.pending,'on a map Show Kerala in detail')
})

test('first live request can run at 800ms with varying speech levels',()=>{
  const gate=new PreviewGate()
  for(let n=1;n<=7;n++) assert.equal(gate.observe(n%2?300:600,n*100,false),false)
  assert.equal(gate.observe(600,800,false),true)
})
