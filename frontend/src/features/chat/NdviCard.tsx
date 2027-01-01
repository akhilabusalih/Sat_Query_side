import {useEffect,useRef,useState} from 'react'
import {activeRequest,elapsedTime,reviewAfterSave,suggestYears} from './ndviReview'
import {api,type Intent} from './api'
import {Review,ModePicker} from '../map/AnalysisPanel'
import {modeOf,selection,type Mode,type Plan} from '../map/analysisPlan'
import type {Evidence} from '../map/Imagery'
import type {Viewer} from '../map/useGeography'
import {measure,type Boundary} from '../map/area'

type Props={
  activity?:(inactive:string|null)=>void;confirmedNow:boolean;consume:()=>void
  chat:string;turn:string;intent:Intent;version:number;area:Boundary;readOnly:boolean
  blocked:boolean;split:boolean;show:(viewer:Viewer|null)=>void;reveal:()=>void
}

function Findings({data}:{data:Evidence}){
  if(data.months) {
    const months=data.months
    const usable=months.filter(m=>m.dates.length)
    const means=months.filter(m=>m.mean!=null)
    return <>
      <strong>Area v{data.version} · Monthly greenness from {months[0].label} to {months.at(-1)?.label}</strong>
      <p>{usable.length?<>We mapped greenness for {usable.length} of {months.length} months.
        Each point shows its middle NDVI value from usable satellite passes that month.
        Higher values generally indicate greener surfaces.</>:'No month had usable imagery for this area.'}</p>
      <p>{means.length} months support an area average. A dash means evidence was missing, processing was
        incomplete, the month is still open or less than 80% of the area was visible. It does not mean zero greenness.
        Coverage varies, so these averages alone cannot establish vegetation loss.</p>
      {data.outcome && <p>{data.outcome.usable} of {data.outcome.screened} scenes had usable pixels.
        {!!data.outcome.failed && ' Failed reads: '+data.outcome.failed+'.'}
        {!!data.outcome.incomplete_searches.length && ' Incomplete search for '+data.outcome.incomplete_searches.join(', ')+'.'}</p>}
      {[...new Set(months.map(m=>m.label.slice(0,4)))].map(year=>{
        const rows=months.filter(m=>m.label.startsWith(year))
        return <details key={year}><summary>{year} · {rows.filter(m=>m.dates.length).length}/12 monthly maps</summary>
          <table><thead><tr><th>Month / passes</th><th>Valid area</th><th>Mean NDVI</th></tr></thead>
            <tbody>{rows.map(m=><tr key={m.period}>
              <td>{m.dates.length?<details><summary>{m.label} · {m.dates.length}</summary>{m.dates.join(', ')}</details>:m.label}
                {m.status!=='available' && <small>{m.status}</small>}</td>
              <td>{m.coverage==null?'—':(m.coverage*100).toFixed(1)+'%'}</td>
              <td>{m.mean?.toFixed(3)??'—'}</td>
            </tr>)}</tbody>
          </table>
        </details>
      })}
    </>
  }
  const valid=data.years.filter(y=>y.date)
  const means=data.years.filter(y=>y.mean!=null)
  const first=means[0],last=means.at(-1)
  const delta=first && last?last.mean!-first.mean!:0
  return <>
    <strong>Area v{data.version} · {valid.length}/{data.years.length} years usable</strong>
    {last && first && last!==first && <p>The same part of the study area showed {Math.abs(delta)<0.0005?'less than 0.001 difference in mean greenness':
      (delta>0?'higher':'lower')+' mean greenness by '+Math.abs(delta).toFixed(3)+' NDVI units'} between {first.date} and {last.date}.
      These are two snapshots. Mean NDVI on {data.pixels.toLocaleString()} shared pixels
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
  const [mode,setMode]=useState<Mode>(intent.mode??'quick')
  const [start,from]=useState(String(intent.start??''))
  const [end,to]=useState(String(intent.end??''))
  const [plan,setPlan]=useState<Plan>()
  const [matches,setMatches]=useState<Plan[]>([])
  const [data,evidence]=useState<Evidence>()
  const [busy,wait]=useState(false)
  const [elapsed,tick]=useState('0:00')
  const [error,report]=useState('')
  const processing=plan?.status==='running' && !error
  useEffect(()=>{
    if(!processing) return
    const approved=Date.parse(plan?.decided??'')
    const since=Number.isFinite(approved)?approved:Date.now()
    const update=()=>tick(elapsedTime(since,Date.now()))
    update()
    const timer=window.setInterval(update,1000)
    return ()=>window.clearInterval(timer)
  },[plan?.id,plan?.decided,processing])
  const [loadedVersion,loaded]=useState<number>()
  const ready=loadedVersion===version
  const card=useRef<HTMLDivElement>(null)
  const scrollToReview=useRef(false)
  const [refresh,reload]=useState(0)
  const auto=useRef<string|null>(null)
  const currentYear=new Date().getFullYear()
  const building=mode==='buildings'
  const valid=Number(start)>=(building?2016:2017) && Number(end)<=(building?2023:currentYear) && Number(end)>Number(start)
    && Number(end)-Number(start)<(building?8:5) && /^\d{4}$/.test(start) && /^\d{4}$/.test(end)
  const confirmed=area.confirmed && area.shape==='Rectangle' && version>0
  const match=matches.find(p=>modeOf(p)===mode && p.area_version===version && p.details?.outcome?.available_count &&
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
          setMode(modeOf(row))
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
      if(plan.area_version===version && split && selection(plan)) show(selection(plan))
    }
  },[data,plan,version,blocked,split,show])
  useEffect(()=>{reveal()},[plan?.status,data,error,confirmed])

  async function submit(approve?:boolean,years?:readonly [number,number]){
    if(busy || readOnly) return
    wait(true)
    report('')
    try{
      if(approve===undefined){
        scrollToReview.current=true
        await api(path,'POST',{mode,area_version:version,start_year:years?.[0]??Number(start),end_year:years?.[1]??Number(end),source_run:turn})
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
      void submit()
    }else card.current?.scrollIntoView({block:'nearest'})
  },[confirmedNow,ready,busy,blocked,readOnly,split,error,plan,confirmed,valid])

  useEffect(()=>{
    if(scrollToReview.current && (plan?.status==='pending' || error)){
      scrollToReview.current=false
      card.current?.scrollIntoView({block:'center'})
    }
  },[plan,error])

  useEffect(()=>{
    if(!activity || !split || !ready || busy) return
    const node=card.current
    const frame=requestAnimationFrame(()=>node?.scrollIntoView({block:'nearest'}))
    return ()=>cancelAnimationFrame(frame)
  },[activity,split,ready,busy,confirmed,plan?.status])

  const pending=plan?.status==='pending'
  const form=!plan || ['stale','failed','interrupted','declined'].includes(plan.status)
  const suggested=!valid?suggestYears(start,end,building,currentYear):null
  const step=plan?.status==='completed'?4:plan?.status==='running'?3:pending?2:confirmed?1:0
  return <div className="ndvi-card" ref={card} tabIndex={-1} data-guide={activity?'current':undefined}>
    <ol className="guide" aria-label="Analysis progress">
      {['Area','Dates','Review','Run','Results'].map((label,i)=><li key={label} aria-current={step===i?'step':undefined} className={i<step?'done':''}>{i<step?'✓ ':''}{label}</li>)}
    </ol>
    {error && <p role="alert">{error} <button onClick={()=>{report('');reload(n=>n+1)}}>Refresh</button></p>}
    {!ready && !error && <p role="status">Checking saved plans…</p>}
    {plan && <>
      {pending && modeOf(plan)!=='buildings' && <strong>Review area v{plan.area_version} · {plan.snapshot.request.start_year}–{plan.snapshot.request.end_year}</strong>}
      {processing && <>
        <div className="analysis-running">
          <strong role="status">Processing {modeOf(plan)==='buildings'?'building data':'Sentinel-2 imagery'}…</strong>
          <span role="timer" aria-label="Elapsed time">{elapsed}</span>
        </div>
        <p>You can switch chats while the analysis runs. Keep the backend running.</p>
      </>}
      {plan.status==='declined' && <p>Plan declined. No imagery requested.</p>}
      {plan.status==='completed' && <>
        {data && selection(plan) && <button className="primary" onClick={()=>show(selection(plan))}>View {modeOf(plan)==='buildings'?'building history':'NDVI'} on map</button>}
        {modeOf(plan)==='buildings'?<Review plan={plan}/>:data?<Findings data={data}/>:!error && <p>Reading saved observations…</p>}
        {modeOf(plan)!=='buildings' && <details><summary>Evidence and limitations</summary><Review plan={plan}/></details>}
      </>}
      {plan.status==='running' && modeOf(plan)==='buildings'?<details><summary>View approved plan</summary><Review plan={plan}/></details>:plan.status!=='completed' && <Review plan={plan}/>}
      {pending && !readOnly && split && <div className="ndvi-row">
        <button disabled={busy} onClick={()=>submit(false)}>Decline &amp; edit</button>
        <button className="primary" disabled={busy || blocked || !confirmed || plan.area_version!==version || !split}
          onClick={()=>submit(true)}>Approve &amp; run</button>
      </div>}
    </>}
    {ready && !readOnly && (form || pending) && !split && <button className="primary" onClick={()=>show(null)}>Review on map</button>}
    {busy && form && <p role="status">Preparing your analysis plan…</p>}
    {ready && form && !readOnly && !busy && <>
      <strong>{confirmed?'Area confirmed · '+measure(area.points).km?.toFixed(2)+' km²':'Select your study area'}</strong>
      {!confirmed && split && <p>Choose Draw rectangle below the map, click two opposite corners, then confirm your area.</p>}
      <p>{building?'Building history':mode==='quick'?'Quick NDVI':'Monthly NDVI'} · {start||'Start'}–{end||'End'}</p>
      {!valid && <p className="date-note">{building?'Building estimates cover 2016–2023.':'Choose 2–5 consecutive years from 2017 to '+currentYear+'.'} {suggested?'We can use '+suggested.join('–')+' within your requested dates.':'Enter a supported start and end year.'}</p>}
      {confirmed && split && !confirmedNow && (valid||suggested) &&
        <button className="primary" disabled={blocked} onClick={()=>submit(undefined,suggested??undefined)}>
          {blocked?'Waiting for map confirmation…':suggested?'Use '+suggested.join('–')+' and review':'Review analysis plan'}
        </button>}
      <details open={!valid && !suggested || undefined}><summary>Change dates or analysis</summary>
      <ModePicker mode={mode} onChange={setMode}/>
      <div className="ndvi-row">
        <label>From<input type="number" value={start} onChange={e=>from(e.target.value)} placeholder="YYYY"/></label>
        <label>To<input type="number" value={end} onChange={e=>to(e.target.value)} placeholder="YYYY"/></label>
      </div>
      {match && confirmed && <button onClick={()=>show(selection(match))}>View matching saved result</button>}
      </details>
    </>}
  </div>
}
