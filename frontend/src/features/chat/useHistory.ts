import type {MapState} from '../map/useGeography'
import {useEffect,useRef,useState} from 'react'
import {api,stream,type Conversation,type Summary,type Activity} from './api'

export type Services = {database:string;ollama:string;model:string;whisper_package:boolean;turbo_file:boolean}
export function useHistory(id:string,query:string,select:(id:string)=>void,warn:(message:string)=>void) {
  const [chats,set] = useState<Record<string,Conversation>>({})
  const [list,rows] = useState<Summary[]>([])
  const [revision,reload] = useState(0)
  const [limit,more] = useState(50)
  const [available,ready] = useState(false)
  const [services,inspect]=useState<Services|null>()
  const [attempt,retry]=useState(0)
  const [label,status] = useState('Checking services…')
  const [pending,busy] = useState('')
  const [events,details] = useState<Activity[]|null>(null)
  const [progress,stage] = useState('')
  const lock = useRef(false)
  const current = chats[id]
  const last = current?.messages.at(-1)
  const running = last?.status==='running'
  const refresh = ()=>reload(i=>i+1)
  const report = (error:unknown)=>warn((error as Error).message)
  useEffect(()=>{
    let live=true
    async function check() {
      try {
        const r = await api<Services>('/status')
        if(live) {
          inspect(r)
          ready(r.database==='connected')
          status(r.database!=='connected'?'History unavailable':r.ollama==='listed'?'Chat available':'Model unavailable')
        }
      } catch {if(live){inspect(null);ready(false);status('Chat offline')}}
    }
    void check()
    const timer=setInterval(check,15000)
    return ()=>{live=false;clearInterval(timer)}
  },[attempt])
  useEffect(()=>{more(50)},[query])
  useEffect(()=>{
    if(!available) return
    let live=true
    const timer=setTimeout(async()=>{
      try {
        const result:Summary[]=[]
        do {
          const batch=await api<Summary[]>('/chats?q='+encodeURIComponent(query.trim())+'&offset='+result.length)
          result.push(...batch)
          if(batch.length<50) break
        } while(live && result.length<limit)
        if(live) rows(result)
      } catch(error){if(live) report(error)}
    },query?200:0)
    return ()=>{live=false;clearTimeout(timer)}
  },[available,query,revision,limit])
  useEffect(()=>{
    if(!id || !available || pending===id) return
    let live=true
    function load(){
      api<Conversation>('/chats/'+id).then(chat=>{
        if(live) set(prev=>{
          const local = new Map(prev[id]?.messages.filter(m=>m.files?.length).map(m=>[m.run,m.files]))
          return {...prev,[id]:{...chat,messages:chat.messages.map(m=>m.role==='user'?{...m,files:local.get(m.run)}:m)}}
        })
      }).catch(error=>{
        if(!live) return
        if((error as Error).message==='Chat unavailable') select('')
        report(error)
      })
    }
    load()
    const timer=running?setInterval(load,1500):undefined
    return ()=>{live=false;clearInterval(timer)}
  },[id,available,pending,running,revision])

  async function change(key:string,data:Partial<Summary>) {
    try {
      const chat=await api<Conversation>('/chats/'+key,'PATCH',data)
      set(prev=>({...prev,[key]:chat}))
      refresh()
    } catch(error){report(error)}
  }
  async function send(text:string, files:File[], commit:(key:string,ndvi:boolean)=>void, retry?:string, initial_map?:MapState) {
    if(lock.current || running || !available || (id && !current)) return
    if(!retry && !text) {warn('Enter a text question. Files are preview-only.');return}
    const key=id || crypto.randomUUID(), run=crypto.randomUUID()
    lock.current=true
    busy(key);stage('Saving message');warn('')
    let accepted=false
    try {
      await stream(key,{run,new:!id,initial_map,...(retry?{retry}:{text})},packet=>{
        if(!accepted){
          accepted=true
          const chat=current ?? {id:key,title:text.slice(0,60),archived:false,messages:[]}
          set(prev=>({...prev,[key]:{...chat,messages:[...chat.messages,
            {text,files,role:'user',run,status:'complete'},
            {text:'',role:'assistant',run,status:'running'}]}}))
          commit(key,!!packet.ndvi)
          refresh()
        }
        if(packet.status) stage(packet.status)
        if(packet.delta || packet.done) {
          if(packet.delta) stage('Generating reply')
          set(prev=>{
            const chat=prev[key]
            return {...prev,[key]:{...chat,messages:chat.messages.map(m=>m.run===run && m.role==='assistant'
              ? {...m,ndvi:packet.ndvi,text:m.text+(packet.delta??''),status:packet.done??m.status} : m)}}
          })
        }
      })
    } catch(error){report(error)}
    finally {lock.current=false; busy('');stage('');refresh()}
  }
  async function show(run:string) {
    try {details(await api<Activity[]>('/runs/'+run+'/events'))} catch(error){report(error)}
  }
  async function stop() {
    if(!last) return
    try {await api('/runs/'+last.run+'/cancel','POST')} catch(error){report(error)}
  }
  return {current,available,label,services,reconnect:()=>retry(n=>n+1),list,more: list.length===limit?()=>more(n=>n+50):undefined,
          running,pending,progress,change,send,stop,show,events,close:()=>details(null)}
}
