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
      const r = canvas.width * .473
      ctx.clearRect(0,0,canvas.width,canvas.height)
      const ocean=ctx.createRadialGradient(600,475,80,600,r*1.08,r)
      const colors=light?['#c5dff8','#ddeefe','#94caff']:['#05152e','#092551','#1773dd']
      ocean.addColorStop(0,colors[0]);ocean.addColorStop(.92,colors[1]);ocean.addColorStop(1,colors[2])
      ctx.beginPath()
      ctx.arc(600,r*1.08,r,0,2*Math.PI)
      ctx.fillStyle=ocean
      ctx.fill()
      function point(lon:number, lat:number, start:boolean, dot=false) {
        const a = (lon-angle.current)*rad, b = lat*rad
        const z = Math.cos(a)*Math.cos(b)
        const x = canvas.width/2 + r*Math.sin(a)*Math.cos(b)
        const y = r*1.08 - r*(Math.sin(b)*.99 + z*.14)
        if (z*.99 < Math.sin(b)*.14) return true
        if (dot) {
          if (y<canvas.height) {
            const size=1+1.5*Math.max(0,z)
            ctx.moveTo(x+size,y)
            ctx.arc(x,y,size,0,Math.PI*2)
          }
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
      ctx.globalAlpha=.13
      ctx.stroke()
      const dots=ctx.createLinearGradient(0,40,0,510)
      dots.addColorStop(0,light?'#4d94da':'#54baff')
      dots.addColorStop(.5,light?'#2167bc':'#1584ff')
      dots.addColorStop(1,light?'#005798':'#48d6ff')
      ctx.fillStyle=dots
      ctx.globalAlpha=1
      ctx.beginPath()
      for(const [x,y] of land) point(x,y,true,true)
      ctx.fill()
      ctx.strokeStyle=light?'#89b7e4':'#6bcaff'
      ctx.lineWidth=2
      ctx.beginPath()
      ctx.arc(canvas.width/2,r*1.08,r,0,Math.PI*2)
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
    <canvas aria-hidden="true" width="1200" height="570" ref={ref}/>
    <svg ref={orbits} className="orbit" viewBox="0 0 1200 570" aria-hidden="true">
      <path className="track" d="M130 505 Q238 140 560 48 M410 555 Q478 211 710 63 M785 535 Q832 263 828 95"/>
      <g>
        <animateTransform attributeName="transform" type="translate" values="838 65;739 140;648 240;564 350;490 482"
          dur="32s" repeatCount="indefinite" begin="-9s"/>
        <animate attributeName="opacity" values="0;1;1;0" keyTimes="0;.12;.67;1" dur="32s" repeatCount="indefinite" begin="-9s"/>
        <path d="M0 12 L-145 227 L-68 249 Z" fill="currentColor" fillOpacity=".22" stroke="currentColor"/>
        <path d="M-145 227 L-68 249 L-79 277 L-159 253Z" fill="currentColor" fillOpacity=".3" stroke="currentColor" strokeWidth="2"/>
        <g transform="rotate(24)" stroke="#cadff9" strokeWidth="2">
          <path d="M-46 0H46" strokeWidth="4"/>
          <rect x="-12" y="-11" width="24" height="23" rx="4" fill="#a6bcd4"/>
          <path d="M-10 13 Q0 30 10 13Z" fill="white"/>
          {[-49,19].map(x=><g key={x} transform={`translate(${x} -9)`}>
            <rect width="30" height="18" fill="#215aaf"/>
            <path d="M10 0v18 M20 0v18 M0 9h30" strokeWidth="1"/>
          </g>)}
        </g>
      </g>
    </svg>
    <Button className="absolute bottom-0 right-0" aria-label={paused?'Rotate globe':'Pause globe'} onClick={()=>setPaused(!paused)}>
      {paused?<Play size={15}/>:<Pause size={15}/>}
    </Button>
  </div>
}
