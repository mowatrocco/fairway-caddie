import type { Club } from '../../types'
import type { CourseFeature } from '../../types/courseMap'
import type { Round, Shot } from '../../types/round'
import { distanceBasis } from '../calculations/clubs'
import { greenMiddle } from '../course/holeChecks'
import type { LngLat } from '../geo/geodesic'
import { distanceM } from '../geo/geodesic'
import { localPlane } from '../geo/plane'
import { countsForDistance, shotDistance } from '../rounds/shots'

// What your logged shots say about each club. A logged shot only shows where the ball
// finished, so this learns TOTALS and left/right misses. It never works out a carry,
// and nothing here changes your bag: you approve each one.

/** Good shots needed before a club's distance is worth suggesting. */
export const MIN_SHOTS = 5
/** Only your latest shots with a club count, so old habits fade out. */
export const RECENT_SHOTS = 30
/** Closer than this to the bag's number is within what GPS can tell. */
export const MATCH_M = 5
/** From closer than this share of the club's distance, you were taking something off it. */
const PART_SHARE = 0.85
/** Kept: shots within this range of the middle shot. The rest were duffs or half swings. */
const KEEP_LOW = 0.75
const KEEP_HIGH = 1.3
/** Shots with a known target, and how many each side, before suggesting a spread. */
export const MIN_SIDE_SHOTS = 10
const MIN_EACH_SIDE = 3

export interface ClubLearning {
  club: Club
  /** Shots the numbers are built from. */
  used: number
  /** Shots with a distance that were left out as part swings or duffs. */
  leftOut: number
  /** The middle shot: half go further, half shorter. Null with no usable shots. */
  typicalM: number | null
  /** Where the middle 60% or so finish. */
  lowM: number | null
  highM: number | null
  /** Good shots that finished left and right of where they were aimed. */
  left: number
  right: number
  /** A normal miss each side (1 standard deviation), once there's enough to say. */
  spreadLeftM: number | null
  spreadRightM: number | null
  /** More good shots needed before there's a distance to suggest. */
  need: number
  /** The bag's carry is longer than your shots actually finish, so it can't be right. */
  carryTooLong: boolean
  /** The club with the suggested numbers in place. Null when there's nothing to change. */
  suggestion: Club | null
}

export function quantile(sorted: number[], q: number): number {
  const i = (sorted.length - 1) * q
  const lo = Math.floor(i)
  return sorted[lo] + (sorted[Math.min(sorted.length - 1, lo + 1)] - sorted[lo]) * (i - lo)
}

/** Metres left (+) or right (−) of the line from `from` to `aim`. */
export function sideMiss(from: LngLat, to: LngLat, aim: LngLat): number | null {
  const plane = localPlane(from)
  const a = plane.toXY(aim)
  const t = plane.toXY(to)
  const len = Math.hypot(a[0], a[1])
  return len < 1 ? null : (a[0] * t[1] - a[1] * t[0]) / len
}

const rms = (xs: number[]) => Math.sqrt(xs.reduce((s, x) => s + x * x, 0) / xs.length)
const round1 = (m: number) => Math.round(m * 10) / 10

function learnClub(club: Club, shots: Shot[], middles: (LngLat | undefined)[]): ClubLearning {
  const basis = distanceBasis(club)
  const known = club.totalM ?? basis?.m ?? null
  const toGreen = (s: Shot) => {
    const mid = middles[s.hole]
    return mid ? distanceM(s.from!.point, mid) : null
  }

  const measured = shots.filter(countsForDistance).slice(-RECENT_SHOTS)
  const full = measured.filter((s) => {
    const left = toGreen(s)
    return known === null || left === null || left >= known * PART_SHARE
  })
  const lengths = full.map((s) => shotDistance(s)!.m).sort((a, b) => a - b)
  const mid = lengths.length ? quantile(lengths, 0.5) : 0
  const kept = full.filter((s) => {
    const m = shotDistance(s)!.m
    return m >= mid * KEEP_LOW && m <= mid * KEEP_HIGH
  })
  const ms = kept.map((s) => shotDistance(s)!.m).sort((a, b) => a - b)

  // Sideways: against where the caddie had you aiming, or the green when it was in range.
  const sides: number[] = []
  for (const s of kept) {
    const left = toGreen(s)
    const reach = known ?? mid
    const aim = s.aim ?? (left !== null && left <= reach * 1.1 ? middles[s.hole] : undefined)
    const x = aim ? sideMiss(s.from!.point, s.to!.point, aim) : null
    if (x !== null) sides.push(x)
  }
  const lefts = sides.filter((x) => x > 0)
  const rights = sides.filter((x) => x < 0)
  const sidesKnown = sides.length >= MIN_SIDE_SHOTS && lefts.length >= MIN_EACH_SIDE && rights.length >= MIN_EACH_SIDE
  const spreadLeftM = sidesKnown ? round1(rms(lefts)) : null
  const spreadRightM = sidesKnown ? round1(rms(rights)) : null

  const enough = ms.length >= MIN_SHOTS
  const typicalM = ms.length ? quantile(ms, 0.5) : null
  let suggestion: Club | null = null
  if (enough && typicalM !== null) {
    const patch: Partial<Club> = {}
    if (club.totalM === null || Math.abs(club.totalM - typicalM) >= MATCH_M) patch.totalM = round1(typicalM)
    const differs = (now: number | null, next: number | null) => next !== null && (now === null || Math.abs(now - next) >= 3)
    if (differs(club.spreadLeftM, spreadLeftM) || differs(club.spreadRightM, spreadRightM)) {
      patch.spreadLeftM = spreadLeftM
      patch.spreadRightM = spreadRightM
    }
    if (Object.keys(patch).length) suggestion = { ...club, ...patch }
  }

  return {
    club,
    used: ms.length,
    leftOut: measured.length - kept.length,
    typicalM,
    lowM: ms.length ? quantile(ms, 0.2) : null,
    highM: ms.length ? quantile(ms, 0.8) : null,
    left: lefts.length,
    right: rights.length,
    spreadLeftM,
    spreadRightM,
    need: Math.max(0, MIN_SHOTS - ms.length),
    carryTooLong: enough && basis !== null && typicalM !== null && basis.m > typicalM + 3,
    suggestion,
  }
}

/** Every club in the bag you've logged a measurable shot with, in bag order. */
export function learnDistances(rounds: Round[], bag: Club[], features: CourseFeature[]): ClubLearning[] {
  const middles = Array.from({ length: 19 }, (_, h) => (h === 0 ? undefined : greenMiddle(features, h)))
  const byClub = new Map<string, Shot[]>()
  for (const r of rounds) for (const s of r.shots) byClub.set(s.clubId, [...(byClub.get(s.clubId) ?? []), s])
  return bag
    .filter((c) => c.category !== 'putter' && byClub.has(c.id))
    .map((c) => learnClub(c, byClub.get(c.id)!, middles))
    .filter((l) => l.used + l.leftOut > 0)
}

/** Marks a suggestion you've said no to. It comes back once the numbers have moved on. */
export function suggestionKey(l: ClubLearning): string {
  const s = l.suggestion
  const near = (m: number | null) => (m === null ? '-' : Math.round(m / MATCH_M))
  return s ? `${s.id}|${near(s.totalM)}|${near(s.spreadLeftM)}|${near(s.spreadRightM)}` : ''
}
