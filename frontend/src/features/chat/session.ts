export type Session = { drafts: Record<string,string>; files: Record<string,File[]> }
export const empty: Session = { drafts: {}, files:{} }

// Clear only the draft accepted by the server. A newer edit belongs to the next turn.
export function accepted(session: Session, id: string, sent: string, files: File[]) {
  const unchanged = session.drafts[id]?.trim() === sent
  const remaining = (session.files[id]??[]).filter(file=>!files.includes(file))
  return {
    drafts: unchanged ? {...session.drafts,[id]:''} : session.drafts,
    files: {...session.files,[id]:remaining}
  }
}
