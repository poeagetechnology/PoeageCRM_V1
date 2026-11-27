import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui'
import { api } from '@/lib/api'
import { dateTime, Empty, Header, QueryState, useAction, useApi } from './shared'

export function NotificationsPage() {
  const [cursors, setCursors] = useState<string[]>([])
  const cursor = cursors[cursors.length - 1]
  const list = useApi<any>(['notifications', cursor ?? ''], '/notifications', { cursor })
  const prefs = useApi<any>(['notification-prefs'], '/notification-preferences')
  const read = useAction((id: string) => api.post(`/notifications/${id}/read`))
  const readAll = useAction(() => api.post('/notifications/read-all'), 'All marked read')
  const savePref = useAction((change: any) => api.patch('/notification-preferences', change), 'Preference saved')

  return (
    <div className="flex flex-col gap-4 animate-in max-w-3xl">
      <Header title="Notifications"><Button variant="secondary" onClick={() => readAll.mutate()}>Mark all read</Button></Header>
      {prefs.data && (
        <fieldset className="card p-3 flex flex-wrap gap-4 text-sm text-theme">
          <legend className="sr-only">Email preferences</legend>
          <label className="flex gap-2 items-center"><input type="checkbox" checked={prefs.data.assignmentEmail} onChange={(e) => savePref.mutate({ assignmentEmail: e.target.checked })} /> Email me about assignments</label>
          <label className="flex gap-2 items-center"><input type="checkbox" checked={prefs.data.emailDigest} onChange={(e) => savePref.mutate({ emailDigest: e.target.checked })} /> Daily digest email</label>
          <span className="text-xs text-theme-faint">Email also needs an admin to enable it and a configured provider.</span>
        </fieldset>
      )}
      <QueryState query={list}>
        {(page) => !page.items.length ? <Empty title="No notifications" message="Assignments, due follow-ups and automation alerts appear here." /> : (
          <>
            <p className="text-sm text-theme-soft">{page.unread} unread</p>
            <ul className="flex flex-col gap-2">
              {page.items.map((n: any) => (
                <li key={n.id} className={`card p-3 flex flex-wrap gap-2 items-center text-sm ${n.isRead ? 'opacity-60' : ''}`}>
                  <div className="flex-1">
                    <div className="font-medium text-theme">{n.title}</div>
                    <div className="text-theme-soft">{n.body} · {dateTime(n.createdAt)}</div>
                  </div>
                  {n.leadId && <Link className="text-brand-400 underline" to={`/leads/${n.leadId}`} onClick={() => !n.isRead && read.mutate(n.id)}>Open</Link>}
                  {!n.isRead && <Button size="sm" variant="ghost" onClick={() => read.mutate(n.id)}>Mark read</Button>}
                </li>
              ))}
            </ul>
            <div className="flex gap-2 justify-end">
              <Button size="sm" variant="secondary" disabled={!cursors.length} onClick={() => setCursors(cursors.slice(0, -1))}>Newer</Button>
              <Button size="sm" variant="secondary" disabled={!page.nextCursor} onClick={() => setCursors([...cursors, page.nextCursor])}>Older</Button>
            </div>
          </>
        )}
      </QueryState>
    </div>
  )
}
