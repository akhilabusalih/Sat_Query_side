import { useEffect, useRef, useState } from 'react'
import { Pause, Play } from 'lucide-react'
import { Button } from '../../shared/Button'

// Decorative orthographic grid. Coordinates are stylized, never analysis inputs.
const outlines = [
  [30,31, 42,37, 54,28, 58,25, 67,24, 72,19, 77,8, 81,14, 80,16, 88,22, 92,21, 98,15, 102,3, 104,1, 101,14, 106,9, 109,16, 105,21, 119,25, 122,32, 120,40, 128,35, 141,51, 164,60, 179,68, 110,75, 68,68, 51,72, 18,70, 5,58, 10,54, -9,43, -6,36, 10,43, 16,38, 20,42, 30,37],
  [-17,14, -10,29, 0,36, 12,37, 25,31, 32,31, 43,12, 51,11, 44,-2, 35,-25, 20,-35, 10,-14, 9,4, -8,5, -17,14],
  [35,30, 46,30, 56,23, 52,16, 44,13, 35,30],
  [112,-22, 121,-15, 135,-12, 140,-17, 145,-11, 154,-28, 145,-39, 130,-32, 115,-35, 112,-22],
  [-168,66,-123,49,-115,29,-83,9,-90,28,-81,25,-75,39,-54,51,-89,72,-153,72,-168,66],
  [-80,8,-65,11,-35,-7,-56,-37,-70,-55,-81,-6,-80,8],
]

// Sample the silhouettes once so the surface moves with the meridians.
function sampleLand(ctx: CanvasRenderingContext2D) {
  const land: number[][] = []
  for (const line of outlines) {
    const path = new Path2D()
    for (let i=0; i<line.length; i+=2) path.lineTo(line[i],line[i+1])
    for (let lat=-56; lat<76; lat+=.75) {
      const step = .75 / Math.cos(lat*Math.PI/180)
      for (let lon=-180; lon<180; lon+=step) {
        if (ctx.isPointInPath(path,lon,lat)) land.push([lon,lat])
      }
    }
  }
  return land
}

let sampledLand: number[][] | undefined

// Only the near side of each orbit is visible above the cropped horizon.
const passes = [
  {path:'M75 280 Q480 5 1125 99', seconds:24, phase:0.23},
  {path:'M1110 255 Q720 55 92 119', seconds:31, phase:0.21},
  {path:'M80 180 Q590 -112 1120 188', seconds:47, phase:0.58},
]

function Spacecraft({station}: {station:boolean}) {
  return <g className="craft" strokeWidth="2" strokeLinejoin="round">
    <path d={station?'M-35 0H35 M0 -16V16':'M-25 0H25 M0 0V15'}/>
    {(station ? [-29,-17,17,29] : [-17,17]).map(x=>
      <g key={x} transform={`translate(${x} 0)`}>
        <rect className="solar" x="-5" y="-13" width="10" height="26" rx="1"/>
        <path d="M-5 -6H5 M-5 0H5 M-5 6H5" strokeWidth="1"/>
      </g>
    )}
    <rect x="-7" y="-8" width="14" height="16" rx="3"/>
    {station ? <path d="M-4 -16H4V-8H-4Z M-4 8H4V16H-4Z"/> :
      <path d="M-8 12 Q0 22 8 12Z M0 16V21"/>}
  </g>
}

