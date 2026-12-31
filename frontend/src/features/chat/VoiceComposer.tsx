import {useEffect,useRef} from 'react'
import {Check,RotateCw,X} from 'lucide-react'
import type {useVoice} from './useVoice'

export function VoiceComposer({voice}:{voice:ReturnType<typeof useVoice>}) {
  const {mode,preview,wave,seconds,notice,cancel,finish,retry}=voice
  const panel=useRef<HTMLDivElement>(null)
  useEffect(()=>{panel.current?.focus()},[])
  const transcript=useRef<HTMLDivElement>(null)
  const listening=mode==='Listening'
  const canFinish=listening || mode==='Recording stopped'
  const failed=mode==='Transcription failed'
  const remaining=listening && seconds>=50
  useEffect(()=>{
    const box=transcript.current
    if(box) box.scrollTop=box.scrollHeight
  },[preview])
  useEffect(()=>{
    function key(e:KeyboardEvent) {
      if(e.isComposing || e.repeat) return
      if(e.key==='Escape') {e.preventDefault();cancel()}
      if(canFinish && e.key==='Enter' && (e.ctrlKey||e.metaKey)) {e.preventDefault();finish()}
    }
    window.addEventListener('keydown',key)
    return ()=>window.removeEventListener('keydown',key)
  },[canFinish,cancel,finish])
  return <div className="dictation" ref={panel} tabIndex={-1} role="group" aria-label="Voice input" data-listening={listening} data-failed={failed}>
    <div className="voice-head">
      <strong role="status"><i/>{mode}{listening?'…':''}</strong>
      <time>{String(Math.floor(seconds/60)).padStart(2,'0')}:{String(seconds%60).padStart(2,'0')}</time>
    </div>
    {voice.prefix && <div className="transcript" ref={transcript} aria-label="Draft and live transcript" role="region" tabIndex={0}>
      {voice.prefix}{' '}<span aria-live="polite">{preview.stable}</span>{' '}
      <span>{preview.pending}</span>
    </div>}
    <svg ref={wave} className="wave" aria-hidden="true"><path/></svg>
    {remaining && <small role="status">Recording stops at 01:00</small>}
    {notice && <small role={failed?'alert':'status'}>{notice}</small>}
    <div className="voice-actions">
      <button type="button" aria-label="Cancel recording" title="Cancel (Esc)" aria-keyshortcuts="Escape" onClick={cancel}><X/>Cancel</button>
      <small>Local voice input</small>
      {failed ? <button type="button" onClick={retry}><RotateCw/>Retry</button> :
        <button type="button" disabled={!canFinish} title="Done (Ctrl + Enter)" aria-keyshortcuts="Control+Enter Meta+Enter" onClick={finish}><Check/>Done</button>}
    </div>
  </div>
}
