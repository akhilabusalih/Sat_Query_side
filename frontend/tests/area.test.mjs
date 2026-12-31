import {test} from 'node:test'
import assert from 'node:assert/strict'
import {measure,rectangle,locate,parseBoundary} from '../src/features/map/area.ts'

test('sample is small enough and reverse corners preserve area',()=>{
  const a=[9.48,76.34], b=[9.50,76.36]
  const r=measure(rectangle(a,b))
  assert.ok(Math.abs(r.km-4.878)<.01)
  assert.equal(r.error,'')
  assert.ok(Math.abs(r.km-measure(rectangle(b,a)).km)<1e-7)
})
test('rejects large, crossed, degenerate and unsupported polygons',()=>{
  for(const p of [rectangle([1,1],[2,2]),[[0,0],[1,1],[0,1],[1,0]],rectangle([0,0],[0,1]),rectangle([80,0],[86,1]),rectangle([0,-179],[1,179])]){
    assert.ok(measure(p).error)
  }
})
test('single GeoJSON ring uses longitude first and requires explicit confirmation',()=>{
  const ring=[[76,9],[76.01,9],[76,9.01],[76,9]]
  const read=coordinates=>parseBoundary(JSON.stringify({type:'Polygon',coordinates}))
  const data=read([ring])
  assert.deepEqual(data.points[0],[9,76])
  assert.equal(data.confirmed,false)
  assert.throws(()=>read([ring,ring]))
  assert.throws(()=>read([ring.slice(0,-1)]))
})
test('local place and coordinate search',()=>{
  assert.deepEqual(locate('kochi'),[9.973,76.275])
  assert.deepEqual(locate('9.3, 76.31'),[9.3,76.31])
  for(const s of ['90,0','20,','unknown','toString']) assert.equal(locate(s),undefined)
})
