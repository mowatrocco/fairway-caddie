import { describe, expect, it } from 'vitest'
import { starterData } from '../data/starterBag'
import { teeOf } from '../data/courses/southHead'
import { answerGolf, type GolfContext } from '../lib/analytics/ask'
import { learnDistances, MIN_SHOTS, sideMiss, suggestionKey } from '../lib/analytics/distances'
import { breakdown, countedRounds, holeLines, playedHoles, roundLine, signed, summarise } from '../lib/analytics/stats'
import { answerOffCourse, parseQuestion } from '../lib/caddie/chat'
import { modelClub, expectedTotal } from '../lib/caddie/clubModel'
import { NORMALS } from '../lib/caddie/engine'
import { makeFeature } from '../lib/course/features'
import { destination, type LngLat } from '../lib/geo/geodesic'
import { emptyHoles, parOf } from '../lib/rounds/score'
import { addShot, placeShot } from '../lib/rounds/shots'
import type { Club } from '../types'
import type { HoleScore, Round, Shot } from '../types/round'

const TEE: LngLat = [174.317846, -36.560186]
const BAG = starterData().bag
const seven = BAG.find((c) => c.name.includes('7 Iron'))!
const fiftyFour = BAG.find((c) => c.name.includes('54'))!

let n = 0
/** A shot hit north, finishing `m` on and `side` metres left (+) of the line. */
function hit(club: Club, m: number, side = 0, extra: Partial<Shot> = {}, from: LngLat = TEE): Shot {
  const to = destination(destination(from, 0, m), 270, side)
  return {
    id: `a${n++}`, hole: 1, clubId: club.id, clubName: club.name, at: '2026-12-01T00:00:00Z',
    from: { point: from, accuracyM: 4 }, to: { point: to, accuracyM: 4 }, toBy: 'next-shot', result: 'ok', ...extra,
  }
}
function round(shots: Shot[], holes: Partial<HoleScore>[] = [], extra: Partial<Round> = {}): Round {
  return {
    id: `r${n++}`, courseId: 'south-head', teeId: 'white', startedAt: '2026-12-01T00:00:00Z', finishedAt: '2026-12-01T04:00:00Z',
    holes: emptyHoles().map((h, i) => ({ ...h, ...holes[i] })), shots, ...extra,
  }
}
/** Green whose middle is `m` metres north of TEE. */
function greenAt(m: number) {
  const c = destination(TEE, 0, m)
  return makeFeature('green', [45, 135, 225, 315].map((b) => destination(c, b, 14)), 1)
}

