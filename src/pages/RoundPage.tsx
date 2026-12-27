import { useState } from 'react'
import type { AppData, Club, Profile } from '../types'
import type { TeeCard, ScorecardHole } from '../types/course'
import type { FairwayResult, HoleScore, Round, ShotResult } from '../types/round'
import type { Action } from '../state/reducer'
import { southHead, teeOf } from '../data/courses/southHead'
import { backNine, frontNine } from '../lib/calculations/scorecard'
import { formatDistance, unitLabel } from '../lib/calculations/units'
import {
  activeRound,
  formatToPar,
  greenInReg,
  holeProblems,
  nextHoleToScore,
  parOf,
  roundTotals,
  scoreName,
} from '../lib/rounds/score'
import { clubLines, shotDistance, shotsOnHole, unfinishedShots } from '../lib/rounds/shots'
import { Choice } from '../components/Fields'
import { newId } from '../lib/id'

interface Props {
  data: AppData
  dispatch: (a: Action) => void
  /** Hole to open on (from the Caddie screen's "Score this hole"). */
  initialHole: number | null
}

const course = southHead
const stamp = () => new Date().toISOString()

function when(iso: string): string {
  const d = new Date(iso)
  return d.toLocaleDateString('en-NZ', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
}

function timeOf(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-NZ', { hour: 'numeric', minute: '2-digit' })
}

export function RoundPage({ data, dispatch, initialHole }: Props) {
  const live = activeRound(data.rounds)
  const [viewingId, setViewingId] = useState<string | null>(null)
  const viewing = viewingId ? (data.rounds.find((r) => r.id === viewingId) ?? null) : null
  const round = viewing ?? live

  if (!round) return <StartView data={data} dispatch={dispatch} onOpen={setViewingId} />
  return (
    <RoundView
      key={round.id}
      round={round}
      profile={data.profile}
      bag={data.bag}
      dispatch={dispatch}
      initialHole={round === live ? initialHole : null}
      onClose={viewing ? () => setViewingId(null) : null}
      onFinished={() => setViewingId(round.id)}
    />
  )
}

// ---------- No round going: start one, or look back ----------

function StartView({ data, dispatch, onOpen }: { data: AppData; dispatch: (a: Action) => void; onOpen: (id: string) => void }) {
  const usual = course.tees.find((t) => t.id === data.profile.usualTees)
  const [teeId, setTeeId] = useState(usual?.id ?? 'white')
  const tee = teeOf(teeId)
  const past = [...data.rounds].reverse()

  return (
    <section className="page" aria-labelledby="round-title">
      <div className="page-head">
        <div>
          <h1 id="round-title">Round</h1>
          <p className="quiet">{course.name}</p>
        </div>
      </div>

      <Choice label="Tees" value={tee.id} options={course.tees.map((t) => ({ value: t.id, label: t.name }))} onChange={setTeeId} />
      <button className="btn btn-primary btn-wide" onClick={() => dispatch({ type: 'startRound', id: newId(), courseId: course.id, teeId, at: stamp() })}>
        Start round
      </button>
      <p className="field-hint">Score each hole as you go. It saves on your phone, so no signal is fine.</p>

      {past.length > 0 && (
        <>
          <h2 className="section-title">Past rounds</h2>
          <ul className="round-list">
            {past.map((r) => {
              const t = roundTotals(r, teeOf(r.teeId))
              return (
                <li key={r.id}>
                  <button className="round-row" onClick={() => onOpen(r.id)}>
                    <span className="round-date">{when(r.startedAt)}</span>
                    <span className="round-meta">
                      {teeOf(r.teeId).name} tees, {t.played === 1 ? '1 hole' : `${t.played} holes`}
                    </span>
                    <span className="round-score">
                      {t.played > 0 ? (
                        <>
                          {t.strokes} <small>({formatToPar(t.toPar)})</small>
                        </>
                      ) : (
                        '–'
                      )}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        </>
      )}

      <h2 className="section-title">The card</h2>
      <CourseCard tee={tee} profile={data.profile} />
    </section>
  )
}

// ---------- A round: one hole at a time ----------

function RoundView({
  round,
  profile,
  bag,
  dispatch,
  initialHole,
  onClose,
  onFinished,
}: {
  round: Round
  profile: Profile
  bag: Club[]
  dispatch: (a: Action) => void
  initialHole: number | null
  onClose: (() => void) | null
  /** Show the summary once the round is finished. */
  onFinished: () => void
}) {
  const tee = teeOf(round.teeId)
  const [hole, setHole] = useState(() => initialHole ?? nextHoleToScore(round))
  const [confirm, setConfirm] = useState<'finish' | 'delete' | null>(null)
  const totals = roundTotals(round, tee)
  const h = round.holes[hole - 1]
  const card = tee.holes.find((x) => x.hole === hole)!
  const par = card.par
  const live = round.finishedAt === null
  const unscored = round.holes.filter((x) => x.strokes === null).length
  const u = unitLabel(profile.units)

  const update = (patch: Partial<HoleScore>) => dispatch({ type: 'updateHole', roundId: round.id, hole: { ...h, ...patch } })

  return (
    <section className="page" aria-labelledby="round-title">
      <div className="page-head">
        <div>
          <h1 id="round-title">{live ? 'Round' : when(round.startedAt)}</h1>
          <p className="quiet">
            {tee.name} tees, {live ? `started ${timeOf(round.startedAt)}` : 'finished'}
          </p>
        </div>
        {onClose && (
          <button className="btn btn-small" onClick={onClose}>
            All rounds
          </button>
        )}
      </div>

      <Summary totals={totals} />
      {!live && <RoundReport round={round} tee={tee} bag={bag} profile={profile} />}

      <div className="hole-card" data-testid="hole-card">
        <div className="hole-nav">
          <button className="icon-btn" aria-label="Previous hole" disabled={hole === 1} onClick={() => setHole(hole - 1)}>
            ‹
          </button>
          <div className="hole-title">
            <span className="hole-no">Hole {hole}</span>
            <span className="quiet">
              Par {par}, {formatDistance(card.metres, profile.units)} {u}, index {card.strokeIndex}
            </span>
          </div>
          <button className="icon-btn" aria-label="Next hole" disabled={hole === 18} onClick={() => setHole(hole + 1)}>
            ›
          </button>
        </div>

        <Stepper
          label="Score"
          name="strokes"
          value={h.strokes}
          min={1}
          max={20}
          startUp={par}
          startDown={par - 1}
          onChange={(v) => update({ strokes: v })}
          note={h.strokes !== null ? scoreName(h.strokes, par) : 'Tap + for par'}
        />
        <Stepper label="Putts" name="putts" value={h.putts} min={0} max={10} startUp={2} startDown={1} onChange={(v) => update({ putts: v })} />
        <Stepper
          label="Penalty strokes"
          name="penalties"
          value={h.penalties}
          min={0}
          max={10}
          startUp={1}
          startDown={0}
          onChange={(v) => update({ penalties: v ?? 0 })}
          note="Water, OB, unplayable. Count them in the score too."
        />

        {par >= 4 && (
          <div className="field" role="radiogroup" aria-label="Fairway">
            <span className="field-label">Tee shot</span>
            <div className="chips">
              {(
                [
                  ['left', 'Missed left'],
                  ['hit', 'Fairway'],
                  ['right', 'Missed right'],
                ] as [FairwayResult, string][]
              ).map(([v, label]) => (
                <button
                  key={v}
                  type="button"
                  role="radio"
                  aria-checked={h.fairway === v}
                  className={h.fairway === v ? 'chip chip-on' : 'chip'}
                  onClick={() => update({ fairway: h.fairway === v ? null : v })}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}

        {greenInReg(h, par) !== null && (
          <p className="field-hint" data-testid="gir">
            Green in regulation: {greenInReg(h, par) ? 'yes' : 'no'}
          </p>
        )}
        {holeProblems(h).map((p) => (
          <p key={p} className="msg msg-warn">
            {p}
          </p>
        ))}

        <HoleShots key={hole} round={round} hole={hole} bag={bag} profile={profile} dispatch={dispatch} />

        {hole < 18 && (
          <button className="btn btn-wide" onClick={() => setHole(hole + 1)}>
            Next hole
          </button>
        )}
      </div>

      <ScoreGrid round={round} tee={tee} current={hole} onPick={setHole} />

      <div className="round-actions">
        {live ? (
          confirm === 'finish' ? (
            <div className="confirm" role="group" aria-label="Finish round">
              <p>{unscored > 0 ? `${unscored} hole${unscored === 1 ? ' has' : 's have'} no score. Finish anyway?` : 'Finish the round?'}</p>
              <button
                className="btn btn-primary"
                onClick={() => {
                  dispatch({ type: 'finishRound', roundId: round.id, at: stamp() })
                  setConfirm(null)
                  onFinished()
                  window.scrollTo(0, 0)
                }}
              >
                Finish round
              </button>
              <button className="btn" onClick={() => setConfirm(null)}>
                Keep playing
              </button>
            </div>
          ) : (
            <button className="btn btn-wide" onClick={() => setConfirm('finish')}>
              Finish round
            </button>
          )
        ) : (
          <button className="btn btn-wide" onClick={() => dispatch({ type: 'reopenRound', roundId: round.id, at: stamp() })}>
            Carry on with this round
          </button>
        )}
        {confirm === 'delete' ? (
          <div className="confirm" role="group" aria-label="Delete round">
            <p>Delete this round? This can't be undone.</p>
            <button
              className="btn btn-danger"
              onClick={() => {
                dispatch({ type: 'deleteRound', roundId: round.id })
                onClose?.()
              }}
            >
              Delete round
            </button>
            <button className="btn" onClick={() => setConfirm(null)}>
              Keep it
            </button>
          </div>
        ) : (
          <button className="link-btn link-danger" onClick={() => setConfirm('delete')}>
            Delete this round
          </button>
        )}
      </div>
    </section>
  )
}

function Summary({ totals: t }: { totals: ReturnType<typeof roundTotals> }) {
  if (t.played === 0) return <p className="round-summary quiet">No holes scored yet.</p>
  return (
    <div className="round-summary" data-testid="round-summary">
      <p className="round-big">
        <span className="round-topar">{formatToPar(t.toPar)}</span>
        <span className="quiet">
          {t.strokes} through {t.played}
        </span>
      </p>
      <p className="quiet">
        {[
          t.puttHoles > 0 && `${t.putts} putts`,
          t.fairways.of > 0 && `fairways ${t.fairways.hit} of ${t.fairways.of}`,
          t.greens.of > 0 && `greens ${t.greens.hit} of ${t.greens.of}`,
          t.penalties > 0 && `${t.penalties} penalty stroke${t.penalties === 1 ? '' : 's'}`,
        ]
          .filter(Boolean)
          .join(', ')}
      </p>
    </div>
  )
}

// ---------- Shots logged on a hole: check and fix them ----------

const RESULT_LABEL: Record<ShotResult, string> = { ok: 'Fine', penalty: 'Penalty', mishit: 'Mis-hit' }

function HoleShots({
  round,
  hole,
  bag,
  profile,
  dispatch,
}: {
  round: Round
  hole: number
  bag: Club[]
  profile: Profile
  dispatch: (a: Action) => void
}) {
  const [openId, setOpenId] = useState<string | null>(null)
  const shots = shotsOnHole(round.shots, hole)
  const u = unitLabel(profile.units)
  const clubs = bag.filter((c) => c.category !== 'putter')
  if (shots.length === 0) return null

  return (
    <div className="field" data-testid="hole-shots">
      <span className="field-label">Shots logged</span>
      <span className="field-hint">
        {shots.length} shot{shots.length === 1 ? '' : 's'} before putting. Tap one to change the club or mark a penalty or mis-hit.
      </span>
      <ol className="shot-list">
        {shots.map((s, i) => {
          const d = shotDistance(s)
          const open = openId === s.id
          // A club that's left the bag can still be shown, but not picked again.
          const options = clubs.some((c) => c.id === s.clubId) ? clubs : [{ id: s.clubId, name: s.clubName } as Club, ...clubs]
          return (
            <li key={s.id} className="shot-row">
              <button className="shot-row-btn" aria-expanded={open} onClick={() => setOpenId(open ? null : s.id)}>
                <span className="shot-no">{i + 1}</span>
                <span>
                  {s.clubName}
                  {s.result !== 'ok' && <span className="shot-tag">{RESULT_LABEL[s.result]}</span>}
                </span>
                <span className="shot-dist">
                  {d ? `${d.rough ? '≈' : ''}${formatDistance(d.m, profile.units)} ${u}` : s.from ? 'no finish' : 'no position'}
                </span>
              </button>
              {open && (
                <div className="shot-edit">
                  <label className="field">
                    <span className="field-label">Club</span>
                    <select
                      className="input"
                      value={s.clubId}
                      onChange={(e) => dispatch({ type: 'editShot', roundId: round.id, shotId: s.id, clubId: e.target.value })}
                    >
                      {options.map((c) => (
                        <option key={c.id} value={c.id} disabled={!clubs.some((x) => x.id === c.id)}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <Choice
                    label="How it went"
                    value={s.result}
                    options={(['ok', 'penalty', 'mishit'] as ShotResult[]).map((v) => ({ value: v, label: RESULT_LABEL[v] }))}
                    onChange={(v) => dispatch({ type: 'editShot', roundId: round.id, shotId: s.id, result: v })}
                    hint="Penalties and mis-hits stay in the round but are kept out of club distances."
                  />
                  {d?.rough && <p className="field-hint">GPS was rough at one end, so this distance (≈) is kept out of club distances.</p>}
                  {!s.from && <p className="field-hint">There was no GPS position when you logged it, so it has no distance.</p>}
                  <button
                    className="link-btn link-danger"
                    onClick={() => {
                      dispatch({ type: 'deleteShot', roundId: round.id, shotId: s.id })
                      setOpenId(null)
                    }}
                  >
                    Delete this shot
                  </button>
                </div>
              )}
            </li>
          )
        })}
      </ol>
    </div>
  )
}

// ---------- After the round ----------

function RoundReport({ round, tee, bag, profile }: { round: Round; tee: TeeCard; bag: Club[]; profile: Profile }) {
  const t = roundTotals(round, tee)
  const u = unitLabel(profile.units)
  const d = (m: number | null) => formatDistance(m, profile.units)
  const scored = round.holes.filter((h) => h.strokes !== null)
  if (scored.length === 0 && round.shots.length === 0) return null

  const threePutts = scored.filter((h) => h.putts !== null && h.putts >= 3).length
  const byPar = [3, 4, 5]
    .map((p) => {
      const holes = scored.filter((h) => parOf(tee, h.hole) === p)
      const over = holes.reduce((a, h) => a + h.strokes! - p, 0)
      return { par: p, n: holes.length, avg: holes.length ? over / holes.length : 0 }
    })
    .filter((x) => x.n > 0)
  const lines = clubLines(round.shots, bag)
  const noFinish = unfinishedShots(round)
  const signed = (n: number) => (Math.abs(n) < 0.05 ? 'level' : n > 0 ? `+${n.toFixed(1)}` : `−${(-n).toFixed(1)}`)

  return (
    <section className="report" aria-label="Round summary" data-testid="round-report">
      <h2 className="section-title">How it went</h2>
      {scored.length > 0 && (
        <dl className="report-grid">
          {t.puttHoles > 0 && (
            <div>
              <dt>Putts</dt>
              <dd>
                {t.putts} <small>{(t.putts / t.puttHoles).toFixed(1)} a hole</small>
              </dd>
            </div>
          )}
          {t.puttHoles > 0 && (
            <div>
              <dt>3-putts</dt>
              <dd>{threePutts}</dd>
            </div>
          )}
          {t.fairways.of > 0 && (
            <div>
              <dt>Fairways</dt>
              <dd>
                {t.fairways.hit}/{t.fairways.of}{' '}
                {t.fairways.left + t.fairways.right > 0 && (
                  <small>
                    {t.fairways.left}L {t.fairways.right}R
                  </small>
                )}
              </dd>
            </div>
          )}
          {t.greens.of > 0 && (
            <div>
              <dt>Greens</dt>
              <dd>
                {t.greens.hit}/{t.greens.of}
              </dd>
            </div>
          )}
          <div>
            <dt>Penalties</dt>
            <dd>{t.penalties}</dd>
          </div>
          {byPar.map((x) => (
            <div key={x.par}>
              <dt>Par {x.par}s</dt>
              <dd>
                {signed(x.avg)} <small>average of {x.n}</small>
              </dd>
            </div>
          ))}
        </dl>
      )}

      {lines.length > 0 ? (
        <>
          <h2 className="section-title">Clubs</h2>
          <table className="club-table">
            <thead>
              <tr>
                <th scope="col">Club</th>
                <th scope="col">Shots</th>
                <th scope="col">Average ({u})</th>
                <th scope="col">Longest ({u})</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => (
                <tr key={l.clubId}>
                  <th scope="row">{l.clubName}</th>
                  <td>{l.shots}</td>
                  <td>{l.measured ? d(l.averageM) : '—'}</td>
                  <td>{l.measured ? d(l.longestM) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="field-hint">
            Distances run from where you hit to where the ball finished, so they include roll. Penalties, mis-hits and shots with rough GPS are left out.
            {noFinish > 0 && ` ${noFinish} shot${noFinish === 1 ? ' has' : 's have'} no finish marked, so no distance.`}
          </p>
        </>
      ) : (
        <p className="field-hint">No shots logged this round. Tap a club on the Caddie screen as you play to see your club distances here.</p>
      )}
    </section>
  )
}

function Stepper({
  label,
  name,
  value,
  min,
  max,
  startUp,
  startDown,
  onChange,
  note,
}: {
  label: string
  name: string
  value: number | null
  min: number
  max: number
  startUp: number
  startDown: number
  onChange: (v: number | null) => void
  note?: string
}) {
  const set = (v: number) => onChange(Math.min(max, Math.max(min, v)))
  return (
    <div className="stepper" data-testid={`stepper-${name}`}>
      <div>
        <span className="field-label">{label}</span>
        {note && <span className="field-hint">{note}</span>}
      </div>
      <div className="stepper-controls">
        <button className="step-btn" aria-label={`${label} down`} disabled={value !== null && value <= min} onClick={() => set(value === null ? startDown : value - 1)}>
          −
        </button>
        <output className={value === null ? 'step-value step-empty' : 'step-value'} aria-label={label}>
          {value ?? '–'}
        </output>
        <button className="step-btn" aria-label={`${label} up`} disabled={value !== null && value >= max} onClick={() => set(value === null ? startUp : value + 1)}>
          +
        </button>
      </div>
    </div>
  )
}

function ScoreGrid({ round, tee, current, onPick }: { round: Round; tee: TeeCard; current: number; onPick: (h: number) => void }) {
  const half = (from: number) => {
    const holes = round.holes.slice(from - 1, from + 8)
    const scored = holes.filter((h) => h.strokes !== null)
    return (
      <div className="grid-nine">
        {holes.map((h) => {
          const par = parOf(tee, h.hole)
          const diff = h.strokes === null ? null : h.strokes - par
          const cls = diff === null ? '' : diff < 0 ? 'under' : diff === 0 ? 'level' : diff === 1 ? 'over' : 'over2'
          return (
            <button
              key={h.hole}
              className={`grid-cell ${h.hole === current ? 'grid-on' : ''}`}
              aria-label={`Hole ${h.hole}, par ${par}${h.strokes !== null ? `, ${h.strokes}` : ', no score'}`}
              onClick={() => onPick(h.hole)}
            >
              <span className="grid-hole">{h.hole}</span>
              <span className={`grid-score ${cls}`}>{h.strokes ?? '·'}</span>
            </button>
          )
        })}
        <div className="grid-cell grid-total">
          <span className="grid-hole">{from === 1 ? 'Out' : 'In'}</span>
          <span className="grid-score">{scored.length ? scored.reduce((a, h) => a + h.strokes!, 0) : '–'}</span>
        </div>
      </div>
    )
  }
  return (
    <div className="score-grid" aria-label="Scorecard">
      {half(1)}
      {half(10)}
    </div>
  )
}

// ---------- The printed card, for reference ----------

function CourseCard({ tee, profile }: { tee: TeeCard; profile: Profile }) {
  const u = unitLabel(profile.units)
  const out = frontNine(tee)
  const back = backNine(tee)
  const d = (m: number) => formatDistance(m, profile.units)
  const holeRows = (holes: ScorecardHole[]) =>
    holes.map((h) => (
      <tr key={h.hole}>
        <th scope="row">{h.hole}</th>
        <td>{d(h.metres)}</td>
        <td>{h.par}</td>
        <td className="si">{h.strokeIndex}</td>
      </tr>
    ))
  return (
    <>
      <p className="card-summary">
        <span className="card-total">{d(out.metres + back.metres)}</span> {u}, par {out.par + back.par}. Rating {tee.courseRating}, slope{' '}
        {tee.slope}.
      </p>
      <table className="scorecard">
        <caption className="visually-hidden">{tee.name} tee scorecard</caption>
        <thead>
          <tr>
            <th scope="col">Hole</th>
            <th scope="col">{u === 'm' ? 'Metres' : 'Yards'}</th>
            <th scope="col">Par</th>
            <th scope="col">Index</th>
          </tr>
        </thead>
        <tbody>
          {holeRows(tee.holes.filter((h) => h.hole <= 9))}
          <tr className="subtotal">
            <th scope="row">Out</th>
            <td>{d(out.metres)}</td>
            <td>{out.par}</td>
            <td />
          </tr>
          {holeRows(tee.holes.filter((h) => h.hole >= 10))}
          <tr className="subtotal">
            <th scope="row">In</th>
            <td>{d(back.metres)}</td>
            <td>{back.par}</td>
            <td />
          </tr>
        </tbody>
      </table>
      <p className="field-hint">
        From the club's official scorecard (card {tee.cardNumber}). Distance markers on course measure to the middle of the green:{' '}
        {course.distanceMarkers.map((m) => `${m.colour} ${d(m.toMiddleM)} ${u}`).join(', ')}.
      </p>
    </>
  )
}
