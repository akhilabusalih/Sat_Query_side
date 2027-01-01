import {useEffect,useRef,useState} from 'react'
import {api,request} from '../chat/api'
import {readArea,valid,type Boundary} from './area'

export type Mode='Chat'|'Split'|'Map'
export type Camera=[number,number,number]
export type DisplayOptions={minimum:number;opacity:number;visible:number;palette:string;hotspots:boolean;selected?:number}
export type Viewer={display?:DisplayOptions;run:string; layer:'rgb'|'ndvi'|'presence'|'changes'; left:number; right:number; compare:boolean;
  split:number; chart:'ndvi'|'coverage'}
export type MapState={viewer?:Viewer|null; mode:Mode; view:Camera|null; width:number; dim:boolean; area:Boundary|null}
type Saved=MapState & {revision:number;version:number}
type State={chat:string; data:Saved; ready:boolean; saving:boolean; error:string; legacy?:Boundary}

function defaults():Saved {
  return {mode:'Chat',view:null,width:36,dim:localStorage.getItem('satquery.dim')!=='false',
    area:null,version:0,revision:0}
}

function localView(id:string):Camera|null {
  const v=localStorage.getItem('satquery.view.'+id)?.split(',').map(Number)
  return v?.length===3 && valid([v[0],v[1]]) && Number.isFinite(v[2]) && v[2]>=2 && v[2]<=19
    ? [v[0],v[1],v[2]] : null
}

export function payload({mode,view,width,dim,area,viewer}:MapState):MapState {
  return {mode,view,width,dim,area,viewer}
}

// Serialize writes per chat. Reopening a chat waits for its previous save,
// while a different conversation can load immediately.
const writes=new Map<string,Promise<void>>()

export function useGeography(id:string, archived:boolean) {
  const [reload,refresh]=useState(0)
  const [state,set]=useState<State|null>(null)
  const session=useRef<State|null>(null)
  useEffect(()=>{
    const s:State={chat:id,data:defaults(),ready:false,saving:false,error:''}
    session.current=s
    function publish(){if(session.current===s) set({...s})}
    publish()
    async function load(){
      if(!id){
        const draft=readArea('')
        s.data.area=draft.confirmed?draft:null
        s.data.view=localView('')
      } else {
        await writes.get(id)
        const saved=await api<Saved>('/chats/'+id+'/map')
        if(saved.revision) s.data=saved
        else s.data.view=localView(id)
        if(!saved.version){
          const old=readArea(id)
          if(old.confirmed) s.legacy={...old,confirmed:false}
        }
      }
      s.ready=true
      publish()
    }
    load().catch(()=>{s.error='Could not load the saved map.';publish()})
    return ()=>{session.current=null}
  },[id,reload])

  function change(patch:Partial<MapState>){
    const s=session.current
    if(!s?.ready || s.chat!==id) return
    if(Object.entries(patch).every(([k,v])=>JSON.stringify(s.data[k as keyof MapState])===JSON.stringify(v))) return
    s.data={...s.data,...patch}
    if(patch.area!==undefined){s.legacy=undefined;s.data.viewer=null}
    const snapshot=payload(s.data)
    if(!id){
      if(snapshot.view) localStorage.setItem('satquery.view.',snapshot.view.join(','))
      if(snapshot.area) localStorage.setItem('satquery.area.',JSON.stringify(snapshot.area))
      else localStorage.removeItem('satquery.area.')
    } else if(!archived && !s.error){
      s.saving=true
      const task=(writes.get(id)??Promise.resolve()).then(async()=>{
        if(s.error) return
        const result=await request('/chats/'+id+'/map',{
          method:'PATCH',headers:{'Content-Type':'application/json'},keepalive:true,
          body:JSON.stringify({...snapshot,revision:s.data.revision})
        })
        const {revision,version}=await result.json() as Saved
        s.data={...s.data,revision,version}
        if(snapshot.area) localStorage.removeItem('satquery.area.'+id)
      }).catch((err:Error)=>{
        s.error='Map changes unsaved. '+err.message
      }).finally(()=>{
        if(writes.get(id)===task){
          writes.delete(id)
          s.saving=false
          if(session.current===s) set({...s})
        }
      })
      writes.set(id,task)
    }
    set({...s})
  }
  const current=state?.chat===id?state:null
  return {data:current?.data??defaults(),legacy:current?.legacy,ready:!!current?.ready,
    saving:current?.saving,error:current?.error,change,reload:()=>refresh(i=>i+1)}
}
