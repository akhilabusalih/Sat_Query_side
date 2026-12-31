import {useRef, useState, useEffect} from 'react'
import {blank, PreviewGate, stitch, windowMs, recoveryText} from './transcript'

type Session = {
  context: AudioContext
  mic?: MediaStream
  node?: AudioWorkletNode
  preview?: AbortController
  abort: AbortController
  timer?: number
  finishing?: boolean
  submit?: boolean
  complete?: ()=>void
  retry?: ()=>void
}

type Mode = ''|'Recording stopped'|'Waiting for microphone…'|'Listening'|'Finalizing transcription…'|'Transcription failed'

// Aborting a preview stops delivery, but the local model may still hold the
// single inference slot. Only retry a busy final request, with bounded backoff.
async function decode(pcm:Int16Array<ArrayBuffer>, final:boolean, signal:AbortSignal) {
  const timeout=AbortSignal.any([signal,AbortSignal.timeout(final?120000:15000)])
  for(let attempt=0;;attempt++) {
    timeout.throwIfAborted()
    const response=await fetch('/api/voice/transcribe',{
      method:'POST',signal:timeout,body:pcm.buffer,
      headers:{'X-SatQuery':'local','Content-Type':'application/octet-stream'}
    })
    if(final && response.status===429 && attempt<12) {
      await new Promise(resolve=>setTimeout(resolve,Math.min(1500,200*(attempt+1))))
      continue
    }
    if(!response.ok) {
      const detail=await response.json().then(r=>r.detail).catch(()=>null)
      throw Error(typeof detail==='string'?detail:'Check the local voice service.')
    }
    return (await response.json()).text as string
  }
}

