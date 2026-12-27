import { openDB, type IDBPDatabase } from 'idb'
import type { AppData } from '../../types'
import { appDataSchema, migrateAppData, salvageAppData, SCHEMA_VERSION } from './schema'

// Everything is kept on the phone in IndexedDB. Nothing is sent anywhere.

const DB_NAME = 'fairway-caddie'
const DB_VERSION = 1
const STORE = 'kv'
const KEY = 'appData'

interface StoredRecord {
  schemaVersion: number
  savedAt: string
  data: AppData
}

let dbPromise: Promise<IDBPDatabase> | null = null

function db(): Promise<IDBPDatabase> {
  if (!dbPromise) {
    const opening = openDB(DB_NAME, DB_VERSION, {
      upgrade(database) {
        if (!database.objectStoreNames.contains(STORE)) database.createObjectStore(STORE)
      },
      // iPhones can drop the connection while the app is in the background.
      terminated() {
        if (dbPromise === opening) dbPromise = null
      },
    })
    dbPromise = opening
  }
  return dbPromise
}

/** Do something with storage; if the connection has gone, reconnect and try once more. */
async function withDb<T>(run: (d: IDBPDatabase) => Promise<T>): Promise<T> {
  try {
    return await run(await db())
  } catch {
    dbPromise = null
    return run(await db())
  }
}

export type LoadResult =
  | { status: 'empty' }
  | { status: 'ok'; data: AppData; savedAt: string }
  /** Some of it was damaged: the rest was kept. `lost` says what went. */
  | { status: 'repaired'; data: AppData; savedAt: string; lost: string[] }
  | { status: 'invalid'; reason: string }

export async function loadAppData(): Promise<LoadResult> {
  const record = (await withDb((d) => d.get(STORE, KEY))) as StoredRecord | undefined
  if (!record) return { status: 'empty' }
  const raw = migrateAppData(record.data, record.schemaVersion ?? 1)
  const parsed = appDataSchema.safeParse(raw)
  if (!parsed.success) {
    const saved = salvageAppData(raw)
    if (saved) return { status: 'repaired', data: saved.data, savedAt: record.savedAt, lost: saved.lost }
    return { status: 'invalid', reason: parsed.error.issues[0]?.message ?? 'Saved data is not valid.' }
  }
  return { status: 'ok', data: parsed.data as AppData, savedAt: record.savedAt }
}

export async function saveAppData(data: AppData): Promise<string> {
  const savedAt = new Date().toISOString()
  const record: StoredRecord = { schemaVersion: SCHEMA_VERSION, savedAt, data }
  await withDb((d) => d.put(STORE, record, KEY))
  return savedAt
}

/** Small device-only settings (like the map key). Not part of backups. */
export async function getDeviceSetting(name: string): Promise<string | null> {
  const v = await withDb((d) => d.get(STORE, `setting:${name}`))
  return typeof v === 'string' ? v : null
}

export async function setDeviceSetting(name: string, value: string | null): Promise<void> {
  await withDb<unknown>((d) => (value === null ? d.delete(STORE, `setting:${name}`) : d.put(STORE, value, `setting:${name}`)))
}

/** Keep a copy of unreadable data before anything overwrites it. */
export async function quarantineInvalid(): Promise<void> {
  const database = await db()
  const record = await database.get(STORE, KEY)
  if (record) await database.put(STORE, record, `${KEY}-unreadable-${Date.now()}`)
}

/** Ask the browser not to clear our storage under pressure. */
export async function requestPersistence(): Promise<boolean | null> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) return null
  try {
    if (await navigator.storage.persisted()) return true
    return await navigator.storage.persist()
  } catch {
    return null
  }
}

/** Close and forget the cached connection (used by tests and before deleting the database). */
export async function closeDb(): Promise<void> {
  if (dbPromise) (await dbPromise).close()
  dbPromise = null
}
