import L from 'leaflet'

// Leaflet 1.9's touch/fly animation primitives keep all layers in the same
// coordinate space and emit one moveend per gesture. Fall back on upgrades.
type Motion=L.Map & {
  _moveStart:(zoom:boolean)=>void
  _move:(center:L.LatLng,z:number,options:{pinch:boolean})=>void
  _moveEnd:(zoom:boolean)=>void
}
export function smoothZoom(map:L.Map){
  const m=map as Motion
  const el=m.getContainer()
  if(!m._move || !m._moveStart || !m._moveEnd || !L.Browser.any3d){
    m.scrollWheelZoom.enable()
    return ()=>{}
  }
  let frame=0,target=0,last=0,anchor=L.point(0,0)
  const reduce=window.matchMedia('(prefers-reduced-motion: reduce)')
  function finish(){
    if(!frame) return
    cancelAnimationFrame(frame)
    frame=0
    m.fire('zoom') // Commit tiles at the final level, including interrupted gestures.
    m._moveEnd(true)
    el.classList.remove('smooth-wheel')
  }
  function advance(now:number){
    const z=m.getZoom()
    const factor=1-Math.exp(-Math.max(1,now-last)/52)
    last=now
    const done=reduce.matches || Math.abs(target-z)<.005
    const next=done?target:z+(target-z)*factor
    const offset=anchor.subtract(m.getSize().divideBy(2))
    const center=m.unproject(m.project(m.getCenter(),z).add(offset.multiplyBy(1-2**(z-next))),z)
    m._move(center,next,{pinch:true})
    if(done) finish()
    else frame=requestAnimationFrame(advance)
  }
  function wheel(e:WheelEvent){
    if(e.ctrlKey || e.metaKey || !e.deltaY || e.defaultPrevented) return
    e.preventDefault()
    anchor=m.mouseEventToContainerPoint(e)
    const delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?120:1)
    animate(-Math.max(-.65,Math.min(.65,delta/200)))
  }
  function zoomButton(e:MouseEvent){
    const button=(e.target as Element).closest('.leaflet-control-zoom-in,.leaflet-control-zoom-out')
    if(!button) return
    e.preventDefault()
    e.stopPropagation()
    anchor=m.getSize().divideBy(2)
    animate((button.classList.contains('leaflet-control-zoom-in')?1:-1)*(e.shiftKey?2:.5))
  }
  function animate(amount:number){
    const base=frame?target:m.getZoom()
    target=Math.min(m.getMaxZoom(),Math.max(m.getMinZoom(),base+amount))
    if(frame || target===base) return
    m.stop()
    el.classList.add('smooth-wheel')
    m._moveStart(true)
    last=performance.now()
    frame=requestAnimationFrame(advance)
  }
  el.addEventListener('click',zoomButton,true)
  el.addEventListener('wheel',wheel,{passive:false})
  el.addEventListener('pointerdown',finish,true)
  m.on('movestart',finish)
  return ()=>{
    cancelAnimationFrame(frame)
    m.off('movestart',finish)
    el.removeEventListener('pointerdown',finish,true)
    el.removeEventListener('click',zoomButton,true)
    el.removeEventListener('wheel',wheel)
    el.classList.remove('smooth-wheel')
  }
}
