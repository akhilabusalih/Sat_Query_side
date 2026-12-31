import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { BoxSelect, Archive, ArchiveRestore, Copy, Pencil, RotateCw, Square, ArrowUp, Image, Leaf, MessageSquare, Mic, Moon, PanelLeft, Plus, Satellite, Search, Sun, X } from 'lucide-react'
import {ConversationNavigator} from '../features/chat/ConversationNavigator'
import { Globe } from '../features/chat/Globe'
import { accepted, empty } from '../features/chat/session'
import Markdown from 'react-markdown'
import {useHistory} from '../features/chat/useHistory'
import {VoiceComposer} from '../features/chat/VoiceComposer'
import {useVoice} from '../features/chat/useVoice'
import { Button } from '../shared/Button'

import {Services} from '../features/chat/Services'
import {readArea, measure, type Boundary} from '../features/map/area'
const StudyMap=lazy(()=>import('../features/map/StudyMap'))
type Mode = 'Chat'|'Split'|'Map'

const suggestions = [
  {icon: Leaf, title: 'Explore NDVI', prompt: 'What does NDVI measure?'},
  {icon: Image, title: 'Choose imagery', prompt: 'Which imagery should I use to compare vegetation over time?'},
  {icon: Satellite, title: 'Plan a comparison', prompt: 'What imagery do I need to compare two dates?'},
]

function Brand() {
  return <div className="brand">
    <svg width="34" height="34" viewBox="0 0 36 36" fill="none" stroke="currentColor" strokeWidth="1.65" aria-hidden="true">
      <circle cx="18" cy="18" r="11"/>
      <ellipse cx="18" cy="18" rx="18" ry="5" transform="rotate(-35 18 18)"/>
      <path d="M8 16Q19 14 22 8M14 28Q25 23 28 19"/>
      <circle cx="29" cy="7" r="2.6" fill="currentColor"/>
    </svg>
    SatQuery <span>AI</span>
  </div>
}

const compact = matchMedia('(max-width: 800px)')
function Attachment({file, remove}: {file:File; remove?:()=>void}) {
  const [src,setSrc] = useState<string>()
  useEffect(()=>{
    if (!['image/png','image/jpeg','image/webp'].includes(file.type)) return
    const url = URL.createObjectURL(file)
    setSrc(url)
    return ()=>URL.revokeObjectURL(url)
  },[file])
  return <span className="attachment" title={file.name}>
    {src && <img src={src} alt="" onError={()=>setSrc(undefined)}/>}
    <span className="truncate">{file.name}</span>
    {remove && <Button aria-label={'Remove '+file.name} onClick={remove}><X/></Button>}
  </span>
}

