export function choosePeriod(left:number,right:number,compare:boolean,side:'left'|'right',period:number){
  if(!compare || side==='left') return {left:period,right:period===right?left:right}
  return {left:period===left?right:left,right:period}
}
