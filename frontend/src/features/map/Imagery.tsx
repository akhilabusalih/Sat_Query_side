import {useEffect,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import L from 'leaflet'
import {Focus,X} from 'lucide-react'
import {api} from '../chat/api'
import type {Viewer} from './useGeography'

type Observation={year:number; date:string|null; coverage:number|null; mean:number|null}
export type Evidence={version:number;bounds:[number,number,number,number];validity:string;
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
  const change=(patch:Partial<Viewer>)=>save({...viewer,split,...patch})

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
    const layers=(compare?[left,right]:[left]).map(year=>
      L.imageOverlay('/api'+path+'/'+year+'/'+layer,bounds,{
        className:'sentinel',alt:'Sentinel-2 '+layer+' '+year
      }).on('load',()=>count(n=>n+1)).on('error',()=>report('Saved imagery unavailable. Check the local run files.')).addTo(group))
    L.rectangle(bounds,{interactive:false,fill:false,weight:1.5,color:'#48d6ff'}).addTo(group)
    function clip(){
      if(!compare || !track.current) return
      const box=map.getContainer().getBoundingClientRect()
      const rect=layers[0].getElement()?.getBoundingClientRect()
      if(!rect) return
      const x=Math.max(box.left,rect.left), end=Math.min(box.right,rect.right)
      const y=Math.max(box.top,rect.top), bottom=Math.min(box.bottom,rect.bottom)
      track.current.hidden=end<=x || bottom<=y
      if(track.current.hidden) return
      Object.assign(track.current.style,{left:(x-box.left)+'px',width:(end-x)+'px',
        top:(y-box.top)+'px',height:(bottom-y)+'px'})
      const percent=((x-rect.left)*100+(end-x)*position.current)/rect.width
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

  const usable=data?.years.filter(x=>x.date)??[]
  function picker(side:'left'|'right'){
    const other=side==='left'?'right':'left'
    return <select aria-label={compare?side+' acquisition':'Acquisition'} value={viewer[side]}
      onChange={e=>{
        const year=Number(e.target.value)
        change(year===viewer[other]?{[side]:year,[other]:viewer[side]}:{[side]:year})
      }}>
      {usable.map(x=><option key={x.year} value={x.year}>{x.date}</option>)}
    </select>
  }
  return <div className="imagery">
    <div className="imagery-row">
      <strong>Sentinel-2 {data && '· Area v'+data.version}</strong>
      {data && data.version!==version && <span>Earlier boundary</span>}
      <button aria-label="Fit imagery" title="Fit imagery" disabled={!data}
        onClick={()=>data && map.fitBounds(extent(data.bounds),{paddingTopLeft:[30,65],paddingBottomRight:[30,32],maxZoom:18})}><Focus/></button>
      <button aria-label="Close imagery" title="Return to study area" onClick={()=>save(null)}><X/></button>
    </div>
    {error?<p role="alert">{error}</p>:(!data || loaded<(compare?2:1)) && <p role="status" className="image-loading">Loading local imagery…</p>}
    {data && <>
      <div className="imagery-row">
        <button aria-pressed={layer==='rgb'} onClick={()=>change({layer:'rgb'})}>True color</button>
        <button aria-pressed={layer==='ndvi'} onClick={()=>change({layer:'ndvi'})}>NDVI</button>
        <button disabled={usable.length<2} aria-pressed={compare} onClick={()=>change({compare:!compare})}>Compare</button>
      </div>
      <div className="imagery-row dates">
        {picker('left')}{compare && <><span>↔</span>{picker('right')}</>}
      </div>
      <p className="legend">{layer==='ndvi'?<>−1 <i/> 0 <i/> +1</>:'10 m · True color'} · Invalid pixels transparent</p>
      <div className="imagery-row">
        <strong>Yearly</strong>
        <button aria-pressed={chart==='ndvi'} onClick={()=>change({chart:'ndvi'})}>Mean NDVI</button>
        <button aria-pressed={chart==='coverage'} onClick={()=>change({chart:'coverage'})}>Coverage</button>
      </div>
      <Chart data={data} metric={chart}/>
      {compare && createPortal(<div className="swipe" ref={track}>
        <span className="swipe-year">{left}</span><span className="swipe-year">{right}</span>
        <div className="swipe-line" style={{left:split+'%'}}><span>‹ ›</span></div>
        <input aria-label="Comparison divider" type="range" min="0" max="100" value={split}
          aria-valuetext={left+' on the left, '+split+' percent. '+right+' on the right.'}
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
