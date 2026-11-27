import { Injectable } from '@nestjs/common'
import { parse } from 'csv-parse/sync'
import { AuditService } from '../audit/audit.service'
import { Clock } from '../common/clock'
import { ApiError, invalid, notFound } from '../common/errors'
import { stableId } from '../common/hash'
import { describeError } from '../common/logger'
import { csvRow, normalizeEmail, normalizePhone } from '../common/normalize'
import { serialize, ts } from '../common/serialize'
import { Store } from '../data/store'
import { enqueueJob } from '../jobs/enqueue'
import { LeadsService } from '../leads/leads.service'
import { PRIORITIES } from '../leads/lead.types'
import type { Actor } from '../policy/actor'
import { SettingsService } from '../settings/settings.service'
import { MembershipService } from '../workspace/membership.service'
import type { ImportPreviewDto } from './imports.dto'

export const MAX_IMPORT_BYTES = 2_000_000
export const MAX_IMPORT_ROWS = 5000
const ROWS_PER_JOB = 100

export const IMPORT_FIELDS = [
  'name', 'company', 'email', 'phone', 'contactRole', 'website', 'industry', 'region', 'serviceInterest',
  'source', 'sourceDetail', 'campaignId', 'priority', 'estimatedValue', 'currency', 'notes',
] as const
type ImportField = (typeof IMPORT_FIELDS)[number]

const ALIASES: Record<string, ImportField> = {
  fullname: 'name', contact: 'name', contactname: 'name', organisation: 'company', organization: 'company', companyname: 'company',
  emailaddress: 'email', mobile: 'phone', phonenumber: 'phone', role: 'contactRole', title: 'contactRole', service: 'serviceInterest',
  campaign: 'campaignId', value: 'estimatedValue',
}

function suggestMapping(headers: string[]): Record<string, ImportField> {
  const out: Record<string, ImportField> = {}
  for (const header of headers) {
    const key = header.toLowerCase().replace(/[^a-z]/g, '')
    const field = IMPORT_FIELDS.find((f) => f.toLowerCase() === key) ?? ALIASES[key]
    if (field && !Object.values(out).includes(field)) out[header] = field
  }
  return out
}

interface ImportRow {
  rowNumber: number
  data: Record<string, string>
  check: 'valid' | 'rejected' | 'duplicate'
  reasons: string[]
  result: string | null
  leadId: string | null
}

@Injectable()
export class ImportsService {
  constructor(
    private readonly store: Store,
    private readonly settings: SettingsService,
    private readonly members: MembershipService,
    private readonly leads: LeadsService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
  ) {}

  private ref(workspaceId: string, id: string) {
    return this.store.doc(workspaceId, 'leadImports', id)
  }

  private parseCsv(content: string): { headers: string[]; records: string[][] } {
    if (Buffer.byteLength(content, 'utf8') > MAX_IMPORT_BYTES) {
      throw new ApiError('PAYLOAD_TOO_LARGE', `The file is larger than ${MAX_IMPORT_BYTES / 1_000_000} MB.`)
    }
    let rows: string[][]
    try {
      rows = parse(content, { bom: true, relax_column_count: true, skip_empty_lines: true, trim: true, max_record_size: 20_000 }) as string[][]
    } catch (error) {
      throw invalid(`The CSV could not be read: ${describeError(error)}`)
    }
    if (rows.length < 2) throw invalid('The file needs a header row and at least one data row.')
    if (rows.length - 1 > MAX_IMPORT_ROWS) throw invalid(`Import at most ${MAX_IMPORT_ROWS} rows at a time.`)
    const headers = rows[0]
    if (new Set(headers).size !== headers.length) throw invalid('Column headings must be unique.')
    return { headers, records: rows.slice(1) }
  }

