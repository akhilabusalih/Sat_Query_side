import {BuildingReport} from './BuildingReport'
import {useEffect, useState} from 'react'
import type {Viewer} from './useGeography'
import {api} from '../chat/api'

import {modeOf,selection,type Mode,type Plan} from './analysisPlan'

export function ModePicker({mode,onChange}:{mode:Mode;onChange:(value:Mode)=>void}){
  return <div className="ndvi-mode">
    <label>Analysis mode
      <select value={mode} onChange={e=>onChange(e.target.value as Mode)}>
        <option value="quick">Quick comparison</option>
        <option value="detailed">Detailed analysis</option>
        <option value="buildings">Building history · Experimental</option>
      </select>
    </label>
    <p>{mode==='buildings'?'Google annual estimates · 2016–2023. Cross-check a suitable local pair if available.':mode==='quick'?'One usable image per year, January–March.':
      'Monthly composites from all usable images, January–December. This can take much longer and use more disk space.'}</p>
  </div>
}

export function Review({plan}:{plan:Plan}) {
  const {snapshot,details,run_id}=plan
  const {aoi,seasonal_policy:season,data_quality_requirements:q}=snapshot.request
  const outcome=details?.outcome
  if(modeOf(plan)==='buildings') return <BuildingReport plan={plan}/>
  const monthly=modeOf(plan)==='detailed'
  return <>
    <p>Sentinel-2 · {snapshot.collection} · {snapshot.resolution_m} m · Workflow v{snapshot.version}</p>
    <p>West, south, east, north · {aoi.bounds_wgs84.join(', ')}</p>
    {monthly?<p>Detailed analysis · January–December each year. Screen all scenes and take the median
      greenness at each location each month. Area means require at least 80% valid coverage and complete processing.
      Downloads and processing may take a long time.</p>:<p>Quick comparison · {season.start_month_day} to {season.end_month_day} each year (MM-DD) · Up to {q.candidate_limit} candidates per year.
      Required valid coverage {q.minimum_year_valid_coverage*100}% yearly and {q.minimum_common_valid_coverage*100}% in common.</p>}
    {plan.status==='pending' && <p>Approval sends bounds and dates to Earth Search ({new URL(snapshot.provider).hostname})
      and downloads imagery for local processing. Chat messages stay local.</p>}
    {plan.progress && <div role="status">
      <p>{plan.progress.stage} · {plan.progress.completed}/{plan.progress.total} months processed · {plan.progress.screened} scenes screened</p>
      <progress value={plan.progress.completed} max={plan.progress.total}/>
    </div>}
    {plan.status==='stale' && <p>The saved area changed. Review a new plan.</p>}
    {monthly && outcome && <>
      <strong>{outcome.available_count}/{outcome.requested_count} monthly maps · {outcome.means} area averages</strong>
      <p>{outcome.usable} of {outcome.screened} scenes had usable pixels. {outcome.failed} failed.</p>
      {!!outcome.incomplete_searches?.length && <p>Incomplete catalogue search for {outcome.incomplete_searches.join(', ')}.</p>}
    </>}
    {!monthly && outcome && <>
      <strong>{outcome.available_count}/{outcome.requested_count} years usable · Trend {outcome.trend_validity}</strong>
      <p>Observations · {details.observations?.map(o=>o.date || o.year+' unavailable').join(', ')}</p>
      {outcome.limitations.map((line,i)=><p key={i}>{line}</p>)}
    </>}
    {details?.error && <p>Processing failed ({details.error}). Review a new plan to retry.</p>}
    {plan.status==='interrupted' && <p>Processing stopped before a result was recorded. Review a new plan to retry.</p>}
    <small>Planned {new Date(plan.created).toLocaleString()}</small>
    {run_id && <small>{details?.record?'outputs/geolens/analyses/'+run_id+'/'+details.record:'Run '+run_id}</small>}
  </>
}

export function AnalysisPanel({chatId,version,blocked,hidden,readOnly,show}:{
  show:(viewer:Viewer)=>void
  chatId:string;version:number;blocked:string;hidden:boolean;readOnly:boolean
}) {
  const path='/chats/'+chatId+'/analyses'
  const [mode,setMode]=useState<Mode>('quick')
  const [open,setOpen]=useState(false)
  const [plans,setPlans]=useState<Plan[]>([])
  const [offset,page]=useState(0)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [refresh,reload]=useState(0)
  const year=new Date().getFullYear()

  useEffect(()=>{
    if(!open || hidden || busy) return
    let cancelled=false
    let timer:number|undefined
    async function load(){
      try {
        const rows=await api<Plan[]>(path+'?offset='+offset)
        if(cancelled) return
        setPlans(rows)
        if(rows.some(p=>p.status==='running')) timer=window.setTimeout(load,2500)
      } catch(e){if(!cancelled) setError((e as Error).message)}
    }
    void load()
    return ()=>{cancelled=true;window.clearTimeout(timer)}
  },[open,hidden,busy,path,offset,refresh,version])

  async function submit(url:string, data:unknown){
    setBusy(true)
    setError('')
    try {
      await api(url,'POST',data)
      if(url===path) page(0)
    } catch(e){setError((e as Error).message)}
    finally {setBusy(false);reload(n=>n+1)}
  }

  return <details className="analysis" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>Analysis &amp; history</summary>
    <h3>Study area analysis</h3>
    {blocked?<p>{blocked}</p>:<form onSubmit={e=>{
      e.preventDefault()
      const data=new FormData(e.currentTarget)
      submit(path,{mode,area_version:version,start_year:Number(data.get('start')),end_year:Number(data.get('end'))})
    }}>
      <ModePicker mode={mode} onChange={setMode}/>
      <label>From<input required type="number" name="start" key={mode+'start'} min={mode==='buildings'?2016:2017} max={mode==='buildings'?2022:year-1} defaultValue={mode==='buildings'?2021:year-3}/></label>
      <label>To<input required type="number" name="end" key={mode+'end'} min={mode==='buildings'?2017:2018} max={mode==='buildings'?2023:year} defaultValue={mode==='buildings'?2023:year-1}/></label>
      <button disabled={busy}>Review plan</button>
    </form>}
    {!blocked && <p>Choose {mode==='buildings'?'2–8':'2–5'} consecutive years for area v{version}. Review downloads no imagery.</p>}
    {error && <p role="alert">{error} <button onClick={()=>{setError('');reload(n=>n+1)}}>Refresh</button></p>}
    {plans.map(plan=>{
      const r=plan.snapshot.request
      const pending=plan.status==='pending'
      const view=selection(plan,'rgb')
      return <article key={plan.id}>
        <strong>{r.start_year}–{r.end_year} · Area v{plan.area_version} · {plan.status}</strong>
        {plan.area_version!==version && <p>Earlier boundary</p>}
        {view && <div className="boundary-actions">
          <button className="primary" onClick={()=>show(view)}>
            View on map</button>
        </div>}
        <Review plan={plan}/>
        {pending && !readOnly && <div className="boundary-actions">
          <button disabled={busy} onClick={()=>submit(path+'/'+plan.id+'/decision',{approve:false})}>Decline</button>
          <button className="primary" disabled={busy || !!blocked || plan.area_version!==version}
            onClick={()=>submit(path+'/'+plan.id+'/decision',{approve:true})}>Approve &amp; run</button>
        </div>}
      </article>
    })}
    {offset>0 && <button disabled={busy} onClick={()=>page(offset-25)}>Newer plans</button>}
    {plans.length===25 && <button disabled={busy} onClick={()=>page(offset+25)}>Older plans</button>}
  </details>
}
