import {useEffect,useRef,useState} from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import {Layers,BoxSelect,Check,FileUp,Focus,Search,Undo2,VectorSquare,X} from 'lucide-react'
import {Button} from '../../shared/Button'
import {emptyArea,locate,measure,parseBoundary,places,rectangle,type Point,type Boundary,type Shape} from './area'

const point=(p:L.LatLng):Point=>[+p.lat.toFixed(7),+p.lng.toFixed(7)]
const bounds=(points:Point[])=>L.latLngBounds(points).pad(.18)

export default function StudyMap({area,save,chatId,insert,hidden,canInsert}:{
  area:Boundary; save:(a:Boundary)=>void; chatId:string; insert:()=>void; hidden:boolean; canInsert:boolean
}) {
  const host=useRef<HTMLDivElement>(null)
  const map=useRef<L.Map|null>(null)
  const file=useRef<HTMLInputElement>(null)
  const [drawing,draw]=useState<Shape|null>(null)
  const [draft,set]=useState(area)
  const [past,push]=useState<{draft:Boundary;drawing:Shape|null}[]>([])
  const [dim,toggle]=useState(()=>localStorage.getItem('satquery.dim')!=='false')
  const [search,query]=useState('')
  const [notice,tell]=useState('')
  const [offline,failed]=useState(false)
  const [center,move]=useState('')
  const confirmed=useRef(area)
  confirmed.current=area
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
    const m=map.current=L.map(el,{zoomControl:false,minZoom:2,maxZoom:19,
      maxBounds:[[-85,-180],[85,180]],doubleClickZoom:false})
    const key='satquery.view.'+chatId
    const view=localStorage.getItem(key)?.split(',').map(Number)
    if(view?.length===3 && view.every(Number.isFinite)) m.setView([view[0],view[1]],view[2])
    else if(area.points.length) m.fitBounds(bounds(area.points),{maxZoom:17})
    else m.setView(places.Kochi,12)
    L.control.zoom({position:'topright'}).addTo(m)
    L.control.scale({imperial:false}).addTo(m)
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{
      maxZoom:19,noWrap:true,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).on('tileerror',()=>failed(true)).on('tileload',()=>failed(false)).addTo(m)
    function remember(){
      const pos=point(m.getCenter())
      move(pos.map(x=>x.toFixed(5)).join(', '))
      localStorage.setItem(key,[...pos,m.getZoom()].join(','))
    }
    remember()
    m.on('moveend',remember)
    const observer=new ResizeObserver(()=>{
      if(!el.clientWidth) return
      m.invalidateSize({debounceMoveend:true})
      if(confirmed.current.confirmed && el.clientWidth<500 &&
        !m.getBounds().contains(L.latLngBounds(confirmed.current.points))){
        m.fitBounds(bounds(confirmed.current.points),{animate:false,maxZoom:17})
      }
    })
    observer.observe(el)
    return ()=>{observer.disconnect();m.remove();map.current=null}
  },[chatId])

  useEffect(()=>{
    const m=map.current!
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
  },[drawing,draft,dim])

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
        toggle(!dim);localStorage.setItem('satquery.dim',String(!dim))
      }}><Layers/></Button>
      <Button title="Fit boundary" aria-label="Fit boundary" disabled={!points.length} onClick={()=>fit(points)}><Focus/></Button>
    </div>
    <div ref={host} className="map-view" data-drawing={!!drawing} aria-label="Study area map"/>

    <div className="boundary">
      <div className="boundary-tools">
        <Button title="Two opposite corners" aria-pressed={drawing==='Rectangle'} onClick={()=>begin('Rectangle')}><BoxSelect/>Rectangle</Button>
        <Button aria-pressed={drawing==='Polygon'} onClick={()=>begin('Polygon')}><VectorSquare/>Polygon</Button>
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
        {offline && <p>Map tiles unavailable. Check your connection.</p>}
        {notice && <p>{notice}</p>}
        {drawing==='Rectangle'? (points.length?'Select the opposite corner.':'Select the first corner.'):
         drawing==='Polygon'?'Click to add vertices, then finish the polygon.':
         points.length?<strong>{draft.confirmed?'Confirmed · ':''}{draft.source} area {result.km!==undefined?'· ≈ '+Number(result.km.toPrecision(4))+' km²':''}</strong>:
         'Draw a study area up to 25 km². Map labels do not define city boundaries.'}
        {points.length>=3 && result.error && <p>{result.error}</p>}
        {points.length>0 && !drawing && <p>{draft.confirmed?'Saved in this browser. No imagery checked.':'Drag a corner to adjust. Confirm to replace any saved boundary.'}</p>}
      </div>
      <div className="boundary-actions">
        {!editing && <button onClick={()=>{
          const sample:Boundary={...emptyArea,points:rectangle([9.48,76.34],[9.50,76.36]),source:'Sample'}
          change(sample);fit(sample.points)
        }}>Try Alappuzha sample</button>}
        {draft.confirmed?<><button onClick={()=>change({...draft,confirmed:false})}>Edit</button>
          <button className="primary" disabled={!canInsert} onClick={insert}>Add to draft</button></>:
        drawing?<button className="primary" onClick={()=>draw(null)} disabled={!!result.error}>Finish shape</button>:
        points.length>0?<button className="primary" disabled={!!result.error} onClick={()=>{
          const a={...draft,confirmed:true};save(a);set(a);push([]);tell('');fit(points)
        }}><Check/>Confirm area</button>:area.confirmed?<button onClick={()=>{save(emptyArea);push([])}}>Remove saved area</button>:null}
        {!draft.confirmed && (past.length>0 || drawing) && <button onClick={()=>{draw(null);set(area);push([]);tell('');fit(area.points)}}>Cancel</button>}
      </div>
    </div>
  </div>
}
