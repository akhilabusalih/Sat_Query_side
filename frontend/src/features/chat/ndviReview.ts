export function elapsedTime(since:number,now:number){
  const seconds=Math.max(0,Math.floor((now-since)/1000))
  return Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0')
}

export function activeRequest(status?:string){
  return !status || status==='pending' || status==='stale' || status==='running'
}

export function reviewAfterSave(status:string|undefined, rectangle:boolean, validYears:boolean){
  return rectangle && validYears && (!status || status==='stale')
}

export function suggestYears(start:string,end:string,building:boolean,current:number){
  if(!/^\d{4}$/.test(start)||!/^\d{4}$/.test(end)) return null
  const first=Math.max(Number(start),building?2016:2017)
  const last=Math.min(Number(end),building?2023:current)
  if(first>=last) return null
  return [building?first:Math.max(first,last-4),last] as const
}
