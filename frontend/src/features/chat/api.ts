export type Summary = {id:string; title:string; archived:boolean}
export type Intent={mode?:'quick'|'detailed'|'buildings';start:number|null;end:number|null}
export type Message = {ndvi?:Intent; role:'user'|'assistant'; text:string; run:string; status:string; files?:File[]}
export type Conversation = Summary & {messages:Message[]}
export type Activity = {event:string; created:string; details:Record<string,string|number>}
export type Packet = {ndvi?:Intent; delta?:string; status?:string; done?:string}

export async function request(path:string, options:RequestInit={}) {
  const response = await fetch('/api'+path, {...options, headers:{'X-SatQuery':'local',...options.headers}})
  if(!response.ok) {
    const detail = await response.json().then(r=>r.detail).catch(()=>null)
    throw Error(typeof detail==='string'?detail:'Local service unavailable. Check the API and PostgreSQL.')
  }
  return response
}

export async function api<T>(path:string, method='GET', data?:unknown):Promise<T> {
  const response = await request(path,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
  return response.json()
}

export async function stream(chat:string, data:unknown, receive:(p:Packet)=>void) {
  const response = await request('/chats/'+chat+'/messages',{
    method:'POST', headers:{'Content-Type':'application/json'},body:JSON.stringify(data)
  })
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = '', finished = false
  while(true) {
    const {done,value} = await reader.read()
    if(done) break
    const lines = (buffer+value).split('\n')
    buffer = lines.pop()!
    for(const line of lines) {
      const packet:Packet = JSON.parse(line)
      if(packet.done) finished = true
      receive(packet)
    }
  }
  if(!finished) throw Error('Reply interrupted. Reopen this chat to check saved text.')
}
