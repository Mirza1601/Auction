import SiteHeader, { Icon } from '../components/SiteHeader'
import { label as dayLabel } from '../cards/date'
import React, { useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { useLifetimeStats } from './useLifetimeStats'
import {
  compareValues,
  metric,
  sortStats,
  summarize,
  findPublishedRating,
  formatOvers,
  fmtNum,
} from './lifetime'
import { countLine } from './matches'
import { useSort, download } from './tables'
import { COLUMNS } from './LifetimeStats'
import './stats.css'

const titles = { batting: 'Batting', bowling: 'Bowling', fielding: 'Fielding' }
const labels = {
  matches: 'Matches',
  innings: 'Innings',
  strikeRate: 'Strike rate',
  dismissals: 'Dismissals',
  notOuts: 'Not outs',
  average: 'Average',
  highestScore: 'Highest score',
  boundaryPct: 'Boundary %',
  economy: 'Economy',
  bestFigures: 'Best figures',
  wickets: 'Wickets',
  milestones: 'Scores of 20+',
  hauls: '2-wicket hauls',
  perMatch: 'Per match',
}
const ordinal = (n) =>
  n + (['th', 'st', 'nd', 'rd'][n % 100 >= 11 && n % 100 <= 13 ? 0 : n % 10] || 'th')
function Section({ d, player, other, all, active }) {
  const sort = useSort(d + 'Compare', { key: 'original', dir: 'asc' }, ['label', 'first', 'second'])
  const columns = [
    ['label', 'Stat'],
    ['first', player.name],
    ...(other ? [['second', other.name]] : []),
  ]
  const [filter, search] = useState('')
  const rows = COLUMNS[d].slice(1).map((c, i) => {
    const k = c.key,
      lower =
        (d === 'bowling' && (c.rate || k === 'runs')) || (d === 'batting' && k === 'dismissals')
    const eligible = (p) => !c.rate || !p[d].lowSample
    const ranked = sortStats(
      all.filter((p) => eligible(p) && metric(p, d, k) != null),
      d,
      k,
      lower ? 'asc' : 'desc',
    )
    const cell = (p) => {
      const value = metric(p, d, k)
      const label = c.fmt ? c.fmt(p) : value
      const position = ranked.findIndex(
        (q) =>
          metric(q, d, k) === value && (k !== 'bestFigures' || p[d].bestRuns === q[d].bestRuns),
      )
      return {
        value,
        label,
        rank: !eligible(p)
          ? 'Low sample'
          : position < 0
            ? ''
            : ordinal(position + 1) + ' of ' + ranked.length,
        low: !eligible(p),
        runs: k === 'bestFigures' ? p[d].bestRuns : null,
      }
    }
    const first = cell(player),
      second = other && cell(other)
    const better =
      other && first.value != null && second.value != null && !first.low && !second.low
        ? compareValues(first.value, second.value, lower ? 'asc' : 'desc') ||
          compareValues(first.runs, second.runs, 'asc')
        : 0
    return {
      label: labels[k] || (d === 'bowling' && k === 'balls' ? 'Overs' : c.label),
      first,
      second,
      better,
      i,
    }
  })
  if (sort.key !== 'original')
    rows.sort((a, b) => {
      if (sort.key === 'label') return compareValues(a.label, b.label, sort.dir)
      const x = a[sort.key],
        y = b[sort.key]
      if (!x || !y) return 0
      return (
        (x.value != null && y.value != null && Number(x.low) - Number(y.low)) ||
        compareValues(x.value, y.value, sort.dir) ||
        a.i - b.i
      )
    })
  return (
    <section className={'player-section ' + (active ? 'selected' : '')}>
      <h2>{titles[d]}</h2>
      {other && (
        <input
          aria-label={'Search ' + d + ' comparisons'}
          placeholder="Search stats or players"
          value={filter}
          onChange={(e) => search(e.target.value)}
        />
      )}
      <div className="ls-table-wrap">
        <table className="ls-table">
          <thead>
            <tr>
              {columns.map(([k, label]) => (
                <th key={k} aria-sort={sort.aria(k)}>
                  <button className="ls-sort" onClick={() => sort.choose(k, k === 'label')}>
                    {label}
                    {sort.arrow(k)}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows
              .filter(
                (r) =>
                  !other ||
                  [r.label, player.name, other.name].some((v) =>
                    v.toLowerCase().includes(filter.toLowerCase()),
                  ),
              )
              .map((r, i) => (
                <tr key={r.label}>
                  <td className="left">
                    <small>{i + 1}</small> {r.label}
                  </td>
                  {columns.slice(1).map(([k], j) => (
                    <td
                      key={k}
                      className={j ? (r.better > 0 ? 'wins' : '') : r.better < 0 ? 'wins' : ''}
                    >
                      {r[k].label}
                      <small>{r[k].rank}</small>
                    </td>
                  ))}
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
const logCols = {
  matchNumber: 'Match',
  teams: 'Teams',
  result: 'Result',
  runs: 'Runs',
  faced: 'Balls',
  sr: 'SR',
  out: 'How out',
  bowled: 'Overs',
  conceded: 'Conceded',
  wickets: 'Wickets',
  economy: 'Economy',
  catches: 'Catches',
  runOuts: 'Run-outs',
  stumpings: 'Stumpings',
}
function logEntry(l) {
  const t = countLine(l)
  return {
    ...l,
    ...t,
    teams: l.teamA + ' vs ' + l.teamB,
    runs: t.innings ? t.runs : null,
    faced: t.innings ? t.faced : null,
    sr: t.faced ? (t.runs * 100) / t.faced : null,
    out: l.batting.map((x) => x.dismissalType.replaceAll('_', ' ')).join(', ') || null,
    bowled: l.bowling.length ? t.bowled : null,
    conceded: l.bowling.length ? t.conceded : null,
    wickets: l.bowling.length ? t.wickets : null,
    economy: t.bowled ? (t.conceded * 6) / t.bowled : null,
  }
}
function show(l, k) {
  if (l[k] == null) return '—'
  if (k === 'matchNumber') return 'Match ' + l[k] + (l.playedOn ? ' · ' + dayLabel(l.playedOn) : '')
  if (k === 'bowled') return formatOvers(l[k])
  if (['sr', 'economy'].includes(k)) return fmtNum(l[k])
  return l[k]
}
function Scorecard({ totals, line, players, close }) {
  const lines = players.flatMap((p) =>
    p.log.filter((l) => l.matchNumber === line.matchNumber).map((l) => ({ ...l, name: p.name })),
  )
  return (
    <div className="score-overlay" onClick={close}>
      <article role="dialog" aria-label="Scorecard" onClick={(e) => e.stopPropagation()}>
        <button className="ls-refresh" autoFocus onClick={close}>
          Close
        </button>
        <h2>{line.teams}</h2>
        <p>{line.result}</p>
        {(totals?.length ? totals.map((t) => t.team) : [line.teamA, line.teamB]).map((team, i) => (
          <section key={i}>
            <h3>{team} · Batting</h3>
            {totals?.[i] && (
              <p>
                {totals[i].runs}/{totals[i].wickets} ({totals[i].overs} overs) &middot;{' '}
                {totals[i].extras} extras
              </p>
            )}
            {lines.flatMap((l) =>
              l.batting
                .filter((x) => x.side === i)
                .map((x, j) => (
                  <p key={l.name + j}>
                    {l.name} · {x.runs}
                    {x.notOut ? '*' : ''} ({x.balls}) · {x.fours} fours · {x.sixes} sixes ·{' '}
                    {x.dismissalType.replaceAll('_', ' ')}
                  </p>
                )),
            )}
            <h3>Opposition bowling</h3>
            {lines.flatMap((l) =>
              l.bowling
                .filter((x) => x.side !== i)
                .map((x, j) => (
                  <p key={l.name + j}>
                    {l.name} · {x.overs} overs · {x.wickets}/{x.runs}
                  </p>
                )),
            )}
          </section>
        ))}
        <h3>Fielding · catches / run-outs / stumpings</h3>
        {lines
          .filter((l) => Object.values(l.fielding).some(Boolean))
          .map((l) => (
            <p key={l.name}>
              {l.name} · {l.fielding.catches} / {l.fielding.runOuts} / {l.fielding.stumpings}
            </p>
          ))}
      </article>
    </div>
  )
}
function Log({ p, players, scorecards }) {
  const [params, setParams] = useSearchParams()
  const active = p.log.find((l) => l.matchNumber === Number(params.get('match')))
  const open = active ? logEntry(active) : null
  const setOpen = (l) =>
    setParams(
      (prev) => {
        if (l) prev.set('match', l.matchNumber)
        else prev.delete('match')
        return prev
      },
      { replace: !l },
    )
  const [search, setSearch] = useState('')
  const sort = useSort('log', { key: 'matchNumber', dir: 'asc' }, Object.keys(logCols))
  const rows = p.log
    .map((l, sequence) => ({ ...logEntry(l), sequence }))
    .sort((a, b) =>
      sort.key === 'matchNumber'
        ? (a.sequence - b.sequence) * (sort.dir === 'asc' ? 1 : -1)
        : compareValues(a[sort.key], b[sort.key], sort.dir) || a.matchNumber - b.matchNumber,
    )
  const keys = Object.keys(logCols)
  return (
    <section>
      <h2>Match log</h2>
      {p.log.some((l) => !l.playedOn) && (
        <p>Matches follow the saved scorecard order where dates are unavailable.</p>
      )}
      <div className="player-tools">
        <input
          placeholder="Search player or team"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <button
          className="ls-refresh"
          onClick={() =>
            download(p.name + '-matches', [
              Object.values(logCols),
              ...rows.map((l) => keys.map((k) => show(l, k))),
            ])
          }
        >
          Download CSV
        </button>
      </div>
      <div className="ls-table-wrap">
        <table className="ls-table">
          <thead>
            <tr>
              {keys.map((k) => (
                <th key={k} aria-sort={sort.aria(k)}>
                  <button
                    className="ls-sort"
                    onClick={() => sort.choose(k, ['teams', 'result', 'out'].includes(k))}
                  >
                    {logCols[k]}
                    {sort.arrow(k)}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows
              .filter((l) => (p.name + ' ' + l.teams).toLowerCase().includes(search.toLowerCase()))
              .map((l, i) => (
                <tr key={l.matchNumber} onClick={() => setOpen(l)}>
                  {keys.map((k) => (
                    <td key={k}>
                      {k === 'matchNumber' ? (
                        <button className="ls-name-btn" onClick={() => setOpen(l)}>
                          {i + 1} · {show(l, k)}
                        </button>
                      ) : (
                        show(l, k)
                      )}
                    </td>
                  ))}
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      {open && (
        <Scorecard
          totals={scorecards?.filter((x) => x.matchNumber === open.matchNumber)}
          line={open}
          players={players}
          close={() => setOpen(null)}
        />
      )}
    </section>
  )
}
function Chart({ title, series, k }) {
  const max = Math.max(1, ...series.map((x) => x[k]))
  return (
    <section>
      <h3>{title}</h3>
      <div className="player-bars">
        {series.map((x, i) => (
          <div key={i} title={x.label + ' · ' + x[k]}>
            {x[k]}
            <i style={{ height: 2 + (68 * x[k]) / max }} />
            <small>{x.label}</small>
          </div>
        ))}
      </div>
    </section>
  )
}
export default function Players() {
  const { id } = useParams(),
    { stats, loading, error } = useLifetimeStats(),
    state = { market: { publication: stats.publication } }
  const [params, set] = useSearchParams(),
    [search, query] = useState(''),
    [tab, choose] = useState('batting')
  const n = [5, 10].includes(+params.get('last')) ? +params.get('last') : 0
  const all = stats.players.map((p) =>
    n ? summarize({ ...p, log: p.log.slice(-n) }, stats.settings) : p,
  )
  const p = all.find((x) => x.id === id),
    other = all.find((x) => x.id === params.get('compare') && x !== p)
  const rating = state?.market?.publication?.status === 'published' && findPublishedRating(state, p)
  const change = (k, v) =>
    set((prev) => {
      if (v) prev.set(k, v)
      else prev.delete(k)
      return prev
    })
  return (
    <div className="ls-page">
      <SiteHeader />
      <main id="content" className="ls-main players">
        {id ? (
          <Link className="players-back" to="/players">
            <Icon name="back" />
            All players
          </Link>
        ) : (
          <h1>Players</h1>
        )}
        <label className="directory-search">
          <Icon name="search" />
          <input
            type="search"
            placeholder="Find a player"
            aria-label="Find a player"
            value={search}
            onChange={(e) => query(e.target.value)}
          />
        </label>
        {error && <p role="alert">{error}</p>}
        {(!id || search) && (
          <div className="player-list">
            {all
              .filter((x) => x.name.toLowerCase().includes(search.trim().toLowerCase()))
              .map((x) => (
                <Link
                  key={x.id}
                  onClick={() => query('')}
                  to={'/players/' + encodeURIComponent(x.id)}
                >
                  <span className="monogram" aria-hidden="true">
                    {x.name.trim().slice(0, 1).toUpperCase()}
                  </span>
                  <span>
                    {x.name}
                    <small>
                      {x.matches} {x.matches === 1 ? 'match' : 'matches'}
                    </small>
                  </span>
                  <Icon name="chevron" size={16} />
                </Link>
              ))}
            {!loading &&
              !error &&
              !all.some((x) => x.name.toLowerCase().includes(search.trim().toLowerCase())) && (
                <p role="status">{search ? 'No matching players.' : 'No players available.'}</p>
              )}
          </div>
        )}
        {id && !p && <p>{loading ? 'Loading…' : 'Player unavailable'}</p>}
        {p && (
          <>
            <header className="profile-head">
              <small>PLAYER PROFILE · {p.matches} MATCHES</small>
              <h1>{p.name}</h1>
              {rating && rating.overall != null && (
                <b>
                  {[(rating.overall / 20).toFixed(1) + ' / 5', ...(rating.tags || [])].join(
                    ' \u00b7 ',
                  )}
                </b>
              )}
              {rating && rating.overall == null && p.matches < 8 && (
                <small>Unranked until 8 matches</small>
              )}
              {rating && (
                <div className="discipline-links">
                  {Object.entries({ bat: 'BAT', bowl: 'BOWL', field: 'FLD', ar: 'AR' }).map(
                    ([k, label]) => (
                      <Link key={k} to={'/leaderboard?tab=' + k}>
                        {label} {rating[k] == null ? '—' : (rating[k] / 20).toFixed(2)}
                      </Link>
                    ),
                  )}
                </div>
              )}
              <div className="player-tools">
                {p.log.some((l) => !l.playedOn) && (
                  <small>Undated matches come last in match number order.</small>
                )}
                <select
                  aria-label="Match range"
                  value={n}
                  onChange={(e) => change('last', e.target.value)}
                >
                  <option value="0">All matches</option>
                  <option value="5">Last 5</option>
                  <option value="10">Last 10</option>
                </select>
                <select
                  aria-label="Compare player"
                  value={other?.id || ''}
                  onChange={(e) => change('compare', e.target.value)}
                >
                  <option value="">Compare with…</option>
                  {all
                    .filter((x) => x !== p)
                    .map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.name}
                      </option>
                    ))}
                </select>
              </div>
            </header>
            {!p.matches ? (
              <p>No matches yet</p>
            ) : (
              <>
                <section className="player-tiles">
                  {Object.entries({
                    Matches: p.matches,
                    Runs: p.batting.runs,
                    Wickets: p.bowling.wickets,
                    Catches: p.fielding.catches,
                    'Highest score': p.batting.highestLabel,
                    'Best figures': p.bowling.bestFigures,
                  }).map(([k, v]) => (
                    <div key={k}>
                      <small>{k}</small>
                      <strong>{v}</strong>
                    </div>
                  ))}
                </section>
                <div className="ls-tabs player-tabs">
                  {Object.entries(titles).map(([k, t]) => (
                    <button key={k} className={tab === k ? 'active' : ''} onClick={() => choose(k)}>
                      {t}
                    </button>
                  ))}
                </div>
                <div className="player-grid">
                  {Object.keys(titles).map((d) => (
                    <Section key={d} d={d} player={p} other={other} all={all} active={tab === d} />
                  ))}
                </div>
                <Chart title="Runs per innings" series={p.runsSeries} k="runs" />
                <Chart title="Wickets per match" series={p.wicketsSeries} k="wickets" />
                <Log key={p.id + n} p={p} players={stats.players} scorecards={stats.scorecards} />
              </>
            )}
          </>
        )}
      </main>
    </div>
  )
}
