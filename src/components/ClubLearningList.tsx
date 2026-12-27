import { useEffect, useState } from 'react'
import type { Units } from '../types'
import type { Action } from '../state/reducer'
import { MIN_SHOTS, suggestionKey, type ClubLearning } from '../lib/analytics/distances'
import { formatDistance, unitLabel } from '../lib/calculations/units'
import { getDeviceSetting, setDeviceSetting } from '../lib/storage/db'

const SETTING = 'dismissedSuggestions'

interface Props {
  clubs: ClubLearning[]
  units: Units
  dispatch: (a: Action) => void
  goToBag: () => void
}

/** What your logged shots say about each club, and any change to your bag for you to say yes or no to. */
export function ClubLearningList({ clubs, units, dispatch, goToBag }: Props) {
  const u = unitLabel(units)
  const d = (m: number | null) => formatDistance(m, units)
  // Null until read, so a suggestion you've turned down doesn't flash up first.
  const [dismissed, setDismissed] = useState<string[] | null>(null)

  useEffect(() => {
    getDeviceSetting(SETTING).then(
      (v) => {
        try {
          const list: unknown = JSON.parse(v ?? '[]')
          setDismissed(Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [])
        } catch {
          setDismissed([])
        }
      },
      () => setDismissed([]),
    )
  }, [])

  const notNow = (l: ClubLearning) => {
    const next = [...(dismissed ?? []), suggestionKey(l)].slice(-60)
    setDismissed(next)
    setDeviceSetting(SETTING, JSON.stringify(next)).catch(() => {})
  }

  if (clubs.length === 0)
    return (
      <p className="quiet">
        Nothing to go on yet. Log your shots on the Caddie screen during a round. After {MIN_SHOTS} good ones with a club, its real distance
        shows up here.
      </p>
    )

  const suggestions = dismissed === null ? [] : clubs.filter((l) => l.suggestion && !dismissed.includes(suggestionKey(l)))

  return (
    <>
      {suggestions.map((l) => {
        const s = l.suggestion!
        const newTotal = s.totalM !== l.club.totalM
        const newSpread = s.spreadLeftM !== l.club.spreadLeftM || s.spreadRightM !== l.club.spreadRightM
        return (
          <div key={l.club.id} className="callout" role="group" aria-label={`Suggested change for ${l.club.name}`} data-testid="suggestion">
            <p>
              <strong>{l.club.name}</strong> finishes about {d(l.typicalM)} {u} on the course ({l.used} good shots).
              {newTotal && (l.club.totalM === null ? ' My Bag has no total for it.' : ` My Bag says ${d(l.club.totalM)} ${u}.`)}
              {newSpread && ` A normal miss is ${d(s.spreadLeftM)} ${u} left or ${d(s.spreadRightM)} ${u} right.`}
            </p>
            <div className="btn-row">
              <button className="btn btn-primary" onClick={() => dispatch({ type: 'updateClub', club: s })}>
                Use {newTotal ? `${d(s.totalM)} ${u}` : 'these misses'}
              </button>
              <button className="btn" onClick={() => notNow(l)}>
                Not now
              </button>
            </div>
          </div>
        )
      })}

      {clubs
        .filter((l) => l.carryTooLong)
        .map((l) => (
          <div key={l.club.id} className="msg msg-warn" data-testid="carry-warning">
            <p>
              {l.club.name}: your bag has it flying {d(l.club.carryM ?? l.club.roughM)} {u}, but your shots only finish around {d(l.typicalM)}{' '}
              {u}. {l.club.totalM !== null && l.club.totalM < (l.club.carryM ?? l.club.roughM ?? 0) ? 'The caddie is playing to the shorter number. ' : ''}
              Worth fixing the carry.
            </p>
            <button className="link-btn" onClick={goToBag}>
              Open My Bag
            </button>
          </div>
        ))}

      <table className="club-table" data-testid="learned-clubs">
        <thead>
          <tr>
            <th scope="col">Club</th>
            <th scope="col">Finishes ({u})</th>
            <th scope="col">Mostly</th>
            <th scope="col">Shots</th>
          </tr>
        </thead>
        <tbody>
          {clubs.map((l) => (
            <tr key={l.club.id}>
              <th scope="row">
                {l.club.name}
                {l.left + l.right >= 4 && (
                  <small className="cell-note">
                    {l.left} left, {l.right} right
                  </small>
                )}
              </th>
              <td>{d(l.typicalM)}</td>
              <td>{l.need > 0 ? `${l.need} more` : `${d(l.lowM)}–${d(l.highM)}`}</td>
              <td>{l.used}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="field-hint">
        Where the ball stopped, so roll is included. Part swings, duffs, penalties and shots with rough GPS are left out. Your carries only
        change when you change them.
      </p>
    </>
  )
}