  /** Upload, parse, map, validate and duplicate-scan. Writes no leads. */
  async preview(actor: Actor, dto: ImportPreviewDto) {
    actor.require('lead.import')
    const { headers, records } = this.parseCsv(dto.content)
    if (!dto.mapping) {
      return { stage: 'mapping' as const, headers, rowCount: records.length, suggestedMapping: suggestMapping(headers), fields: IMPORT_FIELDS }
    }
    const mapping = Object.entries(dto.mapping).filter(([, field]) => field)
    for (const [header, field] of mapping) {
      if (!headers.includes(header) || !IMPORT_FIELDS.includes(field as ImportField)) throw invalid(`Unknown column or field in mapping: ${header}.`)
    }
    const targets = mapping.map(([, f]) => f)
    if (new Set(targets).size !== targets.length) throw invalid('Each field can be mapped from only one column.')
    if (!targets.includes('name') || !targets.includes('company')) throw invalid('Map columns for both name and company.')

    const settings = await this.settings.get(actor.workspaceId)
    const sources = new Set((await this.settings.sources(actor.workspaceId)).filter((s) => s.active).map((s) => s.id))
    const defaultSource = dto.source ?? 'import'
    if (!sources.has(defaultSource)) throw invalid('Choose an active default source.')

    const seen = new Map<string, number>()
    const rows: ImportRow[] = []
    const keyRefs = new Map<string, FirebaseFirestore.DocumentReference>()
    const rowKeys: string[][] = []

    records.forEach((record, i) => {
      const rowNumber = i + 2 // 1-based, after the header
      const data: Record<string, string> = {}
      for (const [header, field] of mapping) {
        const value = record[headers.indexOf(header)]?.trim()
        if (value) data[field] = value
      }
      const reasons: string[] = []
      if (record.length !== headers.length) reasons.push(`Expected ${headers.length} columns, found ${record.length}`)
      if (!data.name) reasons.push('Name is missing')
      if (!data.company) reasons.push('Company is missing')
      for (const [field, value] of Object.entries(data)) {
        if (value.length > (field === 'notes' ? 5000 : 300)) reasons.push(`${field} is too long`)
      }
      if (data.email && !normalizeEmail(data.email)) reasons.push('Email is not valid')
      if (data.phone && !/^\+?[0-9()\s.-]{6,30}$/.test(data.phone)) reasons.push('Phone is not valid')
      if (data.priority) data.priority = data.priority.toLowerCase()
      if (data.priority && !PRIORITIES.includes(data.priority as never)) reasons.push('Priority must be low, medium or high')
      if (data.estimatedValue && !(Number(data.estimatedValue) >= 0 && Number(data.estimatedValue) <= 1e12)) reasons.push('Estimated value must be a non-negative number')
      if (data.currency && !/^[A-Z]{3}$/.test(data.currency)) reasons.push('Currency must be a 3-letter code')
      data.source ||= defaultSource
      if (!sources.has(data.source)) reasons.push(`Unknown source "${data.source}"`)
      if (dto.campaignId && !data.campaignId) data.campaignId = dto.campaignId

      let check: ImportRow['check'] = reasons.length ? 'rejected' : 'valid'
      const keys: string[] = []
      const email = normalizeEmail(data.email)
      const phone = normalizePhone(data.phone, settings.defaultCountryCode)
      for (const [type, value] of [['email', email], ['phone', phone]] as const) {
        if (!value) continue
        const id = stableId(type, value)
        keys.push(id)
        keyRefs.set(id, this.store.doc(actor.workspaceId, 'leadMatchKeys', id))
        if (check !== 'rejected' && seen.has(id)) {
          check = 'duplicate'
          reasons.push(`Same ${type} as row ${seen.get(id)}`)
        } else if (check !== 'rejected') seen.set(id, rowNumber)
      }
      rowKeys.push(keys)
      rows.push({ rowNumber, data, check, reasons, result: null, leadId: null })
    })

    const existing = new Set<string>()
    const refs = [...keyRefs.values()]
    for (let i = 0; i < refs.length; i += 300) {
      for (const snap of await this.store.db.getAll(...refs.slice(i, i + 300))) {
        if (((snap.get('leadIds') as string[] | undefined) ?? []).length) existing.add(snap.id)
      }
    }
    rows.forEach((row, i) => {
      if (row.check !== 'rejected' && rowKeys[i].some((k) => existing.has(k))) {
        row.check = 'duplicate'
        row.reasons.push('Matches an existing lead')
      }
    })

    const counts = {
      total: rows.length,
      valid: rows.filter((r) => r.check === 'valid').length,
      rejected: rows.filter((r) => r.check === 'rejected').length,
      duplicates: rows.filter((r) => r.check === 'duplicate').length,
    }
    const id = this.store.col(actor.workspaceId, 'leadImports').doc().id
    const now = this.clock.now()
    for (let i = 0; i < rows.length; i += 400) {
      const batch = this.store.db.batch()
      for (const row of rows.slice(i, i + 400)) {
        batch.set(this.ref(actor.workspaceId, id).collection('rows').doc(String(row.rowNumber)),
          row.check === 'rejected' ? { ...row, result: 'rejected' } : row)
      }
      await batch.commit()
    }
    await this.ref(actor.workspaceId, id).set({
      workspaceId: actor.workspaceId, createdBy: actor.uid, fileName: dto.fileName.slice(0, 200), state: 'previewed',
      counts, results: null, duplicateAction: null, error: null, createdAt: ts(now), updatedAt: ts(now),
    })
    return {
      stage: 'preview' as const, id, counts,
      rows: rows.slice(0, 50),
      problems: rows.filter((r) => r.check !== 'valid').slice(0, 200).map(({ rowNumber, check, reasons }) => ({ rowNumber, check, reasons })),
    }
  }

  private async owned(actor: Actor, id: string) {
    actor.require('lead.import')
    const snap = await this.ref(actor.workspaceId, id).get()
    if (!snap.exists) throw notFound('Import')
    return snap
  }

  async status(actor: Actor, id: string) {
    const snap = await this.owned(actor, id)
    return serialize({ id, ...snap.data() })
  }

