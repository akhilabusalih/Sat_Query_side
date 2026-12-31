import {useEffect,useRef,useState} from 'react'
import {activeRequest,reviewAfterSave} from './ndviReview'
import {api,type Intent} from './api'
import {Review,type Plan} from '../map/AnalysisPanel'
import type {Evidence} from '../map/Imagery'
import type {Viewer} from '../map/useGeography'
import {measure,type Boundary} from '../map/area'

type Props={
  activity?:(inactive:string|null)=>void;confirmedNow:boolean;consume:()=>void
  chat:string;turn:string;intent:Intent;version:number;area:Boundary;readOnly:boolean
  blocked:boolean;split:boolean;show:(viewer:Viewer|null)=>void;reveal:()=>void
}

function selection(plan:Plan):Viewer {
  const years=plan.details!.observations!.filter(o=>o.date).map(o=>o.year)
  return {run:plan.run_id!,left:years[0],right:years[years.length-1],compare:years.length>1,
    layer:'ndvi',split:50,chart:plan.details?.outcome?.trend_validity==='withheld'?'coverage':'ndvi'}
}

function Findings({data}:{data:Evidence}){
  const valid=data.years.filter(y=>y.date)
  const means=data.years.filter(y=>y.mean!=null)
  const first=means[0],last=means.at(-1)
  return <>
    <strong>Area v{data.version} · {valid.length}/{data.years.length} years usable</strong>
    {last && first && last!==first && <p>Mean NDVI on {data.pixels.toLocaleString()} shared pixels
      ({(100*data.coverage).toFixed(1)}%) was {first.mean!.toFixed(3)} in {first.year} and {last.mean!.toFixed(3)} in {last.year}.</p>}
    <table>
      <thead><tr><th>Observation</th><th>Valid area</th><th>Mean NDVI</th></tr></thead>
      <tbody>{data.years.map(o=><tr key={o.year}>
        <td>{o.date??o.year+' unavailable'}</td>
        <td>{o.coverage==null?'—':(o.coverage*100).toFixed(1)+'%'}</td>
        <td>{o.mean?.toFixed(3)??'—'}</td>
      </tr>)}</tbody>
    </table>
    <p>{data.validity==='withheld'?'Insufficient shared data for a comparison.':
      data.validity==='conditional'?'Missing years limit the comparison. No values were filled in.':
      'Each year represents one acquisition.'} NDVI alone cannot establish vegetation loss.</p>
  </>
}