export function App() {
  const [session, update] = useState(empty)
  const [id, select] = useState(()=>localStorage.getItem('satquery.chat')??'')
  const [warning,warn] = useState('')
  const [archived,showArchived] = useState(false)
  const follow = useRef(true)
  const navigation = useRef(0)
  useEffect(()=>{localStorage.setItem('satquery.chat',id)},[id])
  const [light, theme] = useState(()=>localStorage.getItem('satquery.theme')==='light')
  useEffect(()=>{localStorage.setItem('satquery.theme',light?'light':'dark')},[light])
  const [mode,layout]=useState<Mode>('Chat')
  const [width,resizeChat]=useState(36)
  const [area,setArea]=useState(()=>readArea(id))
  useEffect(()=>setArea(readArea(id)),[id])
  const beforeMap=useRef(false)
  const [mapOpened,openMap]=useState(false)
  function switchMode(next:Mode){
    if(mode==='Chat' && next!=='Chat') {
      beforeMap.current=open
      openMap(true)
      sidebar(false)
    }
    if(next==='Chat' && mode!=='Chat') sidebar(!compact.matches && beforeMap.current)
    layout(next)
  }
  function saveArea(value:Boundary){
    localStorage.setItem('satquery.area.'+id,JSON.stringify(value))
    setArea(value)
  }
  function insert(){
    const km=measure(area.points).km
    const summary=area.source+' study area (~'+km?.toFixed(3)+' km²). Boundary vertices (latitude, longitude): '+
      area.points.map(p=>p.join(', ')).join(' / ')+'. Help me plan a comparison.'
    if(new TextEncoder().encode(draft+' '+summary).length>1300){
      warn('The full boundary exceeds the chat limit. Simplify the shape or shorten the draft.')
    } else edit([draft,summary].filter(Boolean).join(' '))
    switchMode('Chat')
    requestAnimationFrame(()=>input.current?.focus())
  }
  const [mobile, setMobile] = useState(compact.matches)
  const [open, sidebar] = useState(!mobile)
  const [query, search] = useState('')
  const input = useRef<HTMLTextAreaElement>(null)
  const picker = useRef<HTMLInputElement>(null)

  const thread = useRef<HTMLDivElement>(null)
  const panelButton = useRef<HTMLButtonElement>(null)
  const searchBox = useRef<HTMLInputElement>(null)
  const history = useHistory(id,query,select,warn)
  const {current,running,pending} = history
  const draft = session.drafts[id] ?? ''
  const term = query.trim().toLowerCase()
  const files = session.files[id] ?? []
  const results = history.list.filter(c=>c.archived===archived)
  const [undo,setUndo]=useState<{draft:string; alternative:string}|null>(null)
  const voice = useVoice((text,alternative)=>{
    edit([draft.trimEnd(),text].filter(Boolean).join(' '))
    setUndo({draft,alternative})
  },warn)
  const recording = !!voice.mode
  const wasRecording=useRef(false)
  useEffect(()=>{
    if(wasRecording.current && !recording) input.current?.focus()
    wasRecording.current=recording
  },[recording])

  function attach(next:File[]) {
    update(s=>({...s, files:{...s.files,[id]:next}}))
  }

  function edit(value:string) {
    setUndo(null)
    update(s=>({...s,drafts:{...s.drafts,[id]:value}}))
  }
  function navigate(key:string) {
    if(!key) {
      localStorage.removeItem('satquery.area.')
      localStorage.removeItem('satquery.view.')
    }
    setArea(readArea(key))
    switchMode('Chat')
    openMap(false)
    setUndo(null)
    navigation.current++
    voice.cancel()
    history.close()
    warn('')
    follow.current=true
    select(key)
    search('')
    if(mobile) sidebar(false)
    requestAnimationFrame(()=>input.current?.focus())
  }
  function closePanel() {
    sidebar(false)
    requestAnimationFrame(()=>panelButton.current?.focus())
  }
  function send(retry?:string) {
    if(recording || pending || running || current?.archived) return
    const text = retry ? current?.messages.at(-2)?.text??'' : draft.trim()
    if(!text) {if(files.length) warn('Attachments are preview only. Please add a text question.'); return}
    follow.current=true
    const position = navigation.current
    setUndo(null)
    void history.send(text,retry?[]:files,key=>{
      if(!retry) {
        update(s=>accepted(s,id,text,files))
        if(!id && navigation.current===position) {
          if(area.confirmed) {
            localStorage.setItem('satquery.area.'+key,JSON.stringify(area))
            localStorage.removeItem('satquery.area.')
          }
          showArchived(false)
          select(key)
          search('')
          if(mobile) sidebar(false)
        }
      }
    },retry)
  }
  useEffect(()=>{
    if(thread.current && follow.current) thread.current.scrollTop = thread.current.scrollHeight
  }, [current,mode])
  useEffect(()=>{
    function resize() {
      setMobile(compact.matches)
      sidebar(!compact.matches)
    }
    function keys(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase()==='k') {
        e.preventDefault()
        sidebar(true)
        requestAnimationFrame(()=>searchBox.current?.focus())
      }
    }
    compact.addEventListener('change',resize)
    window.addEventListener('keydown',keys)
    return ()=>{
      compact.removeEventListener('change',resize)
      window.removeEventListener('keydown',keys)
    }
  },[])
  return <div className="workspace" data-theme={light?'light':'dark'} data-open={open}
    onKeyDown={e=>{if(e.key==='Escape' && !recording) {if(history.events) history.close(); else if(open) closePanel()}}}>
    {mobile && open && <button className="scrim" aria-label="Dismiss sidebar" onClick={closePanel}/>}
    <aside inert={!open} aria-label="Chat history">
      <div className="bar">
        <Brand/>
        <Button aria-label="Collapse sidebar" onClick={closePanel}><PanelLeft/></Button>
      </div>
      <button className="new" onClick={()=>navigate('')}><Plus/>New chat</button>
      <div className="search">
        <Search/>
        <input ref={searchBox} placeholder="Search chats" aria-label="Search chats" maxLength={200} value={query} onChange={e=>search(e.target.value)}/>
        {query ? <Button aria-label="Clear search" onClick={()=>{search(''); searchBox.current?.focus()}}><X/></Button> : <kbd>Ctrl K</kbd>}
      </div>
      <h2>{archived?'Archived':term?'Search results':'Recent chats'}
        <button onClick={()=>showArchived(!archived)}>{archived?'Recent':'Archived'}</button></h2>
      <nav aria-label="Conversations">
        {results.map(c=><button key={c.id} aria-current={id===c.id?'page':undefined} onClick={()=>navigate(c.id)}>
          <MessageSquare/><span className="truncate">{c.title}</span>
        </button>)}
        {history.more && <button onClick={history.more}>Load more</button>}
        {!results.length && <p>{term?'No matching chats. Try a different word.':'Your chats will appear here.'}</p>}
      </nav>
      <Services {...history}/>
    </aside>
    <main inert={mobile && open}>
      <header className="bar top">
        {!open && <Button ref={panelButton} aria-label="Open sidebar" onClick={()=>{
          sidebar(true)
          requestAnimationFrame(()=>searchBox.current?.focus())
        }}><PanelLeft/></Button>}
        {current ? <strong className="truncate">{current.title}</strong> : !open && <Brand/>}
        {current && <div className="tools">
          <Button aria-label="Rename chat" title="Rename" disabled={recording || !!pending} onClick={()=>{
            const title=prompt('Chat title',current.title)?.trim()
            if(title) void history.change(id,{title})
          }}><Pencil/></Button>
          <Button aria-label={current.archived?'Restore chat':'Archive chat'} disabled={recording || !!pending} onClick={()=>{
            showArchived(!current.archived)
            void history.change(id,{archived:!current.archived})
          }}>{current.archived?<ArchiveRestore/>:<Archive/>}</Button>
        </div>}
        <div className="modes" role="group" aria-label="Workspace view">
          {(['Chat','Split','Map'] as const).map(v=><button key={v} aria-pressed={mode===v}
            disabled={recording && v==='Map'} onClick={()=>switchMode(v)}>{v}</button>)}
        </div>
        <Button className="theme" aria-label={light?'Use dark theme':'Use light theme'} onClick={()=>theme(!light)}>
          {light?<Moon/>:<Sun/>}
        </Button>
      </header>
      <div className="panes" data-mode={mode} style={{gridTemplateColumns:mode==='Split'?`clamp(320px,${width}%,calc(100% - 370px)) 8px minmax(0,1fr)`:'1fr'}}>
      {mode!=='Map' && <section className={current?'active':'welcome'}>
        {current ? <div className="reading">
          <div className="thread" ref={thread} tabIndex={0} aria-label="Conversation" role="region"
            onScroll={e=>{const el=e.currentTarget;follow.current=el.scrollHeight-el.scrollTop-el.clientHeight<2}}>
          <ConversationNavigator key={id} thread={thread} messages={current.messages} compact={mode==='Split'} follow={follow}/>
          <div className="messages" role="log" aria-label="Messages">
          {current.messages.map((message,i)=>message.role==='user'?<p key={message.run+'user'}>
            {message.files?.map((file,j)=><Attachment key={j} file={file}/>)}
            {message.text}
          </p>:<article className="answer" key={message.run}>
            <div className="answer-name"><Satellite/> SatQuery AI</div>
            <Markdown skipHtml components={{img:()=>null,a:({children})=><span>{children}</span>}}>{message.text}</Markdown>
            {message.status!=='complete' && <div role="status">{message.status==='running'?
              history.progress||'Generating reply':message.status==='failed'?'Qwen unavailable. Check Ollama and retry.':
              message.status==='limited'?'Reply reached the length limit.':message.status}</div>}
            <div className="tools">
              {message.text && <Button aria-label="Copy reply" title="Copy" onClick={()=>navigator.clipboard.writeText(message.text).catch(()=>warn('Clipboard unavailable.'))}><Copy/></Button>}
              {i===current.messages.length-1 && !pending && !running && !current.archived &&
                <Button aria-label="Regenerate reply" title="Regenerate" onClick={()=>send(message.run)}><RotateCw/></Button>}
              <button onClick={()=>history.show(message.run)}>View details</button>
            </div>
          </article>)}
          </div>
          </div>
        </div> : <>
          {mode==='Chat' && <Globe light={light}/>}
          <h1>What would you like to <em>explore?</em></h1>
          <p className="subtitle">Plan a satellite comparison, choose imagery or define a study area.</p>
        </>}
        {area.confirmed && <button className="area-note" onClick={()=>switchMode('Split')}>
          <BoxSelect/>{area.source} area · {measure(area.points).km?.toFixed(3)} km² · Review
        </button>}
        <form onSubmit={e=>{e.preventDefault();send()}}>
          {files.length>0 && <div className="attachments">{files.map((file,i)=>
            <Attachment key={file.name+i} file={file} remove={()=>attach(files.filter((_,j)=>j!==i))}/>
          )}</div>}
          {warning && <div className="voice-hint" role="alert">{warning}<Button aria-label="Dismiss" onClick={()=>warn('')}><X/></Button></div>}
          {files.length>0 && <div className="voice-hint">Preview only. Qwen receives text only. Files are not saved.</div>}
          {!recording && undo?.alternative && <details className="voice-compare">
            <summary>Final text is shorter. Review the earlier preview</summary>
            <p>{undo.alternative}</p>
            <button type="button" onClick={()=>{
              edit([undo.draft.trimEnd(),undo.alternative].filter(Boolean).join(' '))
              setUndo({...undo,alternative:''})
              input.current?.focus()
            }}>Use preview instead</button>
          </details>}
          {!recording && undo!==null && <div className="voice-hint">
            <span role="status">Dictation added. Review before sending.</span>
            <button type="button" onClick={()=>{edit(undo.draft);input.current?.focus()}}>Undo dictation</button>
          </div>}
          {recording ? <VoiceComposer voice={voice}/> :<div className="composer">
          <input hidden type="file" multiple ref={picker} onChange={e=>{
            attach([...files,...Array.from(e.target.files ?? [])])
            e.target.value=''
          }}/>
          <Button aria-label="Attach files" title="Attach files" onClick={()=>picker.current?.click()}><Plus/></Button>
          <textarea ref={input} rows={1} disabled={!!current?.archived} aria-label="Message" placeholder={current?'Add a message…':'Ask SatQuery…'} value={draft}
            onChange={e=>edit(e.target.value)} onKeyDown={e=>{
              if(e.key==='Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {e.preventDefault();send()}
            }}/>
            <Button aria-label="Voice typing" title="Voice typing" disabled={!!current?.archived || !!pending} onClick={()=>voice.start(draft)}><Mic/></Button>
            {running?<Button aria-label="Stop generation" onClick={history.stop}><Square/></Button>:
            <Button type="submit" variant="action" aria-label="Send message"
              disabled={!history.available || !!pending || !!current?.archived || !draft.trim() || (!!id && !current)}><ArrowUp/></Button>}
          </div>}
          {current?.archived && <div className="voice-hint">Restore this conversation to continue.</div>}
          {!running && pending && <div role="status" className="voice-hint">{history.progress||'Another chat is generating'}</div>}
        </form>
        {!open && <small className="session-note">{history.label}</small>}
        {!current && !recording && <div className="prompts">
          {suggestions.map(({icon:Icon,title,prompt})=><button key={title} onClick={()=>{edit(prompt);input.current?.focus()}}>
            <Icon/>{title}
          </button>)}
        </div>}
      </section>}
      {mode==='Split' && <div className="splitter" role="separator" aria-label="Resize chat" tabIndex={0}
        aria-orientation="vertical" aria-valuenow={width} aria-valuemin={28} aria-valuemax={58}
        onPointerDown={e=>e.currentTarget.setPointerCapture(e.pointerId)}
        onPointerMove={e=>{
          if(!e.currentTarget.hasPointerCapture(e.pointerId)) return
          const box=e.currentTarget.parentElement!.getBoundingClientRect()
          resizeChat(Math.round(Math.max(28,Math.min(58,100*(e.clientX-box.left)/box.width))))
        }}
        onKeyDown={e=>{
          if(e.key==='ArrowLeft'||e.key==='ArrowRight') resizeChat(Math.min(58,Math.max(28,width+(e.key==='ArrowRight'?2:-2))))
        }}/>}
      {mapOpened && <Suspense key={id} fallback={<p>Opening map…</p>}>
        <StudyMap chatId={id} area={area} save={saveArea} insert={insert} hidden={mode==='Chat'} canInsert={!recording && !current?.archived}/>
      </Suspense>}
      </div>
    </main>
    {history.events && <div role="dialog" aria-label="Reply activity" className="activity">
      <div className="bar"><strong>Reply activity</strong><Button aria-label="Close activity" onClick={history.close}><X/></Button></div>
      {history.events.map((e,i)=><div key={i}><time>{new Date(e.created).toLocaleTimeString()}</time>
        <strong>{e.event.replaceAll('_',' ')}</strong>
        {Object.entries(e.details).filter(([,v])=>v!=null).map(([k,v])=><small key={k}>{k.replaceAll('_',' ')} · {String(v)}</small>)}
      </div>)}
    </div>}
  </div>
}
