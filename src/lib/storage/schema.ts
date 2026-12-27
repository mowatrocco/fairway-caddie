import { z } from 'zod'
import { MAX_DISTANCE_M, MAX_SPREAD_M } from '../calculations/clubs'
import { KINDS } from '../course/features'
import { SCHEMA_VERSION, type AppData } from '../../types'
import type { FeatureKind } from '../../types/courseMap'

const distance = z.number().positive().max(MAX_DISTANCE_M).nullable()
const spread = z.number().min(0).max(MAX_SPREAD_M).nullable()

export const clubSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1).max(60),
  category: z.enum(['driver', 'wood', 'hybrid', 'iron', 'wedge', 'putter']),
  carryM: distance,
  totalM: distance,
  roughM: distance,
  shape: z.enum(['unknown', 'straight', 'draw', 'fade', 'hook', 'slice', 'varies']),
  missDirection: z.enum(['unknown', 'left', 'right', 'either']),
  missDepth: z.enum(['unknown', 'short', 'long', 'either']),
  spreadLeftM: spread,
  spreadRightM: spread,
  confidence: z.enum(['unknown', 'guess', 'rough', 'measured']),
  source: z.enum(['estimate', 'rangefinder', 'launch-monitor', 'logged-shots']),
  notes: z.string().max(1000),
  partials: z.object({ hip: distance, nine: distance, tenThirty: distance }).optional(),
})

export const MIN_HANDICAP = -10
export const MAX_HANDICAP = 54

export const profileSchema = z.object({
  name: z.string().max(60),
  handicap: z.number().min(MIN_HANDICAP).max(MAX_HANDICAP).nullable(),
  homeCourse: z.string().max(100),
  usualTees: z.string().max(40),
  units: z.enum(['metres', 'yards']),
})

// ---------- Course geometry ----------

const lngLat = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)])

const geometrySchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('Point'), coordinates: lngLat }),
  z.object({ type: z.literal('LineString'), coordinates: z.array(lngLat).min(2).max(500) }),
  z.object({
    type: z.literal('Polygon'),
    coordinates: z
      .array(z.array(lngLat).min(4).max(500))
      .length(1, { message: 'Outlines must be a single ring with no holes.' })
      .refine(
        (rings) => {
          const r = rings[0]
          return r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1]
        },
        { message: 'Outline must finish where it starts.' },
      ),
  }),
])

const kindValues = Object.keys(KINDS) as [FeatureKind, ...FeatureKind[]]

export const featureSchema = z
  .object({
    id: z.string().min(1),
    kind: z.enum(kindValues),
    holes: z.array(z.number().int().min(1).max(18)).min(1).max(18),
    teeId: z.string().max(20).optional(),
    geometry: geometrySchema,
    trust: z.enum(['official', 'verified-on-course', 'traced-from-imagery', 'estimated']),
    source: z.string().max(200),
    updatedAt: z.string(),
    gps: z
      .object({
        accuracyM: z.number().min(0).max(10000),
        samples: z.number().int().min(1),
        spreadM: z.number().min(0),
        capturedAt: z.string(),
      })
      .optional(),
    notes: z.string().max(1000),
  })
  .refine((f) => f.geometry.type === KINDS[f.kind].shape, {
    message: 'Shape type does not match the feature kind.',
  })
  .refine((f) => f.kind !== 'tee' || (typeof f.teeId === 'string' && f.teeId.length > 0), {
    message: 'A tee needs a tee colour.',
  })

export const courseMapSchema = z.object({
  courseId: z.string().min(1),
  features: z.array(featureSchema).max(2000),
  updatedAt: z.string(),
})

const holeScoreSchema = z.object({
  hole: z.number().int().min(1).max(18),
  strokes: z.number().int().min(1).max(20).nullable(),
  putts: z.number().int().min(0).max(10).nullable(),
  penalties: z.number().int().min(0).max(10),
  fairway: z.enum(['hit', 'left', 'right']).nullable(),
})

const shotSpotSchema = z.object({
  point: lngLat,
  accuracyM: z.number().min(0).max(10000).nullable(),
})

const shotSchema = z
  .object({
    id: z.string().min(1),
    hole: z.number().int().min(1).max(18),
    clubId: z.string().min(1),
    clubName: z.string().max(60),
    at: z.string(),
    from: shotSpotSchema.nullable(),
    to: shotSpotSchema.nullable(),
    toBy: z.enum(['next-shot', 'marked']).nullable(),
    result: z.enum(['ok', 'penalty', 'mishit']),
    aim: lngLat.optional(),
  })
  .refine((s) => (s.to === null) === (s.toBy === null), { message: 'A shot finish needs to say how it was set.' })

export const roundSchema = z
  .object({
    id: z.string().min(1),
    courseId: z.string().min(1),
    teeId: z.string().min(1),
    startedAt: z.string(),
    finishedAt: z.string().nullable(),
    holes: z.array(holeScoreSchema).length(18),
    shots: z.array(shotSchema).max(400),
  })
  .refine((r) => new Set(r.shots.map((s) => s.id)).size === r.shots.length, { message: 'Two shots share the same id.' })

export const appDataSchema = z
  .object({
    profile: profileSchema,
    bag: z.array(clubSchema).max(30),
    courseMaps: z.array(courseMapSchema).max(20),
    rounds: z.array(roundSchema).max(2000),
  })
  .refine((d) => new Set(d.bag.map((c) => c.id)).size === d.bag.length, {
    message: 'Two clubs share the same id.',
  })

