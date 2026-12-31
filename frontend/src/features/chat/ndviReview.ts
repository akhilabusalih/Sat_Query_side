export function activeRequest(status?:string){
  return !status || status==='pending' || status==='stale' || status==='running'
}

export function reviewAfterSave(status:string|undefined, rectangle:boolean, validYears:boolean){
  return rectangle && validYears && (!status || status==='stale')
}