describe('learning club distances', () => {
  it('finds the true distance through duffs, part swings, penalties and rough GPS', () => {
    // A golfer whose 7 iron really finishes 138 m, give or take 7.
    const good = NORMALS.slice(0, 24).map(([a, b]) => hit(seven, 138 + a * 7, b * 9))
    const junk = [
      hit(seven, 40), hit(seven, 62), // duffs nobody marked
      hit(seven, 20, 0, { result: 'mishit' }),
      hit(seven, 138, 0, { result: 'penalty' }),
      hit(seven, 200, 0, { to: { point: destination(TEE, 0, 200), accuracyM: 30 } }),
    ]
    const [l] = learnDistances([round([...junk, ...good])], BAG, [])
    expect(l.used).toBe(24)
    expect(l.leftOut).toBe(2)
    expect(l.typicalM!).toBeGreaterThan(136)
    expect(l.typicalM!).toBeLessThan(140)
    expect(l.lowM!).toBeLessThan(l.typicalM!)
    expect(l.suggestion!.totalM!).toBeCloseTo(l.typicalM!, 0)
    expect(l.suggestion!.carryM).toBe(seven.carryM)
    expect(l.suggestion!.roughM).toBe(seven.roughM)
  })

  it('a wedge eased off from close in does not drag its distance down', () => {
    const club = { ...fiftyFour, carryM: 90, roughM: null }
    const bag = [club]
    const from = destination(TEE, 0, 60) // 40 m from the green
    const chips = Array.from({ length: 12 }, () => hit(club, 40, 0, {}, from))
    const full = Array.from({ length: 6 }, (_, i) => hit(club, 92 + i, 0))
    const [l] = learnDistances([round([...chips, ...full])], bag, [greenAt(100)])
    expect(l.used).toBe(6)
    expect(l.typicalM!).toBeCloseTo(94.5, 0)
  })

  it('waits for enough shots, and says nothing when the bag is already right', () => {
    const few = learnDistances([round(Array.from({ length: MIN_SHOTS - 1 }, () => hit(seven, 120)))], BAG, [])[0]
    expect(few.need).toBe(1)
    expect(few.suggestion).toBeNull()
    const right = { ...seven, totalM: 140 }
    expect(learnDistances([round(Array.from({ length: 8 }, () => hit(right, 143)))], [right], [])[0].suggestion).toBeNull()
  })

  it('measures misses from where the caddie had you aiming', () => {
    expect(sideMiss(TEE, destination(destination(TEE, 0, 140), 270, 10), destination(TEE, 0, 100))!).toBeCloseTo(10, 0)
    const aim = destination(TEE, 0, 140)
    const shots = Array.from({ length: 12 }, (_, i) => hit(seven, 140, i % 3 === 0 ? 6 : -12, { aim }))
    const [l] = learnDistances([round(shots)], BAG, [])
    expect([l.left, l.right]).toEqual([4, 8])
    expect(l.spreadLeftM!).toBeCloseTo(6, 0)
    expect(l.spreadRightM!).toBeCloseTo(12, 0)
    // With no aim and no green in range there is no target, so no left or right.
    const [none] = learnDistances([round(shots.map(({ aim: _aim, ...s }) => s))], BAG, [])
    expect(none.left + none.right).toBe(0)
  })

  it('an optimistic carry is flagged, and once you take the total the caddie plays to it', () => {
    const club = { ...seven, carryM: 150, roughM: null }
    const [l] = learnDistances([round(Array.from({ length: 6 }, () => hit(club, 138)))], [club], [])
    expect(l.carryTooLong).toBe(true)
    const before = modelClub(club)!
    const after = modelClub(l.suggestion!)!
    expect(expectedTotal(before)).toBeGreaterThan(150)
    expect(expectedTotal(after)).toBeCloseTo(138, 0)
    expect(after.carryCapped).toBe(true)
  })

  it('a suggestion turned down stays gone until the numbers move on', () => {
    const at = (m: number) => learnDistances([round(Array.from({ length: 6 }, () => hit(seven, m)))], BAG, [])[0]
    expect(suggestionKey(at(130))).toBe(suggestionKey(at(131)))
    expect(suggestionKey(at(130))).not.toBe(suggestionKey(at(145)))
  })
})

describe('a shot logged before the GPS wakes up', () => {
  it('gets its position after, and finishes the shot before it', () => {
    const open = { to: null, toBy: null }
    let shots = addShot([], hit(seven, 0, 0, open))
    shots = addShot(shots, hit(seven, 0, 0, { ...open, from: null }))
    expect(shots[0].to).toBeNull()
    const spot = { point: destination(TEE, 0, 140), accuracyM: 5 }
    shots = placeShot(shots, shots[1].id, spot)
    expect(shots[1].from).toEqual(spot)
    expect(shots[0]).toMatchObject({ to: spot, toBy: 'next-shot' })
    expect(placeShot(shots, shots[1].id, { ...spot, accuracyM: 1 })).toBe(shots)
  })
})

