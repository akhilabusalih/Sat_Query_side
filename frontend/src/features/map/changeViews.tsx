import {useContext,useEffect,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import L from 'leaflet'
import {SlidersHorizontal,X} from 'lucide-react'
import {request} from '../chat/api'
import {Credit} from './BuildingReport'
import type {Evidence} from './Imagery'
import {Timeline,type Tick} from './Timeline'
import type {Viewer} from './useGeography'
import {Workspace} from './workspace'

type Props={map:L.Map;path:string;data:Evidence;viewer:Viewer;ticks:Tick[];change:(v:Partial<Viewer>)=>void}
type Region={geometry:GeoJSON.Polygon;area:number;mean:number;coverage:number}
type Scores={first:number;last:number;mean:number}
type Result={
  reference:string;image:string;summary:Scores & {coverage:number;cells:number;total:number}
  shares:number[];regions:Region[]|null
  provenance:{version:string;collection:string;legacy:boolean;sources:Record<string,string>}
}
const initial={minimum:0.30,opacity:75,visible:13,palette:'blue',hotspots:false}
const pct=(n:number)=>(100*n).toFixed(2)+'%'
const signed=(n:number)=>(n>0?'+':'')+(n!==0 && Math.abs(n)<.001?n.toPrecision(2):n.toFixed(3))
const categories=['No data','Below filter','Decrease','Increase']

function BuildingChanges({map,path,data,viewer,ticks,change}:Props){
  const {slot,mapOnly,cite}=useContext(Workspace)
  const {left,right}=viewer
  const [settings,set]=useState(()=>viewer.display??initial)
  const {minimum,visible,palette,opacity,hotspots}=settings
  const [open,toggle]=useState(false)
  const [retry,attempt]=useState(0)
  const [response,receive]=useState<{url:string;result?:Result;error?:string}>()
  const [selected,select]=useState<number|undefined>(viewer.display?.selected??undefined)
  const saveDisplay=useRef(change)
  saveDisplay.current=change
  useEffect(()=>{
    const timer=setTimeout(()=>saveDisplay.current({display:{...settings,selected}}),350)
    return ()=>clearTimeout(timer)
  },[settings,selected])
  const [cell,inspect]=useState<{point:L.LatLng;values?:Scores & {valid:boolean};error?:string}>()
  const [loaded,loadedImage]=useState('')
  const panel=useRef<HTMLDivElement>(null)
  const regionList=useRef<HTMLDivElement>(null)
  const trigger=useRef<HTMLButtonElement>(null)
  const image=useRef<L.ImageOverlay|null>(null)
  const frame=map.getContainer().parentElement!
  const base=path+'/changes?start='+left+'&end='+right
  const url=base+'&minimum='+minimum+'&visible='+visible+'&palette='+palette+'&hotspots='+hotspots
  const active=response?.url===url?response:undefined
  const result=active?.result
  const regions=result?.regions
  const region=selected===undefined?undefined:regions?.[selected]
  const summary=result?.summary
  const colors=['#9298a3','#657080',...(palette==='blue'?['#f58418','#0093ff']:['#e63f3e','#0fb974'])]

  useEffect(()=>{
    const controller=new AbortController()
    const timer=setTimeout(async()=>{
      try{
        const result:Result=await (await request(url,{signal:controller.signal})).json()
        if(!controller.signal.aborted) receive({url,result})
      }catch(e){
        if(!controller.signal.aborted) receive({url,error:(e as Error).message})
      }
    },200)
    return ()=>{clearTimeout(timer);controller.abort()}
  },[url,retry])

  useEffect(()=>{
    if(!result) return
    const [w,s,e,n]=data.bounds
    const overlay=L.imageOverlay('data:image/png;base64,'+result.image,[[s,w],[n,e]],
      {className:'sentinel score-overlay',alt:'Predicted presence score difference'})
    image.current=overlay
    overlay.on('load',()=>loadedImage(url)).on('error',()=>receive({url,error:'Overlay unavailable.'})).addTo(map)
    // Leaflet uses its own remove listener to detach zoom and viewreset callbacks.
    return ()=>{overlay.remove();overlay.off('load error');image.current=null;loadedImage('')}
  },[map,result,data,url])
  useEffect(()=>{image.current?.setOpacity(opacity/100)},[opacity,result])

  function pick(i:number,zoom=true){
    if(!regions?.[i]) return
    inspect(undefined)
    select(i)
    if(zoom) map.fitBounds(L.geoJSON(regions[i].geometry).getBounds().pad(.45),{maxZoom:18})
  }
  useEffect(()=>{
    if(!regions) return
    const group=L.layerGroup().addTo(map)
    regions.forEach((r,i)=>{
      const shape=L.geoJSON(r.geometry,{style:{color:i===selected?'#ffdf69':'white',
        weight:i===selected?3:1.5,fillOpacity:0},bubblingMouseEvents:false}).on('click',()=>pick(i,false)).addTo(group)
      const marker=L.marker(shape.getBounds().getCenter(),{title:'Inspect region '+(i+1),
        icon:L.divIcon({className:'region-pin'+(selected===i?' picked':''),html:String(i+1),iconSize:[28,28]})})
        .on('click',()=>pick(i,false)).addTo(group)
      marker.getElement()?.style.setProperty('background-color',colors[r.mean>0?3:2])
      if(i===selected) marker.bindTooltip('Region '+(i+1)+' · '+signed(r.mean),
        {permanent:true,direction:'top',offset:[0,-18]}).openTooltip()
    })
    return ()=>{group.remove()}
  },[regions,selected,map])

  useEffect(()=>{
    if(!result) return
    function point(p:L.LatLng){select(undefined);inspect({point:p})}
    function click(e:L.LeafletMouseEvent){point(e.latlng)}
    function key(e:L.LeafletKeyboardEvent){
      if(e.originalEvent.key==='Enter' && e.originalEvent.target===map.getContainer()) point(map.getCenter())
    }
    map.on('click',click).on('keydown',key)
    return ()=>{map.off('click',click).off('keydown',key)}
  },[map,result])
  const point=cell?.point
  useEffect(()=>{
    if(!point) return
    const controller=new AbortController()
    // Place the inspection point above the numbered pins, even at a region centre.
    const marker=L.marker(point,{interactive:false,keyboard:false,zIndexOffset:2000,
      icon:L.divIcon({className:'inspection-dot',iconSize:[14,14]})}).addTo(map)
    request(base+'&lat='+point.lat+'&lon='+point.lng,{signal:controller.signal})
      .then(r=>r.json()).then(values=>{if(!controller.signal.aborted) inspect({point,values})})
      .catch(e=>{if(!controller.signal.aborted) inspect({point,error:e.message})})
    return ()=>{controller.abort();marker.remove()}
  },[point,base,map])

  useEffect(()=>{if(open) panel.current?.focus()},[open])
  useEffect(()=>{
    if(!summary || !frame.clientWidth) return
    const target=regionList.current??slot
    const scroll=mapOnly?target?.closest('.map-report'):slot?.closest('.thread')
    if(!target || !scroll) return
    // Scroll only the evidence pane, never move the whole mobile workspace.
    const header=mapOnly?scroll.querySelector('summary')?.clientHeight??0:0
    scroll.scrollTop+=target.getBoundingClientRect().top-scroll.getBoundingClientRect().top-header-8
  },[!!summary,slot,mapOnly,selected,hotspots])
  function close(){toggle(false);trigger.current?.focus()}
  function settingsPatch(p:Partial<typeof initial>){
    if(p.minimum!==undefined || p.hotspots!==undefined){select(undefined);inspect(undefined)}
    set(old=>({...old,...p}))
  }
  const card=<div className="change-card" aria-label="Saved comparison" role="region">
    <strong>Presence change · {left} → {right}</strong>
    {active?.error?<p role="alert">{active.error}</p>:!summary || !result?<p role="status">Comparing saved observations…</p>:<>
      <dl>
        <div><dt>Comparable grid</dt><dd>{pct(summary.coverage)}</dd></div>
        <div><dt>Mean score</dt><dd>{summary.first.toFixed(5)} → {summary.last.toFixed(5)}</dd></div>
        <div><dt>Mean difference</dt><dd>{signed(summary.mean)}</dd></div>
      </dl>
      {summary.cells<summary.total && <small>Partial coverage · means use only jointly supported interior cells.</small>}
      <h4>Share of study-area grid · filter {minimum.toFixed(2)}</h4>
      <div className="share-bar" aria-hidden>{[3,2,1,0].map(i=><i key={i} style={{width:result.shares[i]*100+'%',backgroundColor:colors[i]}}/>)}</div>
      {[3,2,1,0].map(i=><div className="share" key={i}><i style={{backgroundColor:colors[i]}}/>{categories[i]}<b>{pct(result.shares[i])}</b></div>)}
      <p>These scores cannot confirm construction or demolition. Grid shares include hidden layers.</p>
      {hotspots && <div className="region-list" ref={regionList}>
        <h4>Top regions by affected grid area</h4>
        <small>Four or more edge-connected cells of the same direction at the displayed cutoff. Smaller changes remain on the map.</small>
        {!regions?<p>Too many boundaries to rank safely. Raise the filter.</p>:!regions.length?<p>No qualifying regions.</p>:
          regions.map((r,i)=><button key={i} aria-pressed={i===selected} onClick={()=>pick(i)}>
            {i+1} · {r.mean>0?'Increase':'Decrease'} · {r.area.toLocaleString()} m²
          </button>)}
        {region && selected!==undefined && <>
          <p>Region {selected+1} · mean {signed(region.mean)} · {pct(region.coverage)} comparable within the selected cells. Missing cells are excluded.</p>
          {cite && <button onClick={()=>cite('[Region '+(selected+1)+' / evidence '+result.reference+']')}>Reference region in draft</button>}
          <small>Send one reference for a saved summary only. Cross-layer questions are not yet supported.</small>
        </>}
      </div>}
      <details><summary>Evidence and method</summary>
        <p>{result.provenance.collection} · {result.provenance.version} · area v{data.version} · run {viewer.run}</p>
        <p>{summary.cells} of {summary.total} cells · 4 m grid spacing. Filter affects distribution and regions only. Zero is neutral.</p>
        {result.provenance.legacy && <p>Legacy full-coverage source. No original raster fingerprints.</p>}
        {Object.entries(result.provenance.sources).map(([name,hash])=><small key={name}>{name} · SHA-256 {hash}</small>)}
      </details>
    </>}
  </div>

  return <>
    {slot && !mapOnly ? createPortal(card,slot):<details className="map-report" open={selected!==undefined}><summary>Comparison summary and regions</summary>{card}</details>}
    <div className="imagery-row change-actions">
      <button ref={trigger} aria-expanded={open} onClick={()=>toggle(!open)}><SlidersHorizontal size={15}/> Display settings</button>
      <button aria-pressed={hotspots} onClick={()=>settingsPatch({hotspots:!hotspots,visible:visible|12})}>Hotspots</button>
      <button disabled={!result} onClick={()=>{select(undefined);inspect({point:map.getCenter()})}}>Inspect centre</button>
      {active?.error?<><span role="alert">{active.error}</span><button onClick={()=>{receive(undefined);attempt(n=>n+1)}}>Retry</button></>:
        loaded!==url && <span role="status">Preparing change map…</span>}
    </div>
    <Timeline chronological ticks={ticks.map(t=>({...t,value:undefined}))} left={left} right={right} compare change={pair=>change({...pair,display:{...settings,selected:undefined}})}/>
    <div className="change-key">−1 Decrease <i style={{background:'linear-gradient(90deg,'+colors[2]+',transparent,'+colors[3]+')'}}>0</i> +1 Increase <span>▨ No data</span><Credit/></div>
    {open && createPortal(<div className="change-panel" ref={panel} tabIndex={-1} role="region" aria-label="Display settings" onKeyDown={e=>{if(e.key==='Escape')close()}}>
      <button className="dismiss" aria-label="Close settings" onClick={close}><X/></button>
      <strong>Display settings</strong>
      <label>Minimum displayed change · {minimum.toFixed(2)}
        <input type="range" min="0" max="1" step=".01" value={minimum} onChange={e=>settingsPatch({minimum:+e.target.value})}/></label>
      <small>Updates grid shares and hotspot groups. Mean scores stay fixed.</small>
      <label>Overlay opacity · {opacity}%<input type="range" value={opacity} onChange={e=>settingsPatch({opacity:+e.target.value})}/></label>
      {[3,2,1,0].map(i=><label key={i}><input type="checkbox" checked={!!(visible&(1<<i))}
        onChange={()=>settingsPatch({visible:visible^(1<<i),...(i>=2?{hotspots:false}:{})})}/> {categories[i]}</label>)}
      <label>Palette <select value={palette} onChange={e=>settingsPatch({palette:e.target.value})}>
        <option value="blue">Blue / orange</option><option value="green">Green / red</option></select></label>
      <button onClick={()=>settingsPatch(initial)}>Reset to defaults</button>
    </div>,frame)}
    {!open && cell && createPortal(<div className="change-panel cell-panel" role="status">
      <button className="dismiss" aria-label="Close inspection" onClick={()=>inspect(undefined)}><X/></button>
      <strong>Cell details · 4 m grid</strong>
      {cell.error??(!cell.values?'Reading scores…':!cell.values.valid?'No valid comparison':<>
        <p>{left} · {cell.values.first.toFixed(3)} → {right} · {cell.values.last.toFixed(3)}</p>
        <p>Difference {signed(cell.values.mean)} · valid both years</p>
        <button onClick={()=>{map.panTo(cell.point);change({layer:'presence',compare:true,split:50})}}>Compare here</button>
      </>)}
    </div>,frame)}
  </>
}

type ChangeView={
  supports:(data?:Evidence)=>boolean
  title:string
  label:string
  base:Viewer['layer']
  ticks:(data:Evidence)=>Tick[]
  Legend:React.ComponentType
  View:React.ComponentType<Props>
}
export const changeViews:ChangeView[]=[{
  supports:d=>!!d?.buildings,title:'Building presence',label:'Presence',base:'presence',
  ticks:d=>(d.buildings??[]).map(b=>({period:b.year,label:String(b.year),available:!!b.date,
    value:b.estimate==null?'—':Math.round(b.estimate).toLocaleString()})),
  Legend:()=> <div className="building-key"><span>Estimated buildings · Presence</span> Low <i/> High · 4 m <Credit/></div>,
  View:BuildingChanges
}]
