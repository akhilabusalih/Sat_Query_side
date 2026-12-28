import { useEffect, useRef, useState } from 'react'
import { ArrowUp, Image, Leaf, MessageSquare, Mic, Moon, PanelLeft, Plus, Satellite, Search, Sun, X } from 'lucide-react'
import { Globe } from '../features/chat/Globe'
import { empty, submit } from '../features/chat/session'
import { Button } from '../shared/Button'

const suggestions = [
  {icon: Leaf, title: 'Explain NDVI', prompt: 'What does NDVI measure?'},
  {icon: Image, title: 'Compare sensors', prompt: 'How do Sentinel-2 and Landsat differ?'},
  {icon: Satellite, title: 'Explore imagery', prompt: 'What imagery do I need to compare two dates?'},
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
  const [id, select] = useState('')
  const [light, theme] = useState(false)
  const [mobile, setMobile] = useState(compact.matches)
  const [open, sidebar] = useState(!mobile)
  const [query, search] = useState('')
  const input = useRef<HTMLTextAreaElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const [voiceHint, showVoiceHint] = useState(false)
  const thread = useRef<HTMLDivElement>(null)
  const panelButton = useRef<HTMLButtonElement>(null)
  const searchBox = useRef<HTMLInputElement>(null)
  const current = session.chats.find(c=>c.id===id)
  const draft = session.drafts[id] ?? ''
  const term = query.trim().toLowerCase()
  const files = session.files[id] ?? []
  const results = session.chats.filter(c=>c.messages.some(m=>m.text.toLowerCase().includes(term)
    || m.files.some(f=>f.name.toLowerCase().includes(term))))

  function attach(next:File[]) {
    update(s=>({...s, files:{...s.files,[id]:next}}))
  }

  function edit(value:string) {
    update(s=>({...s,drafts:{...s.drafts,[id]:value}}))
  }
  function navigate(key:string) {
    showVoiceHint(false)
    select(key)
    search('')
    if(mobile) sidebar(false)
    requestAnimationFrame(()=>input.current?.focus())
  }
  function closePanel() {
    sidebar(false)
    requestAnimationFrame(()=>panelButton.current?.focus())
  }
  function send() {
    if (!draft.trim() && !files.length) return
    const key = id || crypto.randomUUID()
    update(s=>submit(s,id,key))
    navigate(key)
  }
  useEffect(()=>{
    if(thread.current) thread.current.scrollTop = thread.current.scrollHeight
  }, [current])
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
    onKeyDown={e=>{if(e.key==='Escape' && open) closePanel()}}>
    {mobile && open && <button className="scrim" aria-label="Dismiss sidebar" onClick={closePanel}/>}
    <aside inert={!open} aria-label="Chat history">
      <div className="bar">
        <Brand/>
        <Button aria-label="Collapse sidebar" onClick={closePanel}><PanelLeft/></Button>
      </div>
      <button className="new" onClick={()=>navigate('')}><Plus/>New chat</button>
      <div className="search">
        <Search/>
        <input ref={searchBox} placeholder="Search chats" aria-label="Search chats" value={query} onChange={e=>search(e.target.value)}/>
        {query ? <Button aria-label="Clear search" onClick={()=>{search(''); searchBox.current?.focus()}}><X/></Button> : <kbd>Ctrl K</kbd>}
      </div>
      <h2>{term?'Search results':'Recent chats'}</h2>
      <nav aria-label="Conversations">
        {results.map(c=><button key={c.id} aria-current={id===c.id?'page':undefined} onClick={()=>navigate(c.id)}>
          <MessageSquare/><span className="truncate">{c.title}</span>
        </button>)}
        {!results.length && <p>{term?'No matching chats. Try a different word.':'Your chats will appear here.'}</p>}
      </nav>
      <footer><span>Local workspace</span><p>AI offline · Chats clear on refresh.</p></footer>
    </aside>
    <main inert={mobile && open}>
      <header className="bar">
        {!open && <Button ref={panelButton} aria-label="Open sidebar" onClick={()=>{
          sidebar(true)
          requestAnimationFrame(()=>searchBox.current?.focus())
        }}><PanelLeft/></Button>}
        {current ? <strong className="truncate">{current.title}</strong> : !open && <Brand/>}
        <Button className="theme" aria-label={light?'Use dark theme':'Use light theme'} onClick={()=>theme(!light)}>
          {light?<Moon/>:<Sun/>}
        </Button>
      </header>
      <section className={current?'active':'welcome'}>
        {current ? <div className="thread" ref={thread} role="log" aria-label="Messages">
          {current.messages.map((message,i)=><p key={id+i}>
            {message.files.map((file,j)=><Attachment key={j} file={file}/>)}
            {message.text}
          </p>)}
        </div> : <>
          <Globe light={light}/>
          <h1>What would you like to <em>explore?</em></h1>
        </>}
        <form onSubmit={e=>{e.preventDefault();send()}}>
          {files.length>0 && <div className="attachments">{files.map((file,i)=>
            <Attachment key={file.name+i} file={file} remove={()=>attach(files.filter((_,j)=>j!==i))}/>
          )}</div>}
          <div className="composer">
          <input hidden type="file" multiple ref={picker} onChange={e=>{
            attach([...files,...Array.from(e.target.files ?? [])])
            e.target.value=''
          }}/>
          <Button aria-label="Attach files" title="Attach files" onClick={()=>picker.current?.click()}><Plus/></Button>
          <textarea ref={input} rows={1} aria-label="Message" placeholder={current?'Add a message…':'Ask SatQuery…'} value={draft}
            onChange={e=>edit(e.target.value)} onKeyDown={e=>{
              if(e.key==='Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {e.preventDefault();send()}
            }}/>
            <Button aria-label="Voice typing" title="Voice typing" aria-expanded={voiceHint}
              onClick={()=>showVoiceHint(!voiceHint)}><Mic/></Button>
            <Button type="submit" variant="action" aria-label="Send message" disabled={!draft.trim() && !files.length}><ArrowUp/></Button>
          </div>
          {voiceHint && <div role="status" className="voice-hint">Local dictation isn’t connected yet.
            <Button aria-label="Dismiss voice notice" onClick={()=>showVoiceHint(false)}><X/></Button>
          </div>}
        </form>
        {!open && <small className="session-note">AI offline · Chats clear on refresh</small>}
        {!current && <div className="prompts">
          {suggestions.map(({icon:Icon,title,prompt})=><button key={title} onClick={()=>{edit(prompt);input.current?.focus()}}>
            <Icon/>{title}
          </button>)}
        </div>}
      </section>
    </main>
  </div>
}
