import {test} from 'node:test'
import assert from 'node:assert/strict'
import {selection,modeOf} from '../src/features/map/analysisPlan.ts'

test('older plans retain annual date selection and true color',()=>{
  const plan={run_id:'old',snapshot:{capability:'historical_vegetation'},details:{
    observations:[{year:2021,date:'2021-02-01'},{year:2022,date:null},{year:2023,date:'2023-02-02'}]}}
  assert.equal(modeOf(plan),'quick')
  assert.deepEqual(selection(plan,'rgb'),{run:'old',left:2021,right:2023,compare:true,layer:'rgb',split:50,chart:'ndvi'})
})

test('monthly opens NDVI and pairs matching calendar months when available',()=>{
  const plan={run_id:'new',snapshot:{capability:'monthly_vegetation'},details:{available_periods:[202102,202202,202211]}}
  assert.equal(modeOf(plan),'detailed')
  assert.deepEqual(selection(plan,'rgb'),{run:'new',left:202102,right:202202,compare:false,layer:'ndvi',split:50,chart:'coverage'})
  plan.details.available_periods=[]
  assert.equal(selection(plan),null)
})

test('building history skips gaps and only opens presence overlays',()=>{
  const plan={run_id:'building',snapshot:{capability:'building_history'},details:{buildings:[
    {year:2021,date:'2021'},{year:2022,date:null},{year:2023,date:'2023'}]}}
  assert.equal(modeOf(plan),'buildings')
  assert.deepEqual(selection(plan,'rgb'),{run:'building',left:2021,right:2023,compare:true,layer:'presence',split:50,chart:'coverage'})
  plan.details.buildings=[]
  assert.equal(selection(plan),null)
})

import {choosePeriod} from '../src/features/map/periodSelection.ts'
test('timeline changes one side and swaps on collision without duplicating dates',()=>{
  assert.deepEqual(choosePeriod(2020,2023,true,'right',2021),{left:2020,right:2021})
  assert.deepEqual(choosePeriod(2020,2023,true,'left',2023),{left:2023,right:2020})
  assert.deepEqual(choosePeriod(202001,202302,false,'right',202302),{left:202302,right:202001})
})

test('complete building endpoints open Changes and missing endpoints preserve manual review',()=>{
  const plan={run_id:'r',snapshot:{request:{start_year:2020,end_year:2023}},details:{
    buildings:[{year:2020,date:'2020'},{year:2022,date:'2022'},{year:2023,date:'2023'}]}}
  assert.equal(selection(plan).layer,'changes')
  assert.equal(selection(plan).compare,false)
  plan.details.buildings[0].date=null
  assert.equal(selection(plan).layer,'presence')
})
