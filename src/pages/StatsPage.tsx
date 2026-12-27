import { useMemo, useState } from 'react'
import type { AppData } from '../types'
import type { Action } from '../state/reducer'
import { teeOf } from '../data/courses/southHead'
import { analyseGaps, gapsNeedingAttention } from '../lib/calculations/gaps'
import { learnDistances } from '../lib/analytics/distances'
import {
  countedRounds,
  holeLines,
  MIN_HOLES_FOR_TREND,
  playedHoles,
  roundLine,
  share,
  signed,
  summarise,
  type Breakdown,
  type RoundLine,
  type Summary,
} from '../lib/analytics/stats'
import { formatToPar } from '../lib/rounds/score'
import { ClubLearningList } from '../components/ClubLearningList'
import { GolfQuestions } from '../components/GolfQuestions'
import { Choice } from '../components/Fields'

interface Props {
  data: AppData
  dispatch: (a: Action) => void
  goToBag: () => void
}

const RECENT = 5
const CHART_ROUNDS = 8

/** How you've been playing, where the shots go, and what your clubs really do. */
export function StatsPage({ data, dispatch, goToBag }: Props) {
  const [span, setSpan] = useState<'recent' | 'all'>('recent')
  const features = useMemo(() => data.courseMaps.find((m) => m.courseId === 'south-head')?.features ?? [], [data.courseMaps])
  const rounds = useMemo(() => countedRounds(data.rounds), [data.rounds])
  const shown = span === 'recent' ? rounds.slice(-RECENT) : rounds
  const summary = summarise(shown.flatMap((r) => playedHoles(r, teeOf)))
  const trend = rounds.map((r) => roundLine(r, teeOf)).filter((l) => l.played >= MIN_HOLES_FOR_TREND)
  const holes = holeLines(rounds, teeOf)
  const learned = useMemo(() => learnDistances(data.rounds, data.bag, features), [data.rounds, data.bag, features])

  return (
    <section className="page" aria-labelledby="stats-title">
      <div className="page-head">
        <div>
          <h1 id="stats-title">Stats</h1>
          <p className="quiet">
            {rounds.length === 0 ? 'Finish a round and your numbers show up here.' : `${rounds.length} finished round${rounds.length === 1 ? '' : 's'}`}
          </p>
        </div>
      </div>

      {rounds.length > RECENT && (
        <Choice
          label="Rounds"
          value={span}
          options={[
            { value: 'recent', label: `Last ${RECENT}` },
            { value: 'all', label: 'All' },
          ]}
          onChange={setSpan}
        />
      )}

      {summary && <Scoring s={summary} />}
      {trend.length >= 2 && <Trend lines={trend.slice(-CHART_ROUNDS)} />}
      {summary?.breakdown && <WhereShotsGo b={summary.breakdown} s={summary} />}

      {holes.length >= 3 && (
        <>
          <h2 className="section-title">Holes that cost you most</h2>
          <table className="club-table" data-testid="worst-holes">
            <thead>
              <tr>
                <th scope="col">Hole</th>
                <th scope="col">Average</th>
                <th scope="col">Best</th>
                <th scope="col">Played</th>
              </tr>
            </thead>
            <tbody>
              {holes.slice(0, 5).map((h) => (
                <tr key={h.hole}>
                  <th scope="row">
                    {h.hole} <span className="quiet">par {h.par}</span>
                  </th>
                  <td>{signed(h.avg)}</td>
                  <td>{h.best}</td>
                  <td>{h.n}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      <h2 className="section-title">What your clubs really do</h2>
      <ClubLearningList clubs={learned} units={data.profile.units} dispatch={dispatch} goToBag={goToBag} />

      <GolfQuestions golf={{ rounds: data.rounds, bag: data.bag, features, units: data.profile.units, teeOf }} />

      <BagData data={data} />
    </section>
  )
}

function Scoring({ s }: { s: Summary }) {
  return (
    <dl className="report-grid" data-testid="scoring">
      <div>
        <dt>Per 18 holes</dt>
        <dd>{signed(s.per18)}</dd>
      </div>
      {s.fairways.of > 0 && (
        <div>
          <dt>Fairways</dt>
          <dd>
            {share(s.fairways)}{' '}
            {s.missLeft + s.missRight > 0 && (
              <small>
                missed {s.missLeft}L {s.missRight}R
              </small>
            )}
          </dd>
        </div>
      )}
      {s.greens.of > 0 && (
        <div>
          <dt>Greens</dt>
          <dd>{share(s.greens)}</dd>
        </div>
      )}
      {s.puttsPerHole !== null && (
        <div>
          <dt>Putts a hole</dt>
          <dd>
            {s.puttsPerHole.toFixed(1)}{' '}
            <small>
              {s.threePutts.hit} three-putt{s.threePutts.hit === 1 ? '' : 's'}
            </small>
          </dd>
        </div>
      )}
      {s.byPar.map((x) => (
        <div key={x.par}>
          <dt>Par {x.par}s</dt>
          <dd>{signed(x.avg)}</dd>
        </div>
      ))}
      {s.birdies > 0 && (
        <div>
          <dt>Birdies</dt>
          <dd>{s.birdies}</dd>
        </div>
      )}
    </dl>
  )
}

/** One bar a round, against par. Every bar carries its number, so nothing depends on reading the height. */
function Trend({ lines }: { lines: RoundLine[] }) {
  const top = Math.max(1, ...lines.map((l) => l.per18))
  const bottom = Math.min(0, ...lines.map((l) => l.per18))
  const range = top - bottom
  const H = 96
  const nine = lines.some((l) => l.played < 18)
  return (
    <>
      <h2 className="section-title">Round by round</h2>
      <ol className="trend" data-testid="trend">
        {lines.map((l) => {
          const n = Math.round(l.per18)
          const day = new Date(l.startedAt).toLocaleDateString('en-NZ', { day: 'numeric', month: 'short' })
          return (
            <li key={l.id} aria-label={`${day}: ${formatToPar(n)}${l.played < 18 ? `, scaled up from ${l.played} holes` : ''}`}>
              <span className="trend-plot" style={{ height: H + 22 }} aria-hidden="true">
                <span className="trend-value" style={{ bottom: ((Math.max(0, l.per18) - bottom) / range) * H }}>
                  {formatToPar(n)}
                  {l.played < 18 && '*'}
                </span>
                <span
                  className={l.per18 < 0 ? 'trend-bar trend-under' : 'trend-bar'}
                  style={{ bottom: ((Math.min(0, l.per18) - bottom) / range) * H, height: Math.max(2, (Math.abs(l.per18) / range) * H) }}
                />
              </span>
              <span className="trend-day" aria-hidden="true">
                {day}
              </span>
            </li>
          )
        })}
      </ol>
      <p className="field-hint">
        Shots against par, newest on the right.{nine && ' * Fewer than 18 holes, scaled up to 18.'}
      </p>
    </>
  )
}

function WhereShotsGo({ b, s }: { b: Breakdown; s: Summary }) {
  const rows = [
    { label: 'Getting to the green', n: b.toGreen, hint: 'Extra shots before you putt' },
    { label: 'Putting', n: b.putting, hint: 'More than two putts a hole' },
    { label: 'Penalties', n: b.penalties, hint: 'Water, OB, unplayable' },
  ].sort((x, y) => y.n - x.n)
  const top = Math.max(0.1, ...rows.map((r) => r.n))
  return (
    <>
      <h2 className="section-title">Where your shots go</h2>
      <ul className="meter-list" data-testid="breakdown">
        {rows.map((r) => (
          <li key={r.label} className="meter">
            <span className="meter-label">
              {r.label}
              <small className="cell-note">{r.hint}</small>
            </span>
            <span className="meter-value">{signed(r.n)}</span>
            <span className="meter-bar" aria-hidden="true">
              <span className="meter-fill" style={{ width: `${Math.max(0, r.n / top) * 100}%` }} />
            </span>
          </li>
        ))}
      </ul>
      <p className="field-hint">Shots against par, per 18 holes{b.holes < s.holes && `, from the ${b.holes} holes with putts entered`}.</p>
      {s.afterFairway && s.afterMiss && s.afterFairway.n >= 5 && s.afterMiss.n >= 5 && (
        <p className="quiet" data-testid="fairway-cost">
          On par 4s and 5s you average {signed(s.afterFairway.avg)} from the fairway and {signed(s.afterMiss.avg)} when you miss it.
        </p>
      )}
    </>
  )
}

/** How complete the bag is, tucked away at the bottom. */
function BagData({ data }: { data: AppData }) {
  const clubs = data.bag.filter((c) => c.category !== 'putter')
  const report = analyseGaps(data.bag)
  const attention = gapsNeedingAttention(report).length
  const rows = [
    { label: 'Confirmed carry', value: clubs.filter((c) => c.carryM !== null).length },
    { label: 'Total distance', value: clubs.filter((c) => c.totalM !== null).length },
    { label: 'Left/right spread', value: clubs.filter((c) => c.spreadLeftM !== null && c.spreadRightM !== null).length },
    { label: 'Usual miss', value: clubs.filter((c) => c.missDirection !== 'unknown').length },
  ]
  return (
    <details className="bag-data">
      <summary>How complete your bag is</summary>
      <dl className="facts">
        {rows.map((r) => (
          <div key={r.label} className="fact-row">
            <dt>{r.label}</dt>
            <dd>
              {r.value} of {clubs.length} clubs
            </dd>
          </div>
        ))}
      </dl>
      <p className="quiet">
        {attention === 0 ? 'No distance gaps need attention.' : `${attention} distance ${attention === 1 ? 'gap needs' : 'gaps need'} attention in My Bag.`}
      </p>
    </details>
  )
}
