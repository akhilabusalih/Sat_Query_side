import {useEffect,useRef,useState} from 'react'
import {ChevronLeft,ChevronRight} from 'lucide-react'
import {choosePeriod} from './periodSelection'

export type Tick={period:number;label:string;available:boolean;value?:string}
export function Timeline({ticks,left,right,compare,change,chronological}:{
  chronological?:boolean;ticks:Tick[];left:number;right:number;compare:boolean;change:(pair:{left:number;right:number})=>void
}){
  const [selected,select]=useState<'left'|'right'>('right')
  const side=compare?selected:'left'
  const current=side==='left'?left:right
  const index=ticks.findIndex(t=>t.period===current)
  function allowed(t:Tick){
    return t.available && (!chronological || (side==='left'?t.period<right:t.period>left))
  }
  const prev=ticks.slice(0,index).reverse().find(allowed)
  const next=ticks.slice(index+1).find(allowed)
  const rail=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    const el=rail.current
    const item=el?.children[index] as HTMLElement|undefined
    if(!el || !item) return
    el.scrollLeft=item.offsetLeft+(item.offsetWidth-el.clientWidth)/2
  },[index])
  function pick(period:number){
    if(period!==current) change(choosePeriod(left,right,compare,side,period))
  }
  return <div className="time-control">
    {compare && <div className="time-side">
      {(['left','right'] as const).map(s=><button key={s} aria-pressed={s===side} onClick={()=>select(s)}>
        {chronological?(s==='left'?'From':'To'):s==='left'?'Left':'Right'} · {ticks.find(t=>t.period===(s==='left'?left:right))?.label}
      </button>)}
      <small>{chronological?'Select an endpoint, then a year':'Choose a date for the '+side+' side'}</small>
    </div>}
    <div className="time-line">
      <button aria-label="Previous available date" disabled={!prev} onClick={()=>prev&&pick(prev.period)}><ChevronLeft/></button>
      <div className="time-rail" ref={rail} role="group" aria-label="Observation timeline">
        {ticks.map(t=>{
          const marker=t.period===left?'L':compare&&t.period===right?'R':''
          return <button key={t.period} disabled={!allowed(t)} aria-pressed={t.period===current}
            aria-label={t.label+(t.available?'':' unavailable')+(marker&&compare?' '+marker:'')}
            data-marker={marker} title={t.label+(t.available?'':' · No usable imagery')}
            onClick={()=>pick(t.period)}>
            <span>{chronological?(marker==='L'?'From':marker==='R'?'To':''):compare?marker:''}</span><b>{t.label}</b>
            {t.value!==undefined && <small>{t.value}</small>}
          </button>
        })}
      </div>
      <button aria-label="Next available date" disabled={!next} onClick={()=>next&&pick(next.period)}><ChevronRight/></button>
    </div>
  </div>
}
