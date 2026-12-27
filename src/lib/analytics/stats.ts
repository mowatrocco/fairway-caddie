import type { TeeCard } from '../../types/course'
import type { FairwayResult, HoleScore, Round } from '../../types/round'
import { greenInReg, parOf } from '../rounds/score'

// Stats across rounds. Everything is counted from what you entered on the card;
// where something wasn't entered (putts, say) that hole is left out of that stat only.

export type TeeOf = (id: string) => TeeCard

/** One scored hole with its par. */
export interface PlayedHole {
  hole: number
  par: number
  strokes: number
  h: HoleScore
}

export interface RoundLine {
  id: string
  startedAt: string
  played: number
  strokes: number
  toPar: number
  /** Against par, scaled to 18 holes, so 9-hole rounds compare fairly. */
  per18: number
}

/** Too few holes says more about luck than about how you're playing. */
export const MIN_HOLES_FOR_TREND = 9

export function playedHoles(round: Round, teeOf: TeeOf): PlayedHole[] {
  const tee = teeOf(round.teeId)
  return round.holes.flatMap((h) => (h.strokes === null ? [] : [{ hole: h.hole, par: parOf(tee, h.hole), strokes: h.strokes, h }]))
}

/** Finished rounds with at least one score, oldest first. */
export function countedRounds(rounds: Round[]): Round[] {
  return rounds
    .filter((r) => r.finishedAt !== null && r.holes.some((h) => h.strokes !== null))
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt))
}

const over = (holes: PlayedHole[]) => holes.reduce((s, x) => s + x.strokes - x.par, 0)

export function roundLine(round: Round, teeOf: TeeOf): RoundLine {
  const holes = playedHoles(round, teeOf)
  const toPar = over(holes)
  return {
    id: round.id,
    startedAt: round.startedAt,
    played: holes.length,
    strokes: holes.reduce((s, x) => s + x.strokes, 0),
    toPar,
    per18: holes.length ? (toPar / holes.length) * 18 : 0,
  }
}

/**
 * Where strokes over par went, per 18 holes. The three always add up to your score
 * against par on those holes: putts past two, penalty strokes, and everything else,
 * which is extra shots taken to reach the green.
 */
export interface Breakdown {
  holes: number
  toGreen: number
  putting: number
  penalties: number
}

export function breakdown(holes: PlayedHole[]): Breakdown | null {
  const full = holes.filter((x) => x.h.putts !== null)
  if (full.length === 0) return null
  let putting = 0
  let penalties = 0
  for (const x of full) {
    putting += x.h.putts! - 2
    penalties += x.h.penalties
  }
  const k = 18 / full.length
  return { holes: full.length, toGreen: (over(full) - putting - penalties) * k, putting: putting * k, penalties: penalties * k }
}

export interface Rate {
  hit: number
  of: number
}

export interface Summary {
  holes: number
  per18: number
  puttsPerHole: number | null
  threePutts: Rate
  fairways: Rate
  greens: Rate
  /** Which side missed fairways go. */
  missLeft: number
  missRight: number
  birdies: number
  /** Average against par on par 3s, 4s and 5s. */
  byPar: { par: number; n: number; avg: number }[]
  /** Average against par on par 4s and 5s, by where the tee shot went. */
  afterFairway: { n: number; avg: number } | null
  afterMiss: { n: number; avg: number } | null
  breakdown: Breakdown | null
}

const mean = (holes: PlayedHole[]) => (holes.length ? { n: holes.length, avg: over(holes) / holes.length } : null)

export function summarise(holes: PlayedHole[]): Summary | null {
  if (holes.length === 0) return null
  const putted = holes.filter((x) => x.h.putts !== null)
  const driven = holes.filter((x) => x.par >= 4 && x.h.fairway !== null)
  const went = (f: FairwayResult) => driven.filter((x) => x.h.fairway === f)
  const greens = holes.map((x) => greenInReg(x.h, x.par)).filter((g): g is boolean => g !== null)
  return {
    holes: holes.length,
    per18: (over(holes) / holes.length) * 18,
    puttsPerHole: putted.length ? putted.reduce((s, x) => s + x.h.putts!, 0) / putted.length : null,
    threePutts: { hit: putted.filter((x) => x.h.putts! >= 3).length, of: putted.length },
    fairways: { hit: went('hit').length, of: driven.length },
    greens: { hit: greens.filter(Boolean).length, of: greens.length },
    missLeft: went('left').length,
    missRight: went('right').length,
    birdies: holes.filter((x) => x.strokes < x.par).length,
    byPar: [3, 4, 5].flatMap((par) => {
      const m = mean(holes.filter((x) => x.par === par))
      return m ? [{ par, ...m }] : []
    }),
    afterFairway: mean(went('hit')),
    afterMiss: mean(driven.filter((x) => x.h.fairway !== 'hit')),
    breakdown: breakdown(holes),
  }
}

export interface HoleLine {
  hole: number
  par: number
  n: number
  avg: number
  best: number
}

/** How you go on each hole, costliest first. Holes played fewer than `minPlays` times are left out. */
export function holeLines(rounds: Round[], teeOf: TeeOf, minPlays = 2): HoleLine[] {
  const by = new Map<number, PlayedHole[]>()
  for (const x of rounds.flatMap((r) => playedHoles(r, teeOf))) by.set(x.hole, [...(by.get(x.hole) ?? []), x])
  return [...by.entries()]
    .filter(([, xs]) => xs.length >= minPlays)
    .map(([hole, xs]) => ({ hole, par: xs[xs.length - 1].par, n: xs.length, avg: over(xs) / xs.length, best: Math.min(...xs.map((x) => x.strokes)) }))
    .sort((a, b) => b.avg - a.avg || a.hole - b.hole)
}

/** "+1.4", "−0.3", "level" */
export function signed(n: number, dp = 1): string {
  const r = Number(n.toFixed(dp))
  return r === 0 ? 'level' : r > 0 ? `+${r.toFixed(dp)}` : `−${(-r).toFixed(dp)}`
}

export const share = (r: Rate) => `${Math.round((r.hit / r.of) * 100)}%`
