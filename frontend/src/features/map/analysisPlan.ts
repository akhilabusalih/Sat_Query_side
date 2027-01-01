import type {Viewer} from './useGeography'

export type Plan = {
  id:string; area_version:number; created:string; decided?:string|null; status:string; run_id:string|null
  progress?:{stage:string;completed:number;total:number;screened:number}
  snapshot:{
    capability:string; version:string; provider:string; collection:string; resolution_m:number
    request:{
      pair?:{date:string;bounds:number[]}[]
      start_year:number; end_year:number; aoi:{bounds_wgs84:number[]}
      seasonal_policy:{start_month_day:string; end_month_day:string}
      data_quality_requirements:{
        minimum_year_valid_coverage:number; minimum_common_valid_coverage:number; candidate_limit:number
      }
    }
  }
  details:null | {
    buildings?:{year:number;date:string|null;estimate:number|null;coverage:number|null}[]
    available_periods?:number[]
    error?:string; result?:string; record?:string
    observations?:{year:number;date:string|null}[]
    outcome?:{check?:{status:string;predicted_pixels?:number;valid:number;both:number;google_only:number;mci_only:number};screened?:number;usable?:number;failed?:number;means?:number;incomplete_searches?:number[];available_count:number; requested_count:number; trend_validity:string; limitations:string[]}
  }
}

export type Mode='quick'|'detailed'|'buildings'

export function modeOf(plan:Plan):Mode {
  if(plan.snapshot.capability==='building_history') return 'buildings'
  return plan.snapshot.capability==='monthly_vegetation'?'detailed':'quick'
}

export function selection(plan:Plan,layer:Viewer['layer']='ndvi'):Viewer|null {
  const periods=plan.details?.available_periods
  const buildings=plan.details?.buildings
  const years=periods??(buildings??plan.details?.observations)?.filter(o=>o.date).map(o=>o.year)
  if(!years?.length || !plan.run_id) return null
  const match=periods?.filter(p=>p%100===years[0]%100).at(-1)
  const changes=!!buildings && years.length>1 && years[0]===plan.snapshot.request?.start_year &&
    years.at(-1)===plan.snapshot.request?.end_year
  return {run:plan.run_id,left:years[0],right:match && match!==years[0]?match:years[years.length-1],
    compare:!changes && !periods && years.length>1,layer:changes?'changes':buildings?'presence':periods?'ndvi':layer,split:50,
    chart:buildings || periods || plan.details?.outcome?.trend_validity==='withheld'?'coverage':'ndvi'}
}
