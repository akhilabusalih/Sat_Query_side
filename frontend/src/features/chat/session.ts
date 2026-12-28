type Message = {text:string; files:File[]}
export type Chat = {id: string; title: string; messages: Message[]}
export type Session = { chats: Chat[]; drafts: Record<string,string>; files: Record<string,File[]> }
export const empty: Session = {chats: [], drafts: {}, files:{}}

export function submit(session: Session, id: string, nextId: string) {
  const text = session.drafts[id]?.trim() ?? ''
  const files = session.files[id] ?? []
  if (!text && !files.length) return session
  const message = {text, files}
  const chats = id
    ? session.chats.map(chat => chat.id === id
      ? {...chat, messages: [...chat.messages, message]} : chat)
    : [{id: nextId, title: (text || files[0].name).slice(0,60), messages: [message]}, ...session.chats]
  return { chats, drafts: {...session.drafts, [id]: ''}, files: {...session.files,[id]:[]}}
}
