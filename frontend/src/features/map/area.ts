import {area} from '@turf/area'

// Leaflet uses latitude first. Convert to longitude first only at the GeoJSON boundary.
export type Point = [number,number]
export type Shape = 'Rectangle'|'Polygon'
export type Boundary = {points:Point[]; shape:Shape; source:'Custom'|'Sample'|'Imported'; confirmed:boolean}
export const emptyArea:Boundary={points:[],shape:'Rectangle',source:'Custom',confirmed:false}
export const places:Record<string,Point>={
  Mattancherry:[9.958,76.26], Kochi:[9.973,76.275], Ernakulam:[9.981,76.296], Alappuzha:[9.49,76.35],
  Aluva:[10.107,76.35], Thrissur:[10.527,76.214], Thiruvananthapuram:[8.524,76.937],
  Kozhikode:[11.259,75.78], Bengaluru:[12.972,77.594], Mumbai:[19.076,72.878], Delhi:[28.614,77.209]
}
export function valid(p:Point) {
  return p.length===2 && p.every(Number.isFinite) && Math.abs(p[0])<=85 && Math.abs(p[1])<=180
}
export function locate(value:string):Point|undefined {
  const named=Object.keys(places).find(k=>k.toLowerCase()===value.trim().toLowerCase())
  if(named) return places[named]
  const parts=value.trim().split(/\s*,\s*/)
  const point=parts.map(Number) as Point
  if(parts.every(Boolean) && valid(point)) return point
}
export function rectangle(a:Point,b:Point):Point[] {
  return [a,[a[0],b[1]],b,[b[0],a[1]]]
}
function crosses(a:Point,b:Point,c:Point,d:Point) {
  const side=(u:Point,v:Point,w:Point)=>
    (v[0]-u[0])*(w[1]-u[1])-(v[1]-u[1])*(w[0]-u[0])
  return [0,1].every(i=>Math.max(a[i],b[i])>=Math.min(c[i],d[i]) &&
    Math.max(c[i],d[i])>=Math.min(a[i],b[i])) &&
    side(a,b,c)*side(a,b,d)<=0 && side(c,d,a)*side(c,d,b)<=0
}
export function measure(points:Point[]) {
  const n=points.length
  if(n<3 || n>100 || !points.every(valid)) return {error:'Use 3–100 valid vertices.'}
  for(let i=0;i<n;i++){
    const a=points[i], b=points[(i+1)%n]
    if(a[0]===b[0] && a[1]===b[1]) return {error:'Move overlapping corners.'}
    if(Math.abs(a[1]-b[1])>180) return {error:'Date-line crossings are unsupported.'}
    for(let j=i+2;j<n;j++){
      if(i===0 && j===n-1) continue
      if(crosses(a,b,points[j],points[(j+1)%n])) return {error:'Boundary crosses itself.'}
    }
  }
  const ring=[...points,points[0]].map(([lat,lon])=>[lon,lat])
  const km=area({type:'Polygon',coordinates:[ring]})/1e6
  if(!km) return {error:'Draw a larger area.'}
  return {km,error:km>25?'Reduce the area to 25 km² or less.':''}
}
export function parseBoundary(raw:string):Boundary {
  const data=JSON.parse(raw)
  const geometry=data.type==='Feature'?data.geometry:data
  if(geometry.type!=='Polygon'||geometry.coordinates.length!==1) throw Error()
  const ring=geometry.coordinates[0]
  if(ring.length>101 || JSON.stringify(ring[0])!==JSON.stringify(ring.at(-1))) throw Error()
  const points=ring.slice(0,-1).map((p:number[])=>{
    if(!Array.isArray(p)||p.length!==2) throw Error()
    return [p[1],p[0]]
  })
  const result=measure(points)
  if(!result.km) throw Error()
  return {shape:'Polygon',points,confirmed:false,source:'Imported'}
}
export function readArea(id:string):Boundary {
  try {
    const value=JSON.parse(localStorage.getItem('satquery.area.'+id)??'null')
    if(value && !measure(value.points).error) return value
  } catch { /* Invalid or unavailable browser storage */ }
  return emptyArea
}
