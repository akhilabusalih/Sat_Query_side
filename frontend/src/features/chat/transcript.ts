export type Preview = {stable:string; pending:string}
export const blank:Preview = {stable:'',pending:''}

export const windowMs=6000
const key = (word:string)=>word.toLowerCase().replace(/[.,!?]+$/u,'')

// Reconstruct a candidate full preview by matching the longest shared phrase
// in the overlapping audio. Ignore a clipped first word in the new window.
export function stitch(previous:Preview, text:string, start:number, previousEnd:number):Preview {
  if(!text.trim()) return previous
  if(!start || !previousEnd) return reconcile(previous,text)
  const old=[previous.stable,previous.pending].filter(Boolean).join(' ').split(/\s+/)
  const incoming=text.trim().split(/\s+/)
  if(start>=previousEnd) {
    // After a long silence the two windows share no audio.
    return {...previous,pending:[previous.pending,text.trim()].filter(Boolean).join(' ')}
  }
  let best=0, keep=0, skip=0
  const overlap=Math.ceil(incoming.length*(previousEnd-start)/windowMs)
  for(let i=Math.max(0,old.length-overlap-5);i<old.length;i++) {
    for(let j=0;j<Math.min(incoming.length,overlap+2);j++) {
      let size=0
      while(i+size<old.length && j+size<incoming.length &&
            key(old[i+size])===key(incoming[j+size])) size++
      if(size===1 && (i!==old.length-1 || j!==0)) continue
      if(size>best || (size===best && i+size===old.length)) {
        best=size
        keep=i
        skip=j
      }
    }
  }
  // Without a reliable join, wait for another preview or the full final pass.
  if(!best) return previous
  const candidate=[...old.slice(0,keep),...incoming.slice(skip)]
  return reconcile(previous,candidate.join(' '))
}

// Compare consecutive versions, keeping the changing tail provisional.
export function reconcile(previous:Preview, text:string):Preview {
  if(!text.trim()) return previous
  const old = [previous.stable,previous.pending].filter(Boolean).join(' ').split(/\s+/)
  const words = text.trim().split(/\s+/)
  let i=0
  while(i<words.length && i<old.length && key(words[i])===key(old[i])) i++
  // A clipped partial result shouldn't erase already displayed words.
  if(i===words.length && i<old.length) return previous
  return {stable:words.slice(0,i).join(' '),pending:words.slice(i).join(' ')}
}

// Cheap scheduling hint from 100 ms blocks. The server still checks WebRTC
// speech activity, modulation and Whisper confidence on every request.
export class PreviewGate {
  private levels:number[]=[]
  private next=800
  private slow=0
  disabled=false
  observe(rms:number, ms:number, busy:boolean) {
    this.levels.push(rms)
    if(this.levels.length>16) this.levels.shift()
    if(this.disabled || busy || ms<this.next) return false
    const active=this.levels.filter(x=>x>=98).sort((a,b)=>b-a)
    if(active.length<3 || active[1]<1.25*active[active.length-1]) return false
    this.levels=[]
    this.next=ms+1800
    return true
  }
  completed(elapsed:number, ms:number) {
    if(elapsed>2000) {
      this.next=ms+1200
      if(++this.slow>=2) this.disabled=true
    } else this.slow=0
  }
}

// Offer a comparison only when a substantial agreed section may have been lost.
export function recoveryText(preview:Preview, final:string) {
  return final.trim() && preview.stable.length>=40 && final.trim().length<preview.stable.length*.7
    ? preview.stable : ''
}
