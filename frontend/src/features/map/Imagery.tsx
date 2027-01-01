import {changeViews} from './changeViews'
import {Timeline} from './Timeline'
import {useEffect,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import L from 'leaflet'
import {Focus,X} from 'lucide-react'
import {api} from '../chat/api'
import type {Viewer} from './useGeography'

type Observation={year:number; date:string|null; coverage:number|null; mean:number|null}
type Month={period:number;label:string;coverage:number|null;mean:number|null;dates:string[];status:string}
export type Evidence={version:number;bounds:[number,number,number,number];validity:string;
  buildings?:{year:number;date:string|null;estimate:number|null}[];months?:Month[];outcome?:{screened:number;usable:number;failed:number;incomplete_searches:number[]}
  coverage:number;pixels:number;years:Observation[]}
type Props={fitResult:{current:boolean};map:L.Map;chat:string;viewer:Viewer;version:number;save:(v:Viewer|null)=>void}

function extent([w,s,e,n]:Evidence['bounds']){
  return L.latLngBounds([s,w],[n,e])
}

function Chart({data,metric}:{data:Evidence;metric:Viewer['chart']}){
  const ndvi=metric==='ndvi'
  return <>
    <div className="annual-bars" role="group" aria-label={ndvi?'Mean NDVI by year':'Valid coverage by year'}>
      {data.years.map(o=>{
        const value=ndvi?o.mean:o.coverage
        const zero=ndvi?50:0
        const height=Math.abs(value??0)*(ndvi?50:100)
        return <div key={o.year} title={o.date??'No usable observation'}>
          <strong>{value==null?'—':ndvi?value.toFixed(3):(value*100).toFixed(1)+'%'}</strong>
          <div className="bar-track">
            <i style={{bottom:zero+'%'}}/>
            {value!=null && <b style={{bottom:(value<0?zero-height:zero)+'%',height:height+'%',
              background:value<0?'#c6834f':undefined}}/>}
          </div>
          {o.year}
        </div>
      })}
    </div>
    <p>{ndvi?(data.validity==='withheld'?'Comparison withheld · insufficient shared observations or coverage.':
      '−1 to +1 · '+data.pixels.toLocaleString()+' shared pixels ('+(data.coverage*100).toFixed(1)+'%) · '+data.validity):
      '0–100% · Valid area per acquisition'}{data.years.some(y=>!y.date) && ' · — unavailable'}</p>
  </>
}

function MonthlyChart({months,metric,left,right}:{months:Month[];metric:Viewer['chart'];left:number;right?:number}){
  const year=Math.floor(left/100)
  const selected=months.filter(m=>m.period===left || m.period===right)
  return <>
    <div className="month-grid" aria-label={'Monthly values for '+year}>
      {months.filter(m=>Math.floor(m.period/100)===year).map(m=>{
        const value=m[metric==='ndvi'?'mean':'coverage']
        return <div key={m.period} data-selected={selected.includes(m)} title={m.label+' · '+m.status}>
          <span>{new Date(2000,m.period%100-1,1).toLocaleString('en',{month:'short'})}</span>
          <strong>{value==null?'—':metric==='ndvi'?value.toFixed(3):(value*100).toFixed(0)+'%'}</strong>
        </div>
      })}
    </div>
    {selected.map(m=><p key={m.period}>{m.label} · {m.dates.length} passes · {((m.coverage??0)*100).toFixed(1)}% valid · {m.status}</p>)}
    <p>Median NDVI per location · Coverage varies by month · — unavailable</p>
  </>
}

export function Imagery({fitResult,map,chat,viewer,save,version}:Props){
  const path='/chats/'+chat+'/analyses/'+viewer.run+'/viewer'
  const [data,setData]=useState<Evidence>()
  const [error,report]=useState('')
  const [split,slide]=useState(viewer.split)
  const [loaded,count]=useState(0)
  const track=useRef<HTMLDivElement>(null)
  const position=useRef(split)
  const redraw=useRef(()=>{})
  const {left,right,compare,layer,chart}=viewer
  const extension=changeViews.find(e=>e.supports(data))
  const changing=layer==='changes'
  const change=(patch:Partial<Viewer>)=>save({...viewer,split,...patch,
    ...(patch.left!==undefined && patch.display===undefined && viewer.display?{display:{...viewer.display,selected:undefined}}:{})})

  useEffect(()=>{
    let active=true
    api<Evidence>(path).then(d=>{if(active) setData(d)}).catch(e=>{if(active) report(e.message)})
    return ()=>{active=false}
  },[path])

  useEffect(()=>{
    if(!data) return
    if(fitResult.current && map.getContainer().clientWidth){
      fitResult.current=false
      map.invalidateSize()
      map.fitBounds(extent(data.bounds),{paddingTopLeft:[24,60],paddingBottomRight:[24,28],maxZoom:18,animate:false})
    }
    report('')
    count(0)
    const bounds=extent(data.bounds)
    const group=L.layerGroup().addTo(map)
    const layers=changing?[]:(compare?[left,right]:[left]).map(year=>
      L.imageOverlay('/api'+path+'/'+year+'/'+layer,bounds,{
        className:'sentinel',alt:(extension?.title??'Sentinel-2')+' '+layer+' '+year
      }).on('load',()=>count(n=>n+1)).on('error',()=>report('Saved imagery unavailable. Check the local run files.')).addTo(group))
    L.rectangle(bounds,{interactive:false,fill:false,weight:1,dashArray:'5 5',color:'#48d6ff'}).addTo(group)
    function clip(){
      if(!compare || !track.current) return
      const size=map.getSize()
      const nw=map.latLngToContainerPoint(bounds.getNorthWest())
      const se=map.latLngToContainerPoint(bounds.getSouthEast())
      const x=Math.max(0,nw.x),end=Math.min(size.x,se.x)
      const y=Math.max(0,nw.y),bottom=Math.min(size.y,se.y)
      track.current.hidden=end<=x || bottom<=y
      if(track.current.hidden) return
      Object.assign(track.current.style,{transform:'translate3d('+x+'px,'+y+'px,0)',width:(end-x)+'px',height:(bottom-y)+'px'})
      const percent=((x-nw.x)*100+(end-x)*position.current)/(se.x-nw.x)
      layers.forEach((overlay,index)=>{
        const image=overlay.getElement()
        if(image) image.style.clipPath=index===0?'inset(0 '+(100-percent)+'% 0 0)':'inset(0 0 0 '+percent+'%)'
      })
    }
    redraw.current=clip
    clip()
    map.on('move resize zoomend viewreset',clip)
    return ()=>{
      map.off('move resize zoomend viewreset',clip)
      group.remove()
      layers.forEach(l=>l.off('load error'))
      redraw.current=()=>{}
    }
  },[map,data,path,left,right,compare,layer,fitResult])

  const months=data?.months
  const label=(period:number)=>months?.find(m=>m.period===period)?.label??String(period)
  const ticks=(data && extension?extension.ticks(data):undefined)??
    months?.map(m=>({period:m.period,label:m.label,available:!!m.dates.length}))??
    data?.years.map(y=>({period:y.year,label:y.date??String(y.year),available:!!y.date}))??[]
  const usable=ticks.filter(t=>t.available)
  return <div className="imagery">
    <div className="imagery-row">
      <strong>{extension?.title??'Sentinel-2'} {data && '· Area v'+data.version}</strong>
      {data && data.version!==version && <span>Earlier boundary</span>}
      {data && <>
        {!extension && !months && <button aria-pressed={layer==='rgb'} onClick={()=>change({layer:'rgb'})}>True color</button>}
        {!extension && <button aria-pressed={layer==='ndvi'} onClick={()=>change({layer:'ndvi'})}>NDVI</button>}
        {extension && <button aria-pressed={!changing&&!compare} onClick={()=>change({layer:extension.base,compare:false})}>{extension.label}</button>}
        <button disabled={usable.length<2} aria-pressed={compare} onClick={()=>change({layer:extension?.base??layer,compare:!compare})}>Compare</button>
        {extension && <button disabled={usable.length<2} aria-pressed={changing}
          onClick={()=>change({layer:'changes',compare:false,left:Math.min(left,right),right:Math.max(left,right)})}>Changes</button>}
        {extension && usable.length<2 && <span>Changes require two usable dates.</span>}
      </>}
      <button aria-label="Fit imagery" title="Fit imagery" disabled={!data}
        onClick={()=>data && map.fitBounds(extent(data.bounds),{paddingTopLeft:[30,65],paddingBottomRight:[30,32],maxZoom:18})}><Focus/></button>
      <button aria-label="Close imagery" title="Return to study area" onClick={()=>save(null)}><X/></button>
    </div>
    {error?<p role="alert">{error}</p>:(!data || !changing && loaded<(compare?2:1)) && <p role="status" className="image-loading">Loading local imagery…</p>}
    {data && <>
      {changing ? extension ? <extension.View key={left+'-'+right} map={map} path={path.replace(/\/viewer$/,'')}
        viewer={viewer} data={data} ticks={ticks} change={change}/> : <p role="alert">Unsupported comparison layer.</p> : <>
      <Timeline ticks={ticks} left={left} right={right} compare={compare} change={change}/>

      {extension?<extension.Legend/>:<>
      <p className="legend">{layer==='ndvi'?<>−1 <i/> 0 <i/> +1</>:'10 m · True color'} · Invalid pixels transparent</p>
      <div className="imagery-row">
        <strong>{months?'Monthly · '+Math.floor(left/100):'Yearly'}</strong>
        <button aria-pressed={chart==='ndvi'} onClick={()=>change({chart:'ndvi'})}>Mean NDVI</button>
        <button aria-pressed={chart==='coverage'} onClick={()=>change({chart:'coverage'})}>Coverage</button>
      </div>
      {months?<MonthlyChart months={months} metric={chart} left={left} right={compare?right:undefined}/>:<Chart data={data} metric={chart}/>}
      </>}
      </>}
      {compare && createPortal(<div className="swipe" ref={track}>
        <span className="swipe-year">{label(left)}</span><span className="swipe-year">{label(right)}</span>
        <div className="swipe-line" style={{left:split+'%'}}><span>‹ ›</span></div>
        <input aria-label="Comparison divider" type="range" min="0" max="100" value={split}
          aria-valuetext={label(left)+' on the left, '+split+' percent. '+label(right)+' on the right.'}
          onChange={e=>{
            position.current=Number(e.target.value)
            slide(position.current)
            redraw.current()
          }}
          onPointerUp={()=>change({split:position.current})}
          onPointerCancel={()=>change({split:position.current})}
          onKeyUp={()=>change({split:position.current})}
          onBlur={()=>{if(position.current!==viewer.split) change({split:position.current})}}/>
      </div>,map.getContainer().parentElement!)}
    </>}
  </div>
}