export function Globe({light}: {light:boolean}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const orbits = useRef<SVGSVGElement>(null)
  const angle = useRef(78)
  const [paused, setPaused] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
  useEffect(() => {
    const canvas = ref.current!
    const ctx = canvas.getContext('2d')!
    const rad = Math.PI / 180
    const land = sampledLand ??= sampleLand(ctx)
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    const preference = () => setPaused(motion.matches)
    motion.addEventListener('change', preference)
    function draw() {
      const r = canvas.width * .64
      ctx.clearRect(0,0,canvas.width,canvas.height)
      function point(lon:number, lat:number, start:boolean, dot=false) {
        const a = (lon-angle.current)*rad, b = lat*rad
        const z = Math.cos(a)*Math.cos(b)
        const x = canvas.width/2 + r*Math.sin(a)*Math.cos(b)
        const y = r*1.06 - r*(Math.sin(b)*.82 + z*.572)
        if (z*.82 < Math.sin(b)*.572) return true
        if (dot) {
          if (y<canvas.height) ctx.fillRect(x-1.6,y-1.6,3.2,3.2)
        } else if (start) ctx.moveTo(x,y)
        else ctx.lineTo(x,y)
        return false
      }
      ctx.strokeStyle = light ? '#006aa7' : '#6dd4ff'
      ctx.beginPath()
      for (let i=-180;i<180;i+=10) {
        let start = true
        for (let j=-90;j<=90;j+=2) start = point(i,j,start)
      }
      for (let j=-80;j<=80;j+=10) {
        let start = true
        for (let i=-180;i<=180;i+=2) start = point(i,j,start)
      }
      ctx.globalAlpha = .28
      ctx.lineWidth = 1
      ctx.stroke()
      ctx.fillStyle = ctx.strokeStyle
      ctx.globalAlpha = .74
      for (const [x,y] of land) point(x,y,true,true)
      ctx.globalAlpha = .48
      ctx.lineWidth = 1.4
      ctx.beginPath()
      for (const line of outlines) {
        let start = true
        for(let i=0;i<line.length;i+=2) start = point(line[i],line[i+1],start)
      }
      ctx.stroke()
      ctx.beginPath()
      ctx.globalAlpha = .9
      ctx.arc(canvas.width/2,r*1.06,r,0,Math.PI*2)
      ctx.stroke()
    }
    let timer:number | undefined
    let dragging = false
    function sync() {
      clearInterval(timer)
      if (paused || document.hidden) orbits.current?.pauseAnimations()
      else orbits.current?.unpauseAnimations()
      if(document.hidden) return
      draw()
      if(!paused) timer = window.setInterval(() => {
        if(dragging) return
        angle.current += .105
        draw()
      }, 65)
    }
    let last = 0
    canvas.onpointerdown = e => {
      if (!e.isPrimary) return
      dragging = true
      last = e.clientX
      canvas.setPointerCapture(e.pointerId)
    }
    canvas.onlostpointercapture = () => {dragging = false}
    canvas.onpointermove = e => {
      if(!canvas.hasPointerCapture(e.pointerId)) return
      angle.current -= (e.clientX-last)*100/canvas.clientWidth
      last = e.clientX
      draw()
    }
    sync()
    document.addEventListener('visibilitychange',sync)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange',sync)
      motion.removeEventListener('change',preference)
      canvas.onpointerdown = canvas.onpointermove = canvas.onlostpointercapture = null
    }
  },[paused,light])
  return <div className="globe">
    <canvas aria-hidden="true" width="1200" height="330" ref={ref}/>
    <svg ref={orbits} className="orbit" viewBox="0 0 1200 330" aria-hidden="true">
      {passes.map(({path})=><path key={path} d={path} className="track"/>)}
      {passes.map(({path,seconds,phase},i)=>{
        const timing = {dur:seconds+'s',begin:(-seconds*phase)+'s',repeatCount:'indefinite'}
        return <g key={path}>
          <animateMotion {...timing} path={path} rotate="auto"/>
          <animate {...timing} attributeName="opacity" values="0;1;1;0" keyTimes="0;.08;.92;1"/>
          <Spacecraft station={i===2}/>
        </g>
      })}
    </svg>
    <Button className="absolute bottom-0 right-0" aria-label={paused?'Rotate globe':'Pause globe'} onClick={()=>setPaused(!paused)}>
      {paused?<Play size={15}/>:<Pause size={15}/>}
    </Button>
  </div>
}
