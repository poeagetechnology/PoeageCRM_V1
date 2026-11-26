import { FieldPath, Query, QueryDocumentSnapshot, Timestamp } from 'firebase-admin/firestore'
import { invalid } from './errors'

export const DEFAULT_PAGE_SIZE = 25
export const MAX_PAGE_SIZE = 100

export interface SortSpec {
  field: string
  direction: 'asc' | 'desc'
}

interface Cursor {
  f: string
  d: 'asc' | 'desc'
  t: 'ts' | 'num' | 'str' | 'null'
  v: string | number | null
  id: string
}

export function encodeCursor(sort: SortSpec, doc: QueryDocumentSnapshot): string {
  const raw = doc.get(sort.field)
  const cursor: Cursor = {
    f: sort.field,
    d: sort.direction,
    id: doc.id,
    ...(raw instanceof Timestamp
      ? { t: 'ts' as const, v: `${raw.seconds}.${raw.nanoseconds}` }
      : raw === null
        ? { t: 'null' as const, v: null }
        : typeof raw === 'number'
          ? { t: 'num' as const, v: raw }
          : { t: 'str' as const, v: String(raw) }),
  }
  return Buffer.from(JSON.stringify(cursor)).toString('base64url')
}

export function decodeCursor(sort: SortSpec, encoded: string): [unknown, string] {
  let cursor: Cursor
  try {
    cursor = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'))
  } catch {
    throw invalid('The cursor is not valid.')
  }
  if (cursor?.f !== sort.field || cursor.d !== sort.direction || typeof cursor.id !== 'string' || !cursor.id || cursor.id.includes('/')) {
    throw invalid('The cursor does not belong to this sort order.')
  }
  if (cursor.t === 'ts') {
    const [seconds, nanos] = String(cursor.v).split('.').map(Number)
    if (!Number.isFinite(seconds) || !Number.isFinite(nanos)) throw invalid('The cursor is not valid.')
    return [new Timestamp(seconds, nanos), cursor.id]
  }
  return [cursor.v, cursor.id]
}

/** Stable order: sort field, then document ID as a tie-breaker. */
export function applyCursor(query: Query, sort: SortSpec, cursor?: string): Query {
  let q = query.orderBy(sort.field, sort.direction).orderBy(FieldPath.documentId(), sort.direction)
  if (cursor) q = q.startAfter(...decodeCursor(sort, cursor))
  return q
}

function rank(value: unknown): number {
  // Mirrors Firestore's cross-type ordering for the types we sort on.
  if (value === null || value === undefined) return 0
  if (typeof value === 'number') return 1
  if (value instanceof Timestamp) return 2
  return 3
}

export function compareDocs(sort: SortSpec, a: QueryDocumentSnapshot, b: QueryDocumentSnapshot): number {
  const x = a.get(sort.field)
  const y = b.get(sort.field)
  let result = rank(x) - rank(y)
  if (!result) {
    if (x instanceof Timestamp) result = x.seconds - (y as Timestamp).seconds || x.nanoseconds - (y as Timestamp).nanoseconds
    else if (typeof x === 'number') result = x - (y as number)
    else if (typeof x === 'string') result = x < (y as string) ? -1 : x > (y as string) ? 1 : 0
  }
  if (!result) result = a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  return sort.direction === 'asc' ? result : -result
}

export interface Page<T> {
  items: T[]
  nextCursor: string | null
  pageSize: number
}

/** Runs one or more scoped queries and merges them into a single stable page. */
export async function pageQueries(
  queries: Query[],
  sort: SortSpec,
  cursor: string | undefined,
  pageSize: number,
): Promise<Page<QueryDocumentSnapshot>> {
  const snapshots = await Promise.all(queries.map((q) => applyCursor(q, sort, cursor).limit(pageSize + 1).get()))
  const seen = new Map<string, QueryDocumentSnapshot>()
  for (const snap of snapshots) for (const doc of snap.docs) seen.set(doc.ref.path, doc)
  const docs = [...seen.values()].sort((a, b) => compareDocs(sort, a, b))
  const items = docs.slice(0, pageSize)
  return {
    items,
    nextCursor: docs.length > pageSize ? encodeCursor(sort, items[items.length - 1]) : null,
    pageSize,
  }
}
