import {smoothZoom} from './smoothZoom'
import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import L from 'leaflet'
import type {MapState,Camera} from './useGeography'
import {api} from '../chat/api'
import {Imagery} from './Imagery'
import {AnalysisPanel} from './AnalysisPanel'
import 'leaflet/dist/leaflet.css'
import {Layers,BoxSelect,Check,FileUp,Focus,Search,Undo2,VectorSquare,X} from 'lucide-react'
import {Button} from '../../shared/Button'
import {emptyArea,locate,measure,parseBoundary,places,rectangle,type Point,type Boundary,type Shape} from './area'

const point=(p:L.LatLng):Point=>[+p.lat.toFixed(7),+p.lng.toFixed(7)]
const bounds=(points:Point[])=>L.latLngBounds(points).pad(.18)

type Version={version:number;area:Boundary|null;created:string;area_km2:number|null}

export default function StudyMap({area,save,chatId,insert,hidden,canInsert,legacy,
  chatAnalysis,focus,editingArea,viewer,view,dim,update,version,saving,failedSave,readOnly}:{
  chatAnalysis:boolean; focus?:{point:Point}; editingArea:(editing:boolean)=>void
  viewer:MapState['viewer']; view:Camera|null; dim:boolean; update:(patch:Partial<MapState>)=>void; version:number
  saving:boolean; failedSave:boolean; readOnly:boolean; legacy?:Boundary
  area:Boundary; save:(a:Boundary)=>void; chatId:string; insert:()=>void; hidden:boolean; canInsert:boolean
}) {
  const host=useRef<HTMLDivElement>(null)
  const map=useRef<L.Map|null>(null)
  const [leaflet,ready]=useState<L.Map|null>(null)
  const fitResult=useRef(false)
  const previousViewer=useRef(viewer)
  useLayoutEffect(()=>{
    if(viewer && previousViewer.current?.run!==viewer.run) fitResult.current=true
    previousViewer.current=viewer
  },[viewer])
  const file=useRef<HTMLInputElement>(null)
  const [drawing,draw]=useState<Shape|null>(null)
  const [draft,set]=useState(legacy??area)
  const [past,push]=useState<{draft:Boundary;drawing:Shape|null}[]>([])
  const [versions,list]=useState<Version[]>([])
  const [loading,load]=useState(false)
  const updater=useRef(update)
  updater.current=update
  async function previous(before:number){
    load(true)
    try{
      const rows=await api<Version[]>('/chats/'+chatId+'/areas?before='+before)
      list(old=>before===version?rows:[...old,...rows])
    }catch{tell('Could not load earlier areas.')}
    finally{load(false)}
  }
  useEffect(()=>{list([])},[version])
  const [search,query]=useState('')
  const [notice,tell]=useState('')
  const [offline,failed]=useState(false)
  const [center,move]=useState('')
  const {points}=draft
  const result=measure(points)
  function change(next:Boundary) {
    push(old=>[...old.slice(-39),{draft,drawing}])
    set(next)
    tell('')
  }
  function begin(shape:Shape) {
    change({...emptyArea,shape})
    draw(shape)
  }
  function fit(list:Point[]) {
    if(list.length) map.current?.fitBounds(bounds(list),{maxZoom:17})
  }

  useEffect(()=>{
    const el=host.current!
    const m=map.current=L.map(el,{zoomControl:false,scrollWheelZoom:false,zoomSnap:0,zoomDelta:.5,zoomAnimation:false,minZoom:2,maxZoom:19,
      maxBounds:[[-85,-180],[85,180]],doubleClickZoom:false})
    if(view) m.setView([view[0],view[1]],view[2])
    else if(points.length) m.fitBounds(bounds(points),{maxZoom:17})
    else m.setView(places.Kochi,12)
    L.control.zoom({position:'topright'}).addTo(m)
    L.control.scale({imperial:false}).addTo(m)
    const streets=L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{
      maxZoom:19,updateWhenZooming:false,noWrap:true,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).on('tileerror',()=>failed(true)).on('tileload',()=>failed(false)).addTo(m)
    L.control.layers({'OpenStreetMap':streets,'Plain background':L.layerGroup()}, {},
      {position:'topright',collapsed:true}).addTo(m)
    function remember(persist=true){
      const pos=point(m.getCenter())
      move(pos.map(x=>x.toFixed(5)).join(', '))
      if(persist) updater.current({view:[...pos,m.getZoom()]})
    }
    const detachZoom=smoothZoom(m)
    ready(m)
    remember(false)
    m.on('moveend',()=>{if(el.clientWidth) remember()})
    const observer=new ResizeObserver(()=>{
      if(!el.clientWidth) return
      m.invalidateSize({debounceMoveend:true})
    })
    observer.observe(el)
    return ()=>{detachZoom();observer.disconnect();m.remove();map.current=null}
  },[chatId])

  useEffect(()=>{
    const m=map.current!
    if(viewer) return
    const group=L.layerGroup().addTo(m)
    const options={color:dim?'#68f2fe':'#054785',weight:3,fillColor:'#05bee9',fillOpacity:.23}
    if(points.length>=3) L.polygon(points,options).addTo(group)
    else if(points.length) L.polyline(points,options).addTo(group)
    points.forEach((p,i)=>{
      const marker=L.marker(p,{icon:L.divIcon({className:'vertex',iconSize:[14,14]}),
        draggable:!draft.confirmed,alt:'Corner '+(i+1)}).addTo(group)
      marker.on('dragend',()=>{
        const end=point(marker.getLatLng())
        const updated=draft.shape==='Rectangle' && points.length===4?
          rectangle(end,points[(i+2)%4]):points.map((v,j)=>i===j?end:v)
        change({...draft,source:'Custom',points:updated})
      })
    })
    function click(e:L.LeafletMouseEvent) {
      if(!drawing) return
      if(points.length>=100) {tell('Maximum 100 vertices. Finish the polygon or undo.');return}
      const end=point(e.latlng)
      if(drawing==='Rectangle' && points.length){
        change({...draft,points:rectangle(points[0],end)})
        draw(null)
      } else change({...draft,points:[...points,end]})
    }
    function keydown(e:L.LeafletKeyboardEvent){
      if(e.originalEvent.key==='Enter' && e.originalEvent.target===host.current && drawing) {
        click({latlng:m.getCenter()} as L.LeafletMouseEvent)
      }
    }
    m.on('keydown',keydown)
    m.on('click',click)
    return ()=>{m.off('click',click);m.off('keydown',keydown);group.remove()}
  },[drawing,draft,dim,!!viewer])

  useEffect(()=>{
    if(focus) map.current?.setView(focus.point,13,{animate:false})
  },[focus])
  useEffect(()=>{
    editingArea(!!drawing || !draft.confirmed && (draft.points.length>0 || area.confirmed))
  },[draft,drawing,area.confirmed,editingArea])

  function undo(){
    const previous=past.at(-1)
    if(!previous) return
    set(previous.draft)
    push(p=>p.slice(0,-1))
    draw(previous.drawing)
    tell('')
  }
  function find(){
    const pos=locate(search)
    if(!pos) {tell('Choose a listed city or enter latitude, longitude.');return}
    map.current?.setView(pos,13)
    tell('Map centered. The study area has not changed.')
  }
  const editing=!!drawing || points.length>0
  return <div className="study" hidden={hidden} data-dim={dim}>
    <div className="map-search">
      <input list="cities" aria-label="City or latitude, longitude" placeholder="City or lat, lon" value={search}
        onChange={e=>query(e.target.value)} onKeyDown={e=>{if(e.key==='Enter') find()}}/>
      <datalist id="cities">{Object.keys(places).map(p=><option key={p}>{p}</option>)}</datalist>
      <Button title="Center map" aria-label="Center map" onClick={find}><Search/></Button>
      <Button title="Dim basemap" aria-label="Dim basemap" aria-pressed={dim} onClick={()=>{
        update({dim:!dim})
      }}><Layers/></Button>
      {!viewer && <Button title="Fit boundary" aria-label="Fit boundary" disabled={!points.length} onClick={()=>fit(points)}><Focus/></Button>}
    </div>
    {viewer && notice && <button className="search-status" onClick={()=>tell('')} role="status">{notice} Close</button>}
    <div className="map-frame">
      <div ref={host} className="map-view" data-drawing={!!drawing && !viewer} aria-label="Study area map"/>
    </div>
    {viewer && leaflet && <Imagery key={viewer.run} map={leaflet} chat={chatId} viewer={viewer}
      version={version} fitResult={fitResult} save={next=>update({viewer:next})}/>}

    <div className="boundary" hidden={!!viewer}>
      {version>1 && <div className="area-history">
        <button disabled={loading || saving} onClick={()=>versions.length?list([]):previous(version)}>
          {versions.length?'Close history':'Earlier areas'}</button>
        {versions.length>0 && <div>{versions.map(row=>
          <button key={row.version} disabled={!row.area} onClick={()=>{
            const a=row.area!
            change({...a,confirmed:false});draw(null);fit(a.points);list([])
            tell('Review version '+row.version+'. Confirm to save it as the current area.')
          }}>v{row.version} · {row.area?row.area.shape+' · '+row.area_km2?.toFixed(3)+' km²':'Removed'} · {new Date(row.created).toLocaleString()}</button>)}
          {versions.at(-1)!.version>1 && <button disabled={loading} onClick={()=>previous(versions.at(-1)!.version)}>Load older</button>}
        </div>}
      </div>}
      <div className="boundary-tools">
        <Button className={chatAnalysis&&!drawing&&!points.length?'draw-guide':''} title="Two opposite corners"  aria-pressed={drawing==='Rectangle'} onClick={()=>begin('Rectangle')}><BoxSelect/>{chatAnalysis?'Draw rectangle':'Rectangle'}</Button>
        {!chatAnalysis && <Button aria-pressed={drawing==='Polygon'} onClick={()=>begin('Polygon')}><VectorSquare/>Polygon</Button>}
        <Button aria-label="Import GeoJSON" title="Import GeoJSON" onClick={()=>file.current?.click()}><FileUp/></Button>
        <input hidden ref={file} type="file" accept=".geojson,.json" onChange={async e=>{
          const f=e.target.files?.[0];e.target.value=''
          if(!f) return
          try {
            if(f.size>100000) throw Error()
            const a=parseBoundary(await f.text())
            change(a);draw(null);fit(a.points)
          }catch{tell('Use a single GeoJSON polygon, no holes, up to 100 vertices and 100 KB.')}
        }}/>
        <Button aria-label="Undo edit" disabled={!past.length} title="Undo edit" onClick={undo}><Undo2/></Button>
        {editing && <Button aria-label="Clear selection" title="Clear selection" onClick={()=>{change(emptyArea);draw(null)}}><X/></Button>}
      </div>
      <small>Center · {center}{drawing && ' · Focus map and press Enter to place point'}</small>
      <div role="status">
        {readOnly && <p>Archived chat. Restore to save changes.</p>}
        {legacy && <p>Previous browser selection. Review and confirm to save.</p>}
        {saving && <p>Saving map…</p>}
        {offline && <p>Map tiles unavailable. Check your connection.</p>}
        {notice && <p>{notice}</p>}
        {drawing==='Rectangle'? (points.length?'Select the opposite corner.':'Select the first corner.'):
         drawing==='Polygon'?'Click to add vertices, then finish the polygon.':
         points.length?<strong>{draft.confirmed?'Confirmed · ':''}{draft.source} area {result.km!==undefined?'· ≈ '+Number(result.km.toPrecision(4))+' km²':''}</strong>:
         'Draw a study area up to 25 km². Map labels do not define city boundaries.'}
        {points.length>=3 && result.error && <p>{result.error}</p>}
        {points.length>0 && !drawing && <p>{draft.confirmed?(failedSave?'Unsaved changes.':!chatId?'Saved in this browser until first Send.':saving?'':'Saved in chat · v'+version):'Drag a corner to adjust. Confirm to replace any saved boundary.'}</p>}
      </div>
      <div className="boundary-actions">
        {!editing && !chatAnalysis && <button onClick={()=>{
          const sample:Boundary={...emptyArea,points:rectangle([9.48,76.34],[9.50,76.36]),source:'Sample'}
          change(sample);fit(sample.points)
        }}>Try Alappuzha sample</button>}
        {draft.confirmed?<><button onClick={()=>change({...draft,confirmed:false})}>Edit</button>
          {chatAnalysis?<span role="status"><button onClick={()=>{
            update({mode:'Split'})
            requestAnimationFrame(()=>document.querySelector<HTMLElement>('[data-guide="current"]')?.scrollIntoView({block:'center'}))
          }}>Go to next step in chat</button></span>:
            <button className="primary" disabled={!canInsert} onClick={insert}>Add to draft</button>}</>:
        drawing==='Rectangle'?null:drawing?<button className="primary"  onClick={()=>draw(null)} disabled={!!result.error}>Finish shape</button>:
        points.length>0?<button className="primary" disabled={readOnly || failedSave || !!result.error} onClick={()=>{
          const a={...draft,confirmed:true};save(a);set(a);push([]);tell('');fit(points)
        }}><Check/>Confirm area</button>:area.confirmed?<button disabled={readOnly || failedSave} onClick={()=>{save(emptyArea);push([])}}>Remove saved area</button>:null}
        {!draft.confirmed && (past.length>0 || drawing) && <button onClick={()=>{draw(null);set(area);push([]);tell('');fit(area.points)}}>Cancel</button>}
      </div>
      {chatAnalysis?null:chatId?<AnalysisPanel key={chatId} chatId={chatId} version={version} hidden={hidden || !!viewer}
        show={next=>{
          fitResult.current=true
          host.current!.closest('.study')!.scrollTop=0
          update({viewer:next})
        }} readOnly={readOnly}
        blocked={chatAnalysis?'Review the current analysis request in chat.':readOnly?'Restore this chat to run analyses.':saving || failedSave?'Save the map before planning.':
          !draft.confirmed || !area.confirmed || drawing || legacy?'Confirm a rectangle to plan an analysis.':
          area.shape!=='Rectangle'?'Analysis requires a rectangle. Your polygon remains saved.':''}/>:
        draft.confirmed && <p>Send a message to save this area and unlock analysis.</p>}
    </div>
  </div>
}