export function useVoice(confirm:(text:string,alternative:string)=>void, warn:(text:string)=>void) {
  const current = useRef<Session|null>(null)
  const [mode,setMode] = useState<Mode>('')
  const [prefix,setPrefix] = useState('')
  const [preview,show] = useState(blank)
  const [notice,notify] = useState('')
  const [seconds,tick] = useState(0)
  const wave = useRef<SVGSVGElement>(null)
  const levels = useRef<number[]>([])

  function release(s:Session) {
    clearTimeout(s.timer)
    s.mic?.getTracks().forEach(t=>{t.onended=null;t.stop()})
    s.node?.disconnect()
    if(s.node) s.node.port.onmessage=null
    if(s.context.state!=='closed') void s.context.close()
  }
  function cancel() {
    const s = current.current
    current.current = null
    if(s) {s.abort.abort(); s.preview?.abort(); release(s)}
    levels.current=[]
    setPrefix(''); setMode(''); show(blank); notify(''); tick(0)
  }
  useEffect(()=>{
    window.addEventListener('pagehide',cancel)
    return ()=>{window.removeEventListener('pagehide',cancel); cancel()}
  },[])

  function finish() {
    const s=current.current
    if(s?.complete) {s.complete();return}
    stop(true)
  }
  function stop(submit:boolean) {
    const s = current.current
    if(!s?.node || s.finishing) return
    s.submit=submit
    s.finishing = true
    s.preview?.abort()
    notify('')
    if(submit) setMode('Finalizing transcription…')
    s.node.port.postMessage('flush')
    clearTimeout(s.timer)
    s.timer=window.setTimeout(()=>{
      if(current.current===s) {cancel();warn('Audio capture stalled. Please try again.')}
    },3000)
  }

  async function start(draft:string) {
    if(current.current) return
    warn('')
    if(!navigator.mediaDevices?.getUserMedia || !window.AudioContext) {
      warn('Use localhost in a browser with microphone support.'); return
    }
    let context:AudioContext
    try {context = new AudioContext({sampleRate:16000})}
    catch {warn('This browser cannot record 16 kHz audio.');return}
    const s:Session = {context,abort:new AbortController()}
    current.current = s
    const typed=draft.trimEnd()
    setPrefix(typed)
    setMode('Waiting for microphone…')
    const audio = new Int16Array(60*16000)
    const gate = typed ? new PreviewGate() : null
    let previousEnd=0
    let last=blank
    let n = 0
    async function partial(gate:PreviewGate) {
      const started=performance.now()
      s.preview=new AbortController()
      try {
        const end=n/16
        const start=Math.max(0,end-windowMs)
        const text=await decode(audio.slice(start*16,n),false,s.preview.signal)
        if(current.current!==s || s.finishing) return
        const next=stitch(last,text,start,previousEnd)
        if(next!==last) previousEnd=end
        last=next
        show(last)
        gate.completed(performance.now()-started,n/16)
      } catch {
        gate.disabled=true
      } finally {
        s.preview=undefined
        if(current.current===s && !s.finishing && gate.disabled) notify('Live preview paused. Finish to transcribe.')
      }
    }
    async function end() {
      release(s)
      s.complete=undefined
      s.retry=undefined
      notify('')
      setMode('Finalizing transcription…')
      try {
        if(n<4320) warn('Recording too short. Please try again.')
        else {
          const text=await decode(audio.slice(0,n),true,s.abort.signal)
          if(current.current!==s) return
          if(text) confirm(text,recoveryText(last,text))
          else warn('No clear speech detected. Try again closer to the microphone.')
        }
        cancel()
      } catch(error) {
        if(current.current!==s) return
        setMode('Transcription failed')
        notify((error as Error).message+' Retry within 60 seconds or cancel to discard.')
        s.retry=end
        s.timer=window.setTimeout(()=>{
          if(current.current===s) {cancel(); warn('Recording discarded. Your draft is unchanged.')}
        },60000)
      }
    }
    try {
      s.timer=window.setTimeout(()=>{
        if(current.current===s) {cancel();warn('Microphone did not start. Check permission and try again.')}
      },30000)
      await s.context.resume()
      if(current.current!==s) return
      s.mic = await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,noiseSuppression:true,echoCancellation:true}})
      if(current.current!==s) {release(s);return}
      await s.context.audioWorklet.addModule('/pcm.js')
      if(current.current!==s) return
      const node = s.node = new AudioWorkletNode(s.context,'capture')
      node.port.onmessage = ({data}:{data:Int16Array|null})=>{
        if(current.current!==s) return
        if(data===null) {
          if(s.submit) {void end();return}
          release(s)
          s.complete=end
          setMode('Recording stopped')
          notify('Choose Done to transcribe or Cancel to discard within 60 seconds.')
          s.timer=window.setTimeout(()=>{
            if(current.current===s) {cancel();warn('Recording discarded. Your draft is unchanged.')}
          },60000)
          return
        }
        const part = data.subarray(0,audio.length-n)
        audio.set(part,n); n+=part.length
        tick(Math.floor(n/16000))
        const rms = Math.sqrt(part.reduce((sum,x)=>sum+x*x,0)/Math.max(1,part.length))
        // Draw 25 ms envelopes without re-rendering the conversation on every block.
        for(let i=0;i<part.length;i+=400) {
          const slice=part.subarray(i,i+400)
          const level=Math.sqrt(slice.reduce((sum,x)=>sum+x*x,0)/slice.length)
          levels.current.push(Math.min(19,1+Math.log1p(level/320)*4.6))
        }
        const svg=wave.current
        if(svg) {
          const count=Math.max(1,Math.floor(svg.clientWidth/5))
          levels.current=levels.current.slice(-count)
          const path=Array.from({length:count},(_,i)=>{
            const h=levels.current.at(i-count)??0.5
            return 'M'+(i*5+2.5)+' '+(20-h)+'V'+(20+h)
          }).join('')
          svg.firstElementChild?.setAttribute('d',path)
        }
        if(n===audio.length) stop(!!typed)
        if(gate && !s.finishing && gate.observe(rms,n/16,!!s.preview)) void partial(gate)
      }
      s.context.createMediaStreamSource(s.mic).connect(node).connect(s.context.destination)
      s.mic.getAudioTracks()[0].onended=()=>stop(!!typed)
      setMode('Listening')
      clearTimeout(s.timer)
      s.timer=window.setTimeout(()=>stop(!!typed),60000)
    } catch {
      if(current.current===s) {cancel(); warn('Microphone unavailable. Check browser permission and the input device.')}
    }
  }
  return {mode,prefix,preview,wave,seconds,notice,start,cancel,finish,retry:()=>current.current?.retry?.()}
}