  async list(actor: Actor) {
    actor.require('lead.import')
    const snap = await this.store.col(actor.workspaceId, 'leadImports').orderBy('createdAt', 'desc').limit(30).get()
    return { items: snap.docs.map((d) => serialize({ id: d.id, ...d.data() })) }
  }

  /** Also resumes a failed import: only unfinished rows are processed. */
  async confirm(actor: Actor, id: string, duplicateAction: 'skip' | 'create') {
    await this.owned(actor, id)
    await this.store.db.runTransaction(async (tx) => {
      const snap = await tx.get(this.ref(actor.workspaceId, id))
      const state = snap.get('state')
      if (state === 'committing' || state === 'completed') return
      if (state !== 'previewed' && state !== 'failed') throw new ApiError('CONFLICT', `This import is ${state}.`)
      const now = this.clock.now()
      tx.update(snap.ref, {
        state: 'committing', duplicateAction: snap.get('duplicateAction') ?? duplicateAction, confirmedBy: actor.uid, error: null, updatedAt: ts(now),
      })
      enqueueJob(tx, this.store, actor.workspaceId, 'import_commit', { importId: id }, { now, id: `import-${id}` })
      this.audit.record(tx, actor.workspaceId, actor.activityActor(), { action: 'lead.import_confirmed', details: { importId: id, duplicateAction } })
    })
    return this.status(actor, id)
  }

  /** Worker step: writes a bounded batch of unfinished rows, then reschedules itself. */
  async process(workspaceId: string, id: string): Promise<'done' | 'more'> {
    const ref = this.ref(workspaceId, id)
    const job = await ref.get()
    if (!job.exists || job.get('state') !== 'committing') return 'done'
    const uid = job.get('confirmedBy') as string
    const actor = await this.members.actorFor(workspaceId, { uid, email: '', name: 'Importer' })
    if (!actor || !actor.can('lead.import')) {
      await ref.update({ state: 'failed', error: 'The person who confirmed this import no longer has permission.', updatedAt: ts(this.clock.now()) })
      return 'done'
    }
    const duplicateAction = job.get('duplicateAction') as 'skip' | 'create'
    const pending = await ref.collection('rows').where('result', '==', null).orderBy('rowNumber', 'asc').limit(ROWS_PER_JOB).get()

    for (const doc of pending.docs) {
      const row = doc.data() as ImportRow
      if (row.check === 'duplicate' && duplicateAction === 'skip') {
        await doc.ref.update({ result: 'skipped_duplicate' })
        continue
      }
      const { estimatedValue, ...fields } = row.data
      try {
        // The ID derives from the row, so replaying a half-finished batch cannot duplicate a lead.
        const created = await this.leads.createRecord({
          workspaceId,
          leadId: stableId(workspaceId, 'import', id, row.rowNumber),
          data: { ...(fields as any), estimatedValue: estimatedValue ? Number(estimatedValue) : null },
          ownerId: null,
          createdBy: uid,
          activityActor: { type: 'user', id: uid, name: 'CSV import' },
          origin: { kind: 'user', actorId: uid, depth: 0, ruleChain: [] },
          // Duplicates are rechecked at commit time, not only at preview.
          duplicatePolicy: duplicateAction === 'skip' ? 'require' : 'flag',
          importId: id,
        })
        await doc.ref.update({ result: 'accepted', leadId: created.lead.id })
      } catch (error) {
        if (error instanceof ApiError && error.code === 'DUPLICATE_REVIEW_REQUIRED') {
          await doc.ref.update({ result: 'skipped_duplicate', reasons: [...row.reasons, 'Matching record found during commit'] })
        } else if (error instanceof ApiError) {
          await doc.ref.update({ result: 'rejected', reasons: [...row.reasons, error.message] })
        } else {
          throw error // transient: the job retries and resumes from the unfinished rows
        }
      }
    }
    if (pending.size === ROWS_PER_JOB) return 'more'

    const count = async (result: string) => (await ref.collection('rows').where('result', '==', result).count().get()).data().count
    const results = { accepted: await count('accepted'), rejected: await count('rejected'), skippedDuplicate: await count('skipped_duplicate') }
    await ref.update({ state: 'completed', results, updatedAt: ts(this.clock.now()) })
    return 'done'
  }

  async markFailed(workspaceId: string, id: string, reason: string) {
    await this.ref(workspaceId, id).update({ state: 'failed', error: reason, updatedAt: ts(this.clock.now()) })
  }

  async report(actor: Actor, id: string): Promise<string> {
    await this.owned(actor, id)
    const snap = await this.ref(actor.workspaceId, id).collection('rows').orderBy('rowNumber', 'asc').limit(MAX_IMPORT_ROWS).get()
    const lines = snap.docs.map((d) => csvRow([d.get('rowNumber'), d.get('result') ?? 'pending', d.get('check'), (d.get('reasons') as string[]).join('; '), d.get('leadId') ?? '']))
    return [csvRow(['row', 'result', 'check', 'reasons', 'leadId']), ...lines].join('\r\n') + '\r\n'
  }
}
