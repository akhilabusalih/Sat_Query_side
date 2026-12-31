import {useEffect, useState} from 'react'
import type {Viewer} from './useGeography'
import {api} from '../chat/api'

export type Plan = {
  id:string; area_version:number; created:string; status:string; run_id:string|null
  snapshot:{
    version:string; provider:string; collection:string; resolution_m:number
    request:{
      start_year:number; end_year:number; aoi:{bounds_wgs84:number[]}
      seasonal_policy:{start_month_day:string; end_month_day:string}
      data_quality_requirements:{
        minimum_year_valid_coverage:number; minimum_common_valid_coverage:number; candidate_limit:number
      }
    }
  }
  details:null | {
    error?:string; result?:string; record?:string
    observations?:{year:number;date:string|null}[]
    outcome?:{available_count:number; requested_count:number; trend_validity:string; limitations:string[]}
  }
}

export function Review({plan}:{plan:Plan}) {
  const {snapshot,details,run_id}=plan
  const {aoi,seasonal_policy:season,data_quality_requirements:q}=snapshot.request
  const outcome=details?.outcome
  return <>
    <p>Sentinel-2 · {snapshot.collection} · {snapshot.resolution_m} m · Workflow v{snapshot.version}</p>
    <p>West, south, east, north · {aoi.bounds_wgs84.join(', ')}</p>
    <p>{season.start_month_day} to {season.end_month_day} each year (MM-DD) · Up to {q.candidate_limit} candidates per year.
      Required valid coverage {q.minimum_year_valid_coverage*100}% yearly and {q.minimum_common_valid_coverage*100}% in common.</p>
    {plan.status==='pending' && <p>Approval sends bounds and dates to Earth Search ({new URL(snapshot.provider).hostname})
      and downloads imagery for local processing. Chat messages stay local.</p>}
    {plan.status==='stale' && <p>The saved area changed. Review a new plan.</p>}
    {outcome && <>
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
    <h3>Annual greenness (NDVI)</h3>
    {blocked?<p>{blocked}</p>:<form onSubmit={e=>{
      e.preventDefault()
      const data=new FormData(e.currentTarget)
      submit(path,{area_version:version,start_year:Number(data.get('start')),end_year:Number(data.get('end'))})
    }}>
      <label>From<input required type="number" name="start" min={2017} max={year-1} defaultValue={year-3}/></label>
      <label>To<input required type="number" name="end" min={2018} max={year} defaultValue={year-1}/></label>
      <button disabled={busy}>Review plan</button>
    </form>}
    {!blocked && <p>Choose 2–5 consecutive years for area v{version}. Review uses no imagery.</p>}
    {error && <p role="alert">{error} <button onClick={()=>{setError('');reload(n=>n+1)}}>Refresh</button></p>}
    {plans.map(plan=>{
      const r=plan.snapshot.request
      const pending=plan.status==='pending'
      const years=plan.details?.observations?.filter(o=>o.date).map(o=>o.year)??[]
      return <article key={plan.id}>
        <strong>{r.start_year}–{r.end_year} · Area v{plan.area_version} · {plan.status}</strong>
        {plan.area_version!==version && <p>Earlier boundary</p>}
        {plan.run_id && years.length>0 && <div className="boundary-actions">
          <button className="primary" onClick={()=>show({run:plan.run_id!,layer:'rgb',
            left:years[0],right:years[years.length-1],compare:years.length>1,split:50,
            chart:plan.details?.outcome?.trend_validity==='withheld'?'coverage':'ndvi'})}>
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
