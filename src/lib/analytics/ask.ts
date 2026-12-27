import type { Club, Units } from '../../types'
import type { CourseFeature } from '../../types/courseMap'
import type { Round } from '../../types/round'
import { formatDistance, unitLabel } from '../calculations/units'
import { formatToPar } from '../rounds/score'
import { learnDistances, MIN_SHOTS } from './distances'
import { breakdown, countedRounds, holeLines, playedHoles, roundLine, share, signed, summarise, type Breakdown, type TeeOf } from './stats'

// The caddie's answers about your rounds. Like the rest of the chat there's no AI:
// each answer is put together from your own scores and logged shots.

export type GolfIntent = { kind: 'round' } | { kind: 'cost' } | { kind: 'worst-holes' } | { kind: 'average' } | { kind: 'club-distance'; club: Club }

export interface GolfContext {
  rounds: Round[]
  bag: Club[]
  features: CourseFeature[]
  units: Units
  teeOf: TeeOf
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
const NO_ROUNDS = "You haven't scored a round yet. Start one on the Round tab, and once it's got some scores I can tell you how it went."

/** The round being asked about: the one you're playing if it has scores, else your last finished one. */
export function roundInQuestion(rounds: Round[]): Round | null {
  const scored = (r: Round) => r.holes.some((h) => h.strokes !== null)
  const live = rounds.find((r) => r.finishedAt === null && scored(r))
  const done = countedRounds(rounds)
  return live ?? done[done.length - 1] ?? null
}

/** The costly parts, biggest first, in words. */
function costs(b: Breakdown): { text: string; n: number }[] {
  return [
    { text: 'extra shots getting to the green', n: b.toGreen },
    { text: 'putts past two a hole', n: b.putting },
    { text: 'penalties', n: b.penalties },
  ].sort((x, y) => y.n - x.n)
}

function costLine(b: Breakdown, scale: number): string {
  const list = costs(b)
    .map((c) => ({ ...c, n: c.n * scale }))
    .filter((c) => c.n >= 0.5)
    .map((c) => `${Number(c.n.toFixed(1))} from ${c.text}`)
  const saved = b.putting * scale <= -0.5 ? ` Your putting saved ${Number((-b.putting * scale).toFixed(1))}.` : ''
  return list.length ? `Shots dropped: ${list.join(', ')}.${saved}` : `Nothing much got away from you.${saved}`
}

export function answerGolf(intent: GolfIntent, ctx: GolfContext): string {
  const { teeOf } = ctx
  const done = countedRounds(ctx.rounds)

  if (intent.kind === 'club-distance') {
    const { club } = intent
    const u = unitLabel(ctx.units)
    const d = (m: number | null) => `${formatDistance(m, ctx.units)} ${u}`
    if (club.category === 'putter') return "I don't keep putting distances."
    const inBag = [
      club.carryM !== null && `carries ${d(club.carryM)}`,
      club.totalM !== null && `finishes ${d(club.totalM)}`,
      club.carryM === null && club.roughM !== null && `goes about ${d(club.roughM)} (not marked as carry or total)`,
    ].filter(Boolean)
    const bagLine = inBag.length ? `My Bag says ${club.name} ${inBag.join(' and ')}.` : `${club.name} has no distance in My Bag.`
    const l = learnDistances(ctx.rounds, ctx.bag, ctx.features).find((x) => x.club.id === club.id)
    if (!l || l.typicalM === null) return `${bagLine} You haven't logged any measurable shots with it yet.`
    if (l.need > 0) return `${bagLine} From ${plural(l.used, 'logged shot')} it finishes around ${d(l.typicalM)}, but I want ${MIN_SHOTS} before trusting that.`
    const miss = l.left + l.right >= 4 ? ` ${l.left} finished left of the target, ${l.right} right.` : ''
    return `${bagLine} On the course it finishes about ${d(l.typicalM)}, mostly ${formatDistance(l.lowM, ctx.units)} to ${d(l.highM)} (${plural(l.used, 'good shot')}).${miss}${
      !l.carryTooLong
        ? ''
        : club.totalM !== null && club.totalM < (club.carryM ?? club.roughM ?? 0)
          ? " That's shorter than the carry in your bag, so I play to the shorter number."
          : " That's shorter than the carry in your bag. Take the suggestion on the Stats tab and I'll play to it."

    }`
  }

  if (intent.kind === 'worst-holes') {
    const lines = holeLines(ctx.rounds, teeOf)
    if (lines.length < 3) return 'I need at least three holes you have played twice or more to compare them. Keep scoring your rounds.'
    const say = (l: (typeof lines)[number]) => `hole ${l.hole} (par ${l.par}, ${signed(l.avg)} on average)`
    const best = lines[lines.length - 1]
    return `Costing you most: ${lines.slice(0, 3).map(say).join(', ')}. Your best is ${say(best)}.`
  }

  if (intent.kind === 'average') {
    const s = summarise(done.flatMap((r) => playedHoles(r, teeOf)))
    if (!s) return NO_ROUNDS
    const bits = [
      s.fairways.of > 0 && `${share(s.fairways)} of fairways`,
      s.greens.of > 0 && `${share(s.greens)} of greens`,
      s.puttsPerHole !== null && `${s.puttsPerHole.toFixed(1)} putts a hole`,
    ].filter(Boolean)
    return `Over ${plural(done.length, 'finished round')} you average ${signed(s.per18)} per 18 holes${bits.length ? `, with ${bits.join(', ')}` : ''}.`
  }

  const round = roundInQuestion(ctx.rounds)
  if (!round) return NO_ROUNDS
  const holes = playedHoles(round, teeOf)
  const line = roundLine(round, teeOf)
  const name =
    round.finishedAt === null
      ? 'This round so far'
      : `Your round on ${new Date(round.startedAt).toLocaleDateString('en-NZ', { weekday: 'long', day: 'numeric', month: 'short' })}`
  const b = breakdown(holes)
  const noPutts = "I can't split that up without putts. Add them on the Round tab and ask again."
  const worst = [...holes].sort((x, y) => y.strokes - y.par - (x.strokes - x.par))[0]
  const worstLine = worst.strokes - worst.par >= 2 ? ` Worst hole was ${worst.hole}: ${worst.strokes} on a par ${worst.par}.` : ''
  const partial = b && b.holes < holes.length ? ` (That's from the ${b.holes} holes with putts entered.)` : ''

  if (intent.kind === 'cost') return `${name}, ${formatToPar(line.toPar)}. ${b ? costLine(b, b.holes / 18) + partial : noPutts}${worstLine}`

  const s = summarise(holes)!
  const bits = [
    s.fairways.of > 0 && `fairways ${s.fairways.hit} of ${s.fairways.of}`,
    s.greens.of > 0 && `greens ${s.greens.hit} of ${s.greens.of}`,
    s.puttsPerHole !== null && `${s.puttsPerHole.toFixed(1)} putts a hole`,
  ].filter(Boolean)
  const others = done.filter((r) => r.id !== round.id).flatMap((r) => playedHoles(r, teeOf))
  const usual = summarise(others)
  const diff = usual ? line.per18 - usual.per18 : 0
  const compare =
    usual && others.length >= 18 && holes.length >= 9
      ? Math.abs(diff) < 1
        ? ' About your usual.'
        : ` That's ${Math.abs(diff).toFixed(1)} shots ${diff < 0 ? 'better' : 'worse'} than your average over 18.`
      : ''
  return `${name}: ${line.strokes} through ${line.played}, ${formatToPar(line.toPar)}.${compare}${bits.length ? ` ${bits.join(', ').replace(/^./, (c) => c.toUpperCase())}.` : ''}${b ? ` ${costLine(b, b.holes / 18)}${partial}` : ''}${worstLine}`
}
