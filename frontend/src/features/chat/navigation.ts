import type {Message} from './api'

export function questions(messages:Message[]){
  return messages.flatMap((m,i)=>{
    if(m.role!=='user') return []
    const reply=messages[i+1]
    const answer=reply?.role==='assistant' && reply.run===m.run ? reply.text : ''
    return [{run:m.run,question:m.text.trim(),answer:answer.slice(0,320)
      .replace(/\[([^\]]+)\]\([^)]+\)/g,'$1').replace(/[*#`]+/g,'').replace(/\s+/g,' ').trim()}]
  })
}

export function readingIndex(offsets:number[],top:number,max:number){
  if(!offsets.length) return -1
  if(top>=max-1) return offsets.length-1
  let index=0
  while(index+1<offsets.length && offsets[index+1]<=top+24) index++
  return index
}