describe('stats', () => {
  const tee = teeOf('white')
  const card = (f: (par: number, i: number) => Partial<HoleScore>) => tee.holes.map((h, i) => f(h.par, i))

  it('the three costs always add up to the score against par', () => {
    let seed = 7
    const rnd = (k: number) => (seed = (seed * 48271) % 2147483647) % k
    for (let t = 0; t < 50; t++) {
      const r = round([], card((par) => {
        const putts = rnd(4)
        const penalties = rnd(3)
        return { strokes: Math.max(1, par - 1 + rnd(5)) + penalties, putts, penalties }
      }))
      const holes = playedHoles(r, teeOf)
      const b = breakdown(holes)!
      expect(b.toGreen + b.putting + b.penalties).toBeCloseTo(roundLine(r, teeOf).per18, 6)
    }
  })

  it('bogey golf with two putts: 18 over, all of it getting to the green', () => {
    const s = summarise(playedHoles(round([], card((par) => ({ strokes: par + 1, putts: 2 }))), teeOf))!
    expect(s.per18).toBe(18)
    expect(s.breakdown).toMatchObject({ toGreen: 18, putting: 0, penalties: 0 })
    expect(s.greens).toEqual({ hit: 0, of: 18 })
    expect(s.byPar.map((x) => x.avg)).toEqual([1, 1, 1])
  })

  it('scales nine holes to 18, and leaves out unfinished and empty rounds', () => {
    const nine = round([], card((par, i) => (i < 9 ? { strokes: par + 1 } : {})))
    expect(roundLine(nine, teeOf)).toMatchObject({ played: 9, toPar: 9, per18: 18 })
    expect(breakdown(playedHoles(nine, teeOf))).toBeNull()
    expect(countedRounds([nine, round([]), { ...nine, finishedAt: null }])).toEqual([nine])
  })

  it('ranks holes by what they cost, once played twice', () => {
    const a = round([], card((par, i) => ({ strokes: par + (i === 6 ? 3 : i === 2 ? -1 : 0) })))
    expect(holeLines([a], teeOf)).toEqual([])
    const lines = holeLines([a, a], teeOf)
    expect(lines[0]).toMatchObject({ hole: 7, n: 2, avg: 3, par: parOf(tee, 7) })
    expect(lines[17].hole).toBe(3)
  })

  it('writes signed averages plainly', () => {
    expect([signed(1.44), signed(-0.3), signed(-0.04)]).toEqual(['+1.4', '−0.3', 'level'])
  })
})

describe('asking about your golf', () => {
  const kind = (t: string) => parseQuestion(t, BAG).kind
  const ctx = (rounds: Round[], bag = BAG): GolfContext => ({ rounds, bag, features: [], units: 'metres', teeOf })
  const card = (f: (par: number, i: number) => Partial<HoleScore>) => teeOf('white').holes.map((h, i) => f(h.par, i))

  it('recognises the questions', () => {
    expect(kind('how did I go?')).toBe('round')
    expect(kind("what's costing me shots")).toBe('cost')
    expect(kind('My worst holes?')).toBe('worst-holes')
    expect(kind('What do I average?')).toBe('average')
    expect(kind('how far do I hit my 7 iron?')).toBe('club-distance')
    expect(kind('what does my 7 iron carry?')).toBe('club-distance')
    // Still about the shot in front of you:
    expect(kind('can 7 iron carry the water')).toBe('carry')
    expect(kind('What do I need to carry?')).toBe('carry')
    expect(kind('why not 7 iron')).toBe('compare')
  })

  it('"still windy" is not calm', () => {
    expect(parseQuestion('wind is still strong, into me', BAG)).toEqual({ kind: 'wind', dirs: ['into'], strength: 'strong' })
    expect(parseQuestion('wind has dropped', BAG)).toMatchObject({ strength: 'calm' })
  })

  it('says how the last round went and what cost shots', () => {
    const r = round([], card((par, i) => (i === 0 ? { strokes: par + 4, putts: 3, penalties: 2 } : { strokes: par, putts: 2 })))
    const went = answerGolf({ kind: 'round' }, ctx([r]))
    expect(went).toContain('+4')
    expect(went).toContain('2 from penalties')
    expect(went).toContain('1 from putts past two a hole')
    expect(went).toContain('1 from extra shots getting to the green')
    expect(went).toContain('Worst hole was 1')
    expect(answerGolf({ kind: 'round' }, ctx([]))).toContain("haven't scored a round")
  })

  it('answers how far a club goes from the bag and from logged shots', () => {
    const q = (rounds: Round[]) => answerOffCourse(parseQuestion('how far do I hit my 7 iron', BAG), ctx(rounds))
    expect(q([])).toContain('7 Iron goes about 140 m')
    expect(q([])).not.toContain('Ping')
    expect(q([round(Array.from({ length: 6 }, () => hit(seven, 131)))])).toContain('finishes about 131 m')
  })

  it('only claims to play to the shorter number once you have taken it', () => {
    const q = (c: Club) => answerGolf({ kind: 'club-distance', club: c }, ctx([round(Array.from({ length: 6 }, () => hit(c, 131)))], [c]))
    expect(q({ ...seven, carryM: 145, roughM: null })).toContain('Take the suggestion')
    expect(q({ ...seven, carryM: 145, roughM: null, totalM: 131 })).toContain('I play to the shorter number')
  })

  it('sends club advice back to the Caddie tab', () => {
    expect(answerOffCourse(parseQuestion('lay up or go?', BAG), ctx([]))).toContain('Caddie tab')
  })
})
