import {useEffect,useRef,useState,type RefObject} from 'react'
import type {Message} from './api'
import {questions,readingIndex} from './navigation'

type Props={
  messages:Message[]
  thread:RefObject<HTMLDivElement|null>
  follow:RefObject<boolean>
  compact:boolean
}

export function ConversationNavigator({messages,thread,follow,compact}:Props) {
  const turns=questions(messages)
  const [active,setActive]=useState(-1)
  const [scrolling,setScrolling]=useState(false)
  const [hover,setHover]=useState(-1)
  const [tip,setTip]=useState<{index:number;top:number}|null>(null)
  const list=useRef<HTMLDivElement>(null)
  const previewTimer=useRef<number>(undefined)
  const count=turns.length

  useEffect(()=>{
    const pane=thread.current!
    const content=pane.querySelector<HTMLElement>('.messages')!
    const targets=Array.from(content.querySelectorAll<HTMLElement>(':scope > p'))
    let timer:number
    function measure(){
      const remaining=pane.scrollHeight-pane.clientHeight
      setActive(remaining<=1 ? -1 : readingIndex(targets.map(t=>t.offsetTop),pane.scrollTop,remaining))
    }
    function scroll(){
      measure()
      setScrolling(true)
      clearTimeout(timer)
      timer=window.setTimeout(()=>setScrolling(false),80)
    }
    const observer=new ResizeObserver(measure)
    observer.observe(pane)
    observer.observe(content)
    pane.addEventListener('scroll',scroll)
    measure()
    return ()=>{
      observer.disconnect()
      pane.removeEventListener('scroll',scroll)
      clearTimeout(timer)
    }
  },[thread,count])

  useEffect(()=>{
    const box=list.current
    if(!box || box.matches(':hover,:focus-within')) return
    const button=box.children[active] as HTMLElement
    if(button) box.scrollTop=button.offsetTop-(box.clientHeight-button.offsetHeight)/2
  },[active])
  useEffect(()=>()=>clearTimeout(previewTimer.current),[])

  function clear(){
    clearTimeout(previewTimer.current)
    setHover(-1)
    setTip(null)
  }
  function inspect(index:number,button:HTMLElement,delay:number){
    clear()
    setHover(index)
    previewTimer.current=window.setTimeout(()=>{
      if(!thread.current || !button.isConnected) return
      const bounds=button.getBoundingClientRect()
      setTip({index,top:bounds.top+bounds.height/2-thread.current.getBoundingClientRect().top})
    },delay)
  }
  function jump(index:number){
    const pane=thread.current!
    const target=pane.querySelectorAll<HTMLElement>('.messages > p')[index]
    if(!target) return
    clear()
    follow.current=false
    pane.scrollTop=target.offsetTop-16
    // Near the end, multiple questions can share the same clamped scroll offset.
    if(!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      target.animate([{boxShadow:'0 0 0 2px var(--accent)'},{boxShadow:'0 0 0 2px transparent'}],{duration:900})
    }
    pane.focus({preventScroll:true})
  }
  if(active<0 || !count) return null
  const turn=tip && turns[tip.index]
  return <div className="turn-anchor">
    <div className="turn-rail" role="navigation" aria-label="Conversation questions"
      data-visible={scrolling || hover!==-1} onMouseLeave={clear} onBlur={clear}
      onKeyDown={e=>{
        if(e.key==='Escape'){
          e.stopPropagation()
          clear()
          thread.current?.focus({preventScroll:true})
          return
        }
        const index=Number((e.target as HTMLElement).dataset.index)
        const next=({ArrowUp:index-1,ArrowDown:index+1,Home:0,End:count-1} as Record<string,number>)[e.key]
        if(next===undefined) return
        e.preventDefault()
        const button=list.current!.children[Math.max(0,Math.min(count-1,next))] as HTMLElement
        button.focus({preventScroll:true})
        const box=list.current!
        if(button.offsetTop<box.scrollTop) box.scrollTop=button.offsetTop
        else if(button.offsetTop+button.offsetHeight>box.scrollTop+box.clientHeight)
          box.scrollTop=button.offsetTop+button.offsetHeight-box.clientHeight
      }}>
      <div className="turn-list" ref={list} onScroll={e=>{
        const focused=e.currentTarget.querySelector<HTMLButtonElement>('button:focus-visible')
        if(focused) inspect(Number(focused.dataset.index),focused,0)
        else setTip(null)
      }}>
        {turns.map(({run,question},i)=><button type="button" key={run} data-index={i}
          tabIndex={i===active?0:-1} aria-label={'Question '+(i+1)+'. '+question}
          aria-current={active===i?'location':undefined}
          data-distance={hover<0?undefined:Math.abs(i-hover)}
          onMouseEnter={e=>inspect(i,e.currentTarget,250)}
          onMouseLeave={clear}
          onFocus={e=>inspect(i,e.currentTarget,0)}
          onClick={()=>jump(i)}><i/></button>)}
      </div>
    </div>
    {tip && turn && <div aria-hidden="true" className="turn-preview" style={{top:'clamp(54px,'+tip.top+'px,100cqh - 54px)'}}>
      <strong>{turn.question}</strong>
      {!compact && turn.answer && <span>{turn.answer}</span>}
    </div>}
  </div>
}
