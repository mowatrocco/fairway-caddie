import { useEffect, useState } from 'react'
import { Drawer } from '../Drawer'
import type { Club, Units } from '../../types'
import type { Round, Shot, ShotSpot } from '../../types/round'
import type { Action } from '../../state/reducer'
import { formatDistance, unitLabel } from '../../lib/calculations/units'
import { openShot, shotDistance, shotsOnHole } from '../../lib/rounds/shots'
import type { LngLat } from '../../lib/geo/geodesic'
import { newId } from '../../lib/id'
import { shortName } from '../../lib/caddie/chat'

/** For stamping a shot when you tap (not during render). */
const stamp = () => new Date().toISOString()

/** A position this soon after the tap still counts as where you hit from. */
const CATCH_UP_MS = 20_000

interface Props {
  round: Round
  hole: number
  bag: Club[]
  units: Units
  /** Where you are now, if the GPS (or a spot set on the map) is good enough to log. */
  spot: ShotSpot | null
  /** The caddie's club for this shot, offered as the one-tap button. */
  pickId: string | null
  /** Where the caddie's club is aimed, kept with the shot so your misses can be measured. */
  pickAim: LngLat | null
  /** GPS is on, so a position should turn up even if there isn't one this second. */
  gpsComing: boolean
  /** You're standing on the green of this hole. */
  onGreen: boolean
  /** You're close to the green (chipping range), where a shot might be holed or finish on the green. */
  nearGreen: boolean
  dispatch: (a: Action) => void
  /** Open the scorecard on this hole. */
  scoreHole: () => void
}

/**
 * One tap per shot: stand over the ball, tap the club. Where you're standing is where
 * the shot is hit from, and where the last shot on this hole finished.
 */
export function ShotLogger({ round, hole, bag, units, spot, pickId, pickAim, gpsComing, onGreen, nearGreen, dispatch, scoreHole }: Props) {
  const [choosing, setChoosing] = useState(false)
  const [flash, setFlash] = useState<string | null>(null)
  // A shot logged before the GPS had woken up: gets its position when the first reading lands.
  const [waiting, setWaiting] = useState<{ id: string; club: string } | null>(null)
  const roundId = round.id
  useEffect(() => {
    if (!waiting) return
    if (spot) {
      dispatch({ type: 'placeShot', roundId, shotId: waiting.id, spot })
      setFlash(`${waiting.club} logged, position added.`)
      setWaiting(null)
      return
    }
    const t = setTimeout(() => {
      setFlash(`${waiting.club} logged, but the GPS didn't catch up, so no distance for it.`)
      setWaiting(null)
    }, CATCH_UP_MS)
    return () => clearTimeout(t)
    // dispatch is remade every render; the shot only needs placing once
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting, spot, roundId])
  const u = unitLabel(units)
  const clubs = bag.filter((c) => c.category !== 'putter')
  const pick = clubs.find((c) => c.id === pickId) ?? null
  const shots = shotsOnHole(round.shots, hole)
  const open = openShot(round.shots, hole)
  const last = shots[shots.length - 1] ?? null

  const log = (club: Club) => {
    const shot: Shot = {
      id: newId(),
      hole,
      clubId: club.id,
      clubName: club.name,
      at: stamp(),
      from: spot,
      to: null,
      toBy: null,
      result: 'ok',
      ...(club.id === pickId && pickAim ? { aim: pickAim } : {}),
    }
    dispatch({ type: 'logShot', roundId: round.id, shot })
    setChoosing(false)
    const catching = !spot && gpsComing
    setWaiting(catching ? { id: shot.id, club: club.name } : null)
    setFlash(
      spot
        ? `Shot ${shots.length + 1} logged: ${club.name}.`
        : catching
          ? `${club.name} logged. Hold still a second while the GPS catches up.`
          : `${club.name} logged, but with no position, so no distance for it.`,
    )
  }

  const markHere = () => {
    if (!open || !spot) return
    dispatch({ type: 'markShotFinish', roundId: round.id, shotId: open.id, spot })
    setFlash(`Marked where your ${open.clubName} finished.`)
  }

  const undo = () => {
    if (!last) return
    dispatch({ type: 'deleteShot', roundId: round.id, shotId: last.id })
    setFlash(`Removed shot ${shots.length}: ${last.clubName}.`)
  }

  const canMark = Boolean(open && open.from && spot)

  return (
    <div className="shot-logger" data-testid="shot-logger">
      {shots.length > 0 && (
        <div className="shot-head">
          <ol className="shot-line" aria-label={`Shots logged on hole ${hole}`}>
            {shots.map((s, i) => {
              const d = shotDistance(s)
              return (
                <li key={s.id}>
                  <span className="shot-no">{i + 1}</span>
                  <span className="shot-club">{shortName({ name: s.clubName } as Club)}</span>
                  <span className="shot-dist">
                    {d ? `${d.rough ? '≈' : ''}${formatDistance(d.m, units)} ${u}` : s.result === 'penalty' ? 'penalty' : s.from ? '…' : 'no position'}
                  </span>
                </li>
              )
            })}
          </ol>
          <button className="link-btn" onClick={undo}>
            Undo
          </button>
        </div>
      )}

      {onGreen ? (
        <div className="shot-buttons">
          {canMark && (
            <button className="btn btn-primary shot-pick" onClick={markHere} data-testid="mark-finish">
              <span className="btn-text">Mark where it finished</span>
            </button>
          )}
          <button className={canMark ? 'btn' : 'btn btn-primary shot-pick'} onClick={scoreHole}>
            Score hole {hole}
          </button>
        </div>
      ) : (
        <>
          <div className="shot-buttons">
            {pick ? (
              <button className="btn btn-primary shot-pick" onClick={() => log(pick)} data-testid="log-pick">
                <span className="btn-text">Hitting {shortName(pick)}</span>
              </button>
            ) : (
              <button className="btn btn-primary shot-pick" onClick={() => setChoosing(true)}>
                Log a shot
              </button>
            )}
            {pick && (
              <button className="btn" onClick={() => setChoosing(true)}>
                Other club
              </button>
            )}
            <button className="btn" onClick={scoreHole} aria-label={`Score hole ${hole}`}>
              Score
            </button>
          </div>
          {nearGreen && canMark && (
            <button className="link-btn" onClick={markHere} data-testid="mark-finish">
              Holed it, or on the green? Mark where it finished
            </button>
          )}
        </>
      )}

      {choosing && (
        <Drawer title="Club for this shot" onClose={() => setChoosing(false)} testId="club-drawer">
          <div className="chips shot-clubs" role="group" aria-label="Club for this shot">
            {clubs.map((c) => (
              <button key={c.id} type="button" className={c.id === pickId ? 'chip chip-on' : 'chip'} onClick={() => log(c)}>
                {c.name}
              </button>
            ))}
          </div>
          <p className="field-hint">Putts go on the scorecard, not here.</p>
        </Drawer>
      )}

      <p className="shot-flash" aria-live="polite" data-testid="shot-flash">
        {flash}
      </p>
    </div>
  )
}
