import {ChevronUp,RefreshCw} from 'lucide-react'
import type {Services as Snapshot} from './useHistory'

export function Services({services,label,reconnect}:{
  services?:Snapshot|null; label:string; reconnect:()=>void
}) {
  const ok=services?.database==='connected' && services.ollama==='listed'
  const rows=[
    ['Core services',services?'Online':'Unavailable'],
    ['History storage',services?.database==='connected'?'Connected':'Unavailable'],
    ['Conversation engine',services?.ollama==='listed'?'Listed':'Unavailable'],
    ['Voice input',services?.whisper_package && services.turbo_file?'Files present':'Unavailable'],
    ['Map','Selection only'],
    ['Satellite analysis','Not connected']
  ]
  return <footer>
    <details className="services">
      <summary><i data-ready={ok}/><div>{label}<small>Local processing</small></div><ChevronUp size={16}/></summary>
      <div className="service-list">
        <strong>Workspace status</strong>
        {rows.map(([name,value])=><div key={name}>{name}<span>{value}</span></div>)}
        <details><summary>Diagnostics</summary>
          <p>{services?`PostgreSQL · ${services.database} · ${services.model} · ${services.ollama}`:'Check the FastAPI server on port 8000.'}</p>
          <p>Model inventory only. Inference starts on demand.</p>
        </details>
        <button onClick={reconnect}><RefreshCw/> Check again</button>
      </div>
    </details>
  </footer>
}
