import type {Plan} from './analysisPlan'

export function Credit(){
  return <small><a href="https://sites.research.google/gr/open-buildings/temporal/" target="_blank" rel="noreferrer">Google Research · Open Buildings Temporal v1</a> · <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a> · Modified Sentinel-2 data, clipped and aggregated</small>
}

export function BuildingReport({plan}:{plan:Plan}){
  const {snapshot,details}=plan
  const {pair,start_year,end_year,aoi}=snapshot.request
  const rows=details?.buildings
  const check=details?.outcome?.check
  const a=rows?.[0]?.estimate,b=rows?.at(-1)?.estimate
  return <>
    <strong>Building history · {start_year}–{end_year} · Area v{plan.area_version}</strong>
    {pair?.length?<p>Local Change-Agent pair · {pair[0].date} and {pair[1].date}. Cross-check limited to the 128 m square at {pair[0].bounds.join(', ')} (west, south, east, north).</p>:
      <p>No eligible local RGB pair. Google’s annual estimates are the fallback for this rectangle.</p>}
    {plan.status==='pending' && <p>Approval uses local files or requests public Google tiles for this region and years. Check presence and estimated building totals. Roads and confirmed construction are unavailable.</p>}
    {rows && <>
      {a!=null && b!=null?<p>Google’s estimate {Math.round(b)===Math.round(a)?'stayed about the same':b>a?'rose':'fell'} from {Math.round(a).toLocaleString()} in {start_year} to {Math.round(b).toLocaleString()} in {end_year}. Model variation can affect this difference. It cannot tell us how many buildings were built or removed.</p>:
      <p>Missing or incomplete endpoint data prevents a count comparison.</p>}
      <table><thead><tr><th>Year</th><th>Valid area</th><th>Estimate</th></tr></thead>
        <tbody>{rows.map(r=><tr key={r.year}><td>{r.year}</td>
          <td>{r.coverage==null?'Unavailable':(100*r.coverage).toFixed(1)+'%'}</td>
          <td>{r.estimate==null?'—':Math.round(r.estimate).toLocaleString()}</td></tr>)}</tbody>
      </table>
    </>}
    {check && check.status!=='no_pair' && <>
      <strong>Source cross-check</strong>
      {check.predicted_pixels!=null && <p>Change-Agent flagged {check.predicted_pixels.toLocaleString()} building-change pixels on the local chip.</p>}
      {check.status==='compared'?<p>Of {check.valid} comparable 4 m cells, both flagged {check.both}, Change-Agent alone {check.mci_only}, and Google alone {check.google_only}. Google flags a presence score shift between ≤0.3 and ≥0.7. Change-Agent flags any building-change pixel. Alignment and observation dates may differ. Agreement does not establish accuracy.</p>:
        <p>{check.status==='primary_failed'?'Local inference failed. Google estimates are shown where available.':'Insufficient common endpoint data for a cross-check.'}</p>}
    </>}
    {details?.error && <p>Run failed · {details.error}</p>}
    {['stale','interrupted'].includes(plan.status) && <p>Review a new plan before retrying.</p>}
    <details><summary>Study bounds and source files</summary>
    <small>Study bounds · {aoi.bounds_wgs84.join(', ')}</small>
    {details?.record && <small>outputs/geolens/analyses/{plan.run_id}/{details.record}</small>}
    </details>
    <Credit/>
  </>
}