export function NdviCard({activity,confirmedNow,consume,chat,turn,intent,version,area,readOnly,blocked,split,show,reveal}:Props){
  const path='/chats/'+chat+'/analyses'
  const [start,from]=useState(String(intent.start??''))
  const [end,to]=useState(String(intent.end??''))
  const [plan,setPlan]=useState<Plan>()
  const [matches,setMatches]=useState<Plan[]>([])
  const [data,evidence]=useState<Evidence>()
  const [busy,wait]=useState(false)
  const [loadedVersion,loaded]=useState<number>()
  const ready=loadedVersion===version
  const card=useRef<HTMLDivElement>(null)
  const scrollToReview=useRef(false)
  const [error,report]=useState('')
  const [refresh,reload]=useState(0)
  const auto=useRef<string|null>(null)
  const currentYear=new Date().getFullYear()
  const valid=Number(start)>=2017 && Number(end)<=currentYear && Number(end)>Number(start)
    && Number(end)-Number(start)<5 && /^\d{4}$/.test(start) && /^\d{4}$/.test(end)
  const confirmed=area.confirmed && area.shape==='Rectangle' && version>0
  const match=matches.find(p=>p.area_version===version && p.details?.outcome?.available_count &&
    p.snapshot.request.start_year===Number(start) && p.snapshot.request.end_year===Number(end))

  useEffect(()=>{
    let live=true
    let timer:number|undefined
    async function load(){
      try{
        const [row]=await api<Plan[]>(path+'?source_run='+turn)
        if(!live) return
        setPlan(row)
        loaded(version)
        if(row?.status==='pending'){
          from(String(row.snapshot.request.start_year))
          to(String(row.snapshot.request.end_year))
        }
        if(row?.status==='running') timer=window.setTimeout(load,2000)
        if(row?.status==='completed' && row.run_id){
          const result=await api<Evidence>(path+'/'+row.run_id+'/viewer')
          if(live) evidence(result)
        }else if(!row && confirmed){
          const rows=await api<Plan[]>(path)
          if(live) setMatches(rows)
        }
      }catch(e){if(live) report((e as Error).message)}
    }
    if(!busy) void load()
    return ()=>{live=false;window.clearTimeout(timer)}
  },[path,turn,version,confirmed,refresh,busy])

  useEffect(()=>{
    if(data && plan && auto.current===plan.id && !blocked){
      auto.current=null
      if(plan.area_version===version && split && data.years.some(o=>o.date)) show(selection(plan))
    }
  },[data,plan,version,blocked,split,show])
  useEffect(()=>{reveal()},[plan?.status,data,error,confirmed])

  async function submit(approve?:boolean){
    if(busy || readOnly) return
    wait(true)
    report('')
    try{
      if(approve===undefined){
        await api(path,'POST',{area_version:version,start_year:Number(start),end_year:Number(end),source_run:turn})
      }else if(plan){
        if(approve) auto.current=plan.id
        await api(path+'/'+plan.id+'/decision','POST',{approve})
      }
    }catch(e){auto.current=null;report((e as Error).message)}
    finally{wait(false)}
  }

  useEffect(()=>{
    if(ready) activity?.(activeRequest(plan?.status)?null:turn)
  },[activity,ready,plan?.status,turn])

  // A confirmation is a one-shot user action. Loading an existing area or
  // changing the camera must never create a proposal.
  useEffect(()=>{
    if(!confirmedNow || !ready || busy || blocked) return
    consume()
    if(readOnly || !split || error) return
    if(reviewAfterSave(plan?.status,confirmed,valid)){
      scrollToReview.current=true
      void submit()
    }else card.current?.scrollIntoView({block:'nearest'})
  },[confirmedNow,ready,busy,blocked,readOnly,split,error,plan,confirmed,valid])

  useEffect(()=>{
    if(scrollToReview.current && (plan?.status==='pending' || error)){
      scrollToReview.current=false
      card.current?.scrollIntoView({block:'nearest'})
    }
  },[plan,error])

  const pending=plan?.status==='pending'
  const form=!plan || ['stale','failed','interrupted','declined'].includes(plan.status)
  return <div className="ndvi-card" ref={card}>
    {error && <p role="alert">{error} <button onClick={()=>{report('');reload(n=>n+1)}}>Refresh</button></p>}
    {!ready && !error && <p role="status">Checking saved plans…</p>}
    {plan && <>
      {pending && <strong>Review area v{plan.area_version} · {plan.snapshot.request.start_year}–{plan.snapshot.request.end_year}</strong>}
      {plan.status==='running' && <p role="status">Processing Sentinel-2 imagery for area v{plan.area_version}…</p>}
      {plan.status==='declined' && <p>Plan declined. No imagery requested.</p>}
      {plan.status==='completed' && <>
        {data?<Findings data={data}/>:!error && <p>Reading saved observations…</p>}
        {data?.years.some(y=>y.date) && <button className="primary" onClick={()=>show(selection(plan))}>View NDVI on map</button>}
        <details><summary>Evidence and limitations</summary><Review plan={plan}/></details>
      </>}
      {plan.status!=='completed' && <Review plan={plan}/>}
      {pending && !readOnly && <div className="ndvi-row">
        <button disabled={busy} onClick={()=>submit(false)}>Decline</button>
        <button className="primary" disabled={busy || blocked || !confirmed || plan.area_version!==version || !split}
          onClick={()=>submit(true)}>Approve &amp; run</button>
      </div>}
    </>}
    {ready && !readOnly && (form || pending) && !split && <button onClick={()=>show(null)}>Review on map</button>}
    {busy && form && <p role="status">Preparing your analysis plan…</p>}
    {ready && form && !readOnly && !busy && <>
      <p>{confirmed?'Check area v'+version+' · '+measure(area.points).km?.toFixed(2)+' km². Review the years before continuing.':
        area.confirmed?'Draw and confirm a rectangle. Polygon analysis is unavailable.':
        'Check the location first. Search a listed city or enter latitude, longitude. Select Rectangle, mark two corners and choose Confirm area to review the plan here. The Alappuzha sample covers only part of the city.'}</p>
      <div className="ndvi-row">
        <label>From<input type="number" value={start} onChange={e=>from(e.target.value)} placeholder="YYYY"/></label>
        <label>To<input type="number" value={end} onChange={e=>to(e.target.value)} placeholder="YYYY"/></label>
      </div>
      {!valid && <p>Choose 2–5 consecutive years from 2017 to {currentYear}. This workflow includes every year in the range.</p>}
      {match && confirmed && <button onClick={()=>show(selection(match))}>View matching saved result</button>}
      {confirmed && !confirmedNow && <button className="primary" disabled={blocked || !split || !valid}
        onClick={()=>submit()}>Review plan</button>}
    </>}
  </div>
}