export const backupSchema = z.object({
  app: z.literal('fairway-caddie'),
  schemaVersion: z.number().int().positive(),
  exportedAt: z.string(),
  data: z.unknown(),
})

/**
 * Bring data saved by an older version up to date before it is checked.
 * v1 → v2: course maps added (empty South Head map).
 * v2 → v3: rounds added (none yet).
 * v3 → v4: each round gets an empty list of logged shots. Scores are untouched.
 */
export function migrateAppData(raw: unknown, fromVersion: number): unknown {
  let data = raw
  if (fromVersion < 2 && data && typeof data === 'object' && !('courseMaps' in data)) {
    data = {
      ...(data as object),
      courseMaps: [{ courseId: 'south-head', features: [], updatedAt: new Date(0).toISOString() }],
    }
  }
  if (fromVersion < 3 && data && typeof data === 'object' && !('rounds' in data)) {
    data = { ...(data as object), rounds: [] }
  }
  if (fromVersion < 4 && data && typeof data === 'object' && Array.isArray((data as { rounds?: unknown }).rounds)) {
    const d = data as { rounds: unknown[] }
    data = {
      ...d,
      rounds: d.rounds.map((r) => (r && typeof r === 'object' && !('shots' in r) ? { ...r, shots: [] } : r)),
    }
  }
  return data
}

export interface Salvaged {
  data: AppData
  /** What had to be left out or blanked, in plain words. */
  lost: string[]
}

type Loose = Record<string, unknown>
const isObj = (v: unknown): v is Loose => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Keep each field that passes its own check, and use the fallback for the rest. */
function keepGoodFields(raw: Loose, shape: Record<string, z.ZodType>, fallback: Loose): { value: Loose; bad: string[] } {
  const value: Loose = {}
  const bad: string[] = []
  for (const [k, schema] of Object.entries(shape)) {
    const r = schema.safeParse(raw[k])
    if (r.success) {
      if (r.data !== undefined) value[k] = r.data
    } else {
      bad.push(k)
      if (k in fallback) value[k] = fallback[k]
    }
  }
  return { value, bad }
}

const CLUB_FALLBACK: Loose = {
  category: 'iron', carryM: null, totalM: null, roughM: null, shape: 'unknown', missDirection: 'unknown', missDepth: 'unknown',
  spreadLeftM: null, spreadRightM: null, confidence: 'unknown', source: 'estimate', notes: '',
}

/**
 * Rescue saved data that fails its checks. One bad number must never cost you your
 * rounds, so everything that's still good is kept and only the bad bits are dropped.
 * Null when it isn't recognisable as this app's data at all.
 */
export function salvageAppData(raw: unknown): Salvaged | null {
  if (!isObj(raw) || !Array.isArray(raw.bag)) return null
  const lost: string[] = []

  const profile = keepGoodFields(isObj(raw.profile) ? raw.profile : {}, profileSchema.shape, {
    name: '', handicap: null, homeCourse: '', usualTees: '', units: 'metres',
  })
  if (profile.bad.length) lost.push(`settings reset: ${profile.bad.join(', ')}`)

  const bag: unknown[] = []
  const clubIds = new Set<string>()
  for (const c of raw.bag) {
    if (!isObj(c) || bag.length >= 30) {
      lost.push('a club')
      continue
    }
    const k = keepGoodFields(c, clubSchema.shape, CLUB_FALLBACK)
    const ok = clubSchema.safeParse(k.value)
    if (!ok.success || clubIds.has(ok.data.id)) {
      lost.push('a club')
      continue
    }
    clubIds.add(ok.data.id)
    if (k.bad.length) lost.push(`${ok.data.name}: ${k.bad.join(', ')} cleared`)
    bag.push(ok.data)
  }

  const count = (n: number, one: string) => {
    if (n > 0) lost.push(`${n} ${one}${n === 1 ? '' : 's'}`)
  }
  let features = 0
  const courseMaps: unknown[] = []
  for (const m of Array.isArray(raw.courseMaps) ? raw.courseMaps : []) {
    if (!isObj(m) || typeof m.courseId !== 'string' || !m.courseId || !Array.isArray(m.features)) continue
    const good = m.features.filter((f) => featureSchema.safeParse(f).success)
    features += m.features.length - good.length
    courseMaps.push({ courseId: m.courseId, features: good, updatedAt: typeof m.updatedAt === 'string' ? m.updatedAt : new Date(0).toISOString() })
  }
  count(features, 'mapped feature')

  let badShots = 0
  let badRounds = 0
  const rounds: unknown[] = []
  for (const r of Array.isArray(raw.rounds) ? raw.rounds : []) {
    if (!isObj(r)) {
      badRounds++
      continue
    }
    const all = Array.isArray(r.shots) ? r.shots : []
    const seen = new Set<string>()
    const shots = all.filter((s) => {
      const ok = shotSchema.safeParse(s)
      if (!ok.success || seen.has(ok.data.id)) return false
      seen.add(ok.data.id)
      return true
    })
    const fixed = roundSchema.safeParse({ ...r, shots })
    if (fixed.success) {
      badShots += all.length - shots.length
      rounds.push(fixed.data)
    } else badRounds++
  }
  count(badShots, 'logged shot')
  count(badRounds, 'round')

  const whole = appDataSchema.safeParse({ profile: profile.value, bag, courseMaps, rounds })
  return whole.success ? { data: whole.data as AppData, lost } : null
}

export function parseAppData(value: unknown): AppData {
  return appDataSchema.parse(value) as AppData
}

export { SCHEMA_VERSION }
