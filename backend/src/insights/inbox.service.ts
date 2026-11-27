import { Injectable } from '@nestjs/common'
import { Clock } from '../common/clock'
import { forbidden, invalid, notFound } from '../common/errors'
import { DEFAULT_PAGE_SIZE, pageQueries } from '../common/pagination'
import { serialize, ts } from '../common/serialize'
import { Store } from '../data/store'
import type { Actor } from '../policy/actor'
import type { PreferencesDto, SavedViewDto } from './insights.dto'

const VIEW_FILTER_KEYS = ['search', 'status', 'owner', 'source', 'priority', 'due', 'archived', 'sort', 'order']

/** Saved views, in-app notifications and personal notification preferences. */
@Injectable()
export class InboxService {
  constructor(private readonly store: Store, private readonly clock: Clock) {}

  async savedViews(actor: Actor) {
    actor.require('lead.read')
    const col = this.store.col(actor.workspaceId, 'leadSavedViews')
    const [mine, shared] = await Promise.all([
      col.where('userId', '==', actor.uid).limit(50).get(),
      col.where('shared', '==', true).limit(50).get(),
    ])
    const all = new Map([...mine.docs, ...shared.docs].map((d) => [d.id, serialize<any>({ id: d.id, ...d.data() })]))
    return { items: [...all.values()].sort((a, b) => a.name.localeCompare(b.name)) }
  }

  async saveView(actor: Actor, dto: SavedViewDto) {
    actor.require('lead.read')
    if (dto.shared && actor.role !== 'admin') throw forbidden('Only admins can share a view with the workspace.')
    const filters: Record<string, string> = {}
    for (const [key, value] of Object.entries(dto.filters)) {
      if (!VIEW_FILTER_KEYS.includes(key) || typeof value !== 'string' || value.length > 128) throw invalid(`Unsupported filter: ${key}.`)
      if (value) filters[key] = value
    }
    const ref = this.store.col(actor.workspaceId, 'leadSavedViews').doc()
    const view = { workspaceId: actor.workspaceId, userId: actor.uid, name: dto.name, filters, shared: dto.shared ?? false, createdAt: ts(this.clock.now()) }
    await ref.set(view)
    return serialize({ id: ref.id, ...view })
  }

  async deleteView(actor: Actor, id: string) {
    actor.require('lead.read')
    const ref = this.store.doc(actor.workspaceId, 'leadSavedViews', id)
    const snap = await ref.get()
    if (!snap.exists || (snap.get('userId') !== actor.uid && !snap.get('shared'))) throw notFound('Saved view')
    if (snap.get('userId') !== actor.uid && actor.role !== 'admin') throw forbidden()
    await ref.delete()
    return { id, deleted: true }
  }

  /** Notifications are always limited to the signed-in recipient. */
  async notifications(actor: Actor, cursor?: string, pageSize = DEFAULT_PAGE_SIZE) {
    const mine = this.store.col(actor.workspaceId, 'leadNotifications').where('userId', '==', actor.uid)
    const [page, total, read] = await Promise.all([
      pageQueries([mine], { field: 'createdAt', direction: 'desc' }, cursor, pageSize),
      mine.count().get(),
      mine.where('isRead', '==', true).count().get(),
    ])
    return {
      ...page,
      items: page.items.map((d) => serialize({ id: d.id, ...d.data() })),
      unread: total.data().count - read.data().count,
    }
  }

  async markRead(actor: Actor, id: string) {
    const ref = this.store.doc(actor.workspaceId, 'leadNotifications', id)
    const snap = await ref.get()
    if (!snap.exists || snap.get('userId') !== actor.uid) throw notFound('Notification')
    await ref.update({ isRead: true, readAt: ts(this.clock.now()) })
    return { id, isRead: true }
  }

  async markAllRead(actor: Actor) {
    const snap = await this.store.col(actor.workspaceId, 'leadNotifications').where('userId', '==', actor.uid).limit(500).get()
    const unread = snap.docs.filter((d) => !d.get('isRead'))
    if (unread.length) {
      const batch = this.store.db.batch()
      for (const doc of unread) batch.update(doc.ref, { isRead: true, readAt: ts(this.clock.now()) })
      await batch.commit()
    }
    return { updated: unread.length }
  }

  async preferences(actor: Actor) {
    const snap = await this.store.doc(actor.workspaceId, 'leadUserPrefs', actor.uid).get()
    return { emailDigest: snap.get('emailDigest') === true, assignmentEmail: snap.get('assignmentEmail') === true }
  }

  async savePreferences(actor: Actor, dto: PreferencesDto) {
    await this.store.doc(actor.workspaceId, 'leadUserPrefs', actor.uid).set(
      { workspaceId: actor.workspaceId, userId: actor.uid, ...dto, updatedAt: ts(this.clock.now()) }, { merge: true })
    return this.preferences(actor)
  }
}
