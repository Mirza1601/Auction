import { useLifetimeStats } from '../stats/useLifetimeStats'
import { useSort } from '../stats/tables'
import { compareValues } from '../stats/lifetime'
import { PlayerCard, Publish } from './Published.jsx'
import { cr, pricingDefaults, profileId, tags } from './pricing.js'
import React, { useState } from 'react'
import { defaults, skills, labels, stars, change, arrow, ratingCSV } from './engine.js'
import { measure } from './health.js'
import './ratings.css'

const descriptions = {
  min_lakh: 'Minimum price (lakh)',
  max_lakh: 'Maximum price (lakh)',
  step_lakh: 'Price step (lakh)',
  rating_lo: 'Minimum rating anchor',
  rating_hi: 'Maximum rating anchor',
  silver: 'Silver from',
  gold: 'Gold from',
  special: 'Special from',
  ball_tolerance: 'Allowed batter ball gap',
  neutral: 'Neutral prior',
  floor: 'Participation floor',
  six_factor: 'Six multiplier',
  blend_power: 'Skill blend power',
  blend_weight: 'Batting and bowling share',
  field_weight: 'Fielding share',
  impact_weight: 'Impact share',
  skill_weight: 'Skill share',
  quality_center: 'Neutral quality rating',
  quality_slope: 'Quality slope',
  q_min: 'Minimum multiplier',
  q_max: 'Maximum multiplier',
  wicket_value: 'Wicket',
  catch_value: 'Catch',
  runout_value: 'Run-out',
  stumping_value: 'Stumping',
  dismissal_cost: 'Dismissal cost',
  win_factor: 'Win factor',
  hero_bonus: 'Hero bonus',
  tie_margin: 'Tie-break margin',
  median_low: 'Median minimum',
  median_high: 'Median maximum',
  elite_rating: 'Elite threshold',
  elite_share: 'Maximum elite fraction',
  correlation_limit: 'Maximum correlation (exclusive)',
  coverage_gap: 'Minimum median gap',
  bucket_width: 'Histogram width',
}
const groups = [
  ['Base prices and card colours', Object.keys(pricingDefaults)],
  ['Participation', ['floor', 'neutral', 'six_factor', 'ball_tolerance']],
  ...Object.entries(skills).map(([k, v]) => [
    v.name + ' · ' + (k === 'field' ? 'matches' : 'balls'),
    ['min_' + k, 'cap_' + k, 'k_' + k, 'full_' + k, ...v.parts],
  ]),
  ['Skill blend', ['blend_power', 'blend_weight', 'field_weight']],
  [
    'Match impact',
    ['min_impact', 'cap_impact', 'k_impact', 'quality_center', 'quality_slope', 'q_min', 'q_max'],
  ],
  [
    'Event values in runs',
    [
      'wicket_value',
      'catch_value',
      'runout_value',
      'stumping_value',
      'dismissal_cost',
      'win_factor',
      'hero_bonus',
    ],
  ],
  ['Overall and ranking', ['impact_weight', 'skill_weight', 'tie_margin']],
  [
    'Health checks',
    [
      'median_low',
      'median_high',
      'elite_rating',
      'elite_share',
      'correlation_limit',
      'coverage_gap',
      'bucket_width',
    ],
  ],
]
const settingName = (k) =>
  descriptions[k] ||
  labels[k] ||
  {
    min: 'Pool minimum',
    cap: 'Weight cap',
    k: 'Prior strength K',
    full: 'Exposure for neutral prior',
  }[k.split('_')[0]]
function number(value) {
  return value === '' ? null : Number(value)
}
export function Settings({ draft }) {
  const [values, setValues] = useState(draft.settings)
  const [message, setMessage] = useState('')
  function save(e) {
    e.preventDefault()
    try {
      draft.saveConfig({ settings: values, profiles: draft.profiles })
      setMessage('Saved locally. Changes apply to draft ratings.')
    } catch (e) {
      setMessage(e.message)
    }
  }
  return (
    <form className="rating-view" onSubmit={save}>
      <h1>Rating settings</h1>
      <p>
        V2 uses fixed performance benchmarks. Changes create a new local draft. Earlier snapshots
        keep their settings.
      </p>
      {groups
        .filter(([title]) =>
          ['Base prices and card colours', 'Health checks', 'Event values in runs'].includes(title),
        )
        .map(([title, keys]) => (
          <article key={title}>
            <h3>{title}</h3>
            <div className="rating-inputs">
              {keys
                .filter((k) => k !== 'win_factor')
                .map((k) => (
                  <label key={k}>
                    {settingName(k)}
                    <input
                      type="number"
                      required
                      min="0"
                      step="any"
                      value={values[k] ?? ''}
                      onChange={(e) => {
                        setValues({ ...values, [k]: number(e.target.value) })
                        setMessage('')
                      }}
                    />
                    <small>Default {defaults[k]}</small>
                  </label>
                ))}
            </div>
          </article>
        ))}
      <button type="submit">Save settings</button>
      <button
        type="button"
        onClick={() => {
          setValues(defaults)
          setMessage('Review and save to restore defaults.')
        }}
      >
        Restore defaults
      </button>
      <p role="status">{message}</p>
    </form>
  )
}
function Tags({ p }) {
  return (
    <span className="rating-tags">
      <em>{p.coverage}</em>
      {p.pureBatter && <em>Pure batter</em>}
      {p.provisional && <em>Provisional</em>}
      {p.manual && <em>Manual</em>}
      {p.priceOverride && <em>Override</em>}
      {p.overall == null && <em>Unranked</em>}
    </span>
  )
}
function Detail({ p, draft, close }) {
  const [values, setValues] = useState(draft.profiles[p.id] || {})
  const [pureBatter, setPureBatter] = useState(!!p.pureBatter)
  const [message, setMessage] = useState('')
  const s = draft.run.settings,
    t = p.counts
  const games = draft.history.get(p.id) || []
  function save(e) {
    e.preventDefault()
    try {
      draft.saveConfig(
        { settings: draft.settings, profiles: { ...draft.profiles, [p.id]: values } },
        { id: p.id, pureBatter },
      )
      setMessage('Player settings saved locally.')
    } catch (e) {
      setMessage(e.message)
    }
  }
  return (
    <div className="rating-view">
      <button onClick={close}>← All ratings</button>
      <h1>
        {p.name} · {stars(p.overall)}
      </h1>
      <Tags p={p} />
      <p>
        {t.matches} matches · {t.runs} runs off {t.faced} · {t.innings} batting turns · {t.outs}{' '}
        dismissals · {t.fours} fours · {t.sixes} sixes
      </p>
      <p>
        {t.bowled} balls bowled · {t.conceded} conceded · {t.wickets} wickets · {t.catches} catches
        · {t.runOuts} run-outs · {t.stumpings} stumpings
      </p>
      {p.engine === 'V2' ? (
        <article>
          <h3>V2 ratings</h3>
          {p.qualified === false && <p>Unranked until 8 matches.</p>}
          <p>
            BAT {stars(p.bat)} / BOWL {stars(p.bowl)} / FLD {stars(p.field)} / AR {stars(p.ar)}
          </p>
          <p>
            Best discipline {stars(p.skill)} + fielding {p.fieldBonus.toFixed(2)}. Versatility
            premium {(100 * p.premium).toFixed(1)}% before price rounding.
          </p>
          <p>
            Lifetime 80% and last five appearances 20%. All-rounder requires five batting
            appearances and 30 balls bowled.
          </p>
        </article>
      ) : (
        <>
          <article>
            <h3>
              Impact {stars(p.impact)} · Skill {stars(p.skill)} · {p.heroes} hero awards
            </h3>
            <p>
              Batting {fmt(p.batImpact)} · Bowling {fmt(p.bowlImpact)} · Fielding{' '}
              {fmt(p.fieldImpact)}
            </p>
            <p>
              Adjusted total {fmt(p.total)} · Per match {fmt(p.average)} · Percentile{' '}
              {fmt(p.impactPercentile)} · Prior {fmt(p.impactPrior)}
            </p>
            <p>
              Batting and bowling blend {stars(p.skillBB)} · Batting{' '}
              {(p.batWeight * 100).toFixed(1)}% · Bowling {(p.bowlWeight * 100).toFixed(1)}%
            </p>
            <p>
              {p.pureBatter
                ? 'Batting and fielding count. Bowling is excluded from skill and match impact.'
                : 'Unrated skills still count at their displayed scores.'}
            </p>
          </article>
          <div className="skill-columns">
            {Object.entries(skills).map(([key, skill]) => {
              if (key === 'bowl' && p.pureBatter)
                return (
                  <article key={key}>
                    <h3>Bowling excluded</h3>
                    <p>Recorded figures are preserved.</p>
                  </article>
                )
              const exposure = t[skill.exposure],
                k = s['k_' + key],
                prior = p.priors[key]
              return (
                <article key={key}>
                  <h3>
                    {skill.name} · {stars(p[key])} {p.unrated.includes(key) && '· Unrated'}
                  </h3>
                  <p>
                    {exposure} {key === 'field' ? 'matches' : 'balls'} · K {k}
                  </p>
                  {p[key] == null ? (
                    <p>Requires {s['min_' + key]} balls or a scouting prior.</p>
                  ) : (
                    <>
                      <p>
                        {p.skillProvisional.includes(key) ? 'Provisional · ' : ''}
                        {((100 * exposure) / (exposure + k)).toFixed(0)}% data · prior{' '}
                        {prior.toFixed(1)}
                      </p>
                      {skill.parts.map((name) => {
                        const a = p.parts[name]
                        return (
                          <div key={name} className="sub-score">
                            <b>
                              {labels[name]} · {stars(a.score)}
                            </b>
                            <progress max="100" value={a.score} />
                            <small>
                              Rate {a.rate?.toFixed(3) ?? '—'} ·{' '}
                              {a.percentile == null
                                ? 'Prior only'
                                : 'Percentile ' + a.percentile.toFixed(1)}{' '}
                              · Pool {a.pool}
                            </small>
                            <small>
                              Before shrinkage {a.data === null ? '—' : stars(a.data)} · Weight{' '}
                              {+(100 * s[name]).toFixed(2)}%
                            </small>
                          </div>
                        )
                      })}
                    </>
                  )}
                </article>
              )
            })}
          </div>
        </>
      )}
      <article>
        <h3>Player settings · Base price {cr(p.basePriceLakh)}</h3>
        <p>
          V2 uses a neutral 2.5 for missing assessments. A manual override replaces only the
          overall. Calculated overall {stars(p.computed)}.
        </p>
        <form onSubmit={save}>
          <label>
            <input
              type="checkbox"
              checked={pureBatter}
              onChange={(e) => {
                setPureBatter(e.target.checked)
                setMessage('')
              }}
            />
            Pure batter (exclude bowling, keep fielding)
          </label>
          <div className="rating-inputs">
            <label>
              Price override (lakh)
              <input
                type="number"
                min="0"
                step={pricingDefaults.step_lakh}
                placeholder="Automatic"
                value={values.priceLakh ?? ''}
                onChange={(e) => {
                  setValues({ ...values, priceLakh: number(e.target.value) })
                  setMessage('')
                }}
              />
            </label>
            {['bat', 'bowl', 'field', 'overall'].map((k) => (
              <label key={k}>
                {k === 'overall'
                  ? 'Overall override'
                  : k === 'field'
                    ? 'Fielding assessment (0-5)'
                    : skills[k].name + ' prior'}
                <input
                  type="number"
                  min="0"
                  max="5"
                  step="any"
                  placeholder="Unset"
                  disabled={pureBatter && k === 'bowl'}
                  value={values[k] ?? ''}
                  onChange={(e) => {
                    setValues({ ...values, [k]: number(e.target.value) })
                    setMessage('')
                  }}
                />
              </label>
            ))}
          </div>
          <button disabled={!draft.active}>Save player settings</button>
          <p role="status">{message}</p>
        </form>
      </article>

      <h3>Match history</h3>
      <div className="rating-scroll">
        <table>
          <thead>
            <tr>
              {[
                'Opponent',
                'Bat',
                'Bowl',
                'Field',
                'Win factor',
                'Hero bonus',
                'Total',
                'Opp. bowl q',
                'Opp. bat q',
              ].map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {games.map((g) => (
              <tr key={g.hash}>
                <td>
                  {g.teams.length > 1
                    ? 'Both sides · ' + g.opponents.join(' / ')
                    : g.opponents.join(' / ')}
                  <small>{g.file}</small>
                </td>
                {[
                  'batImpact',
                  'bowlImpact',
                  'fieldImpact',
                  'resultFactor',
                  'heroBonus',
                  'total',
                  'oppBowlQuality',
                  'oppBatQuality',
                ].map((k) => (
                  <td key={k}>
                    {fmt(g[k])}
                    {k.startsWith('opp') &&
                      g.teams.length > 1 &&
                      g.oppositionByInnings
                        ?.filter(
                          (v) => k === (v.against === 'bowl' ? 'oppBowlQuality' : 'oppBatQuality'),
                        )
                        .map((v) => (
                          <small key={v.innings}>
                            Innings {v.innings} · {fmt(v.quality)}
                          </small>
                        ))}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h3>Wicket log</h3>
      <div className="rating-scroll">
        <table>
          <thead>
            <tr>
              {['Batter dismissed', 'Credit', 'BAT', 'Multiplier', 'Impact'].map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {draft.run.events
              .filter((e) => e.playerId === p.id)
              .map((e) => (
                <tr key={[e.hash, e.innings, e.position, e.event].join('/')}>
                  <td>
                    {e.batter}
                    <small>
                      {e.file} · Innings {e.innings}
                    </small>
                  </td>
                  <td>
                    {e.event} · {e.dismissal}
                  </td>
                  <td>{stars(e.batRating)}</td>
                  <td>{e.multiplier.toFixed(3)}</td>
                  <td>{fmt(e.earned)}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      {!draft.run.events.some((e) => e.playerId === p.id) && <p>No credited events in this run.</p>}
    </div>
  )
}
const fmt = (x) => (x == null ? '—' : x.toFixed(2))
function Health({ data }) {
  const max = Math.max(1, ...data.histogram.map((b) => b.count))
  return (
    <div className="diagnostics">
      <article>
        <h3>Health checks · ranked players</h3>
        {data.checks.map((c) => (
          <p key={c.label} className={c.pass ? 'resolution' : 'warn'}>
            <b>
              {c.pass ? 'PASS' : 'WARN'} · {measure(c)}
            </b>{' '}
            {c.label} · target {c.target}
          </p>
        ))}
        <p>
          Complete median {fmt(data.complete)} · Other median {fmt(data.other)}
        </p>
      </article>
      <article>
        <h3>Overall distribution</h3>
        <div className="distribution">
          {data.histogram.map((b, i) => (
            <div key={i} title={fmt(b.low) + ' to ' + fmt(b.high)}>
              <b>{b.count}</b>
              <i style={{ height: (80 * b.count) / max + 'px' }} />
              <small>{Number(b.low.toFixed(2))}</small>
            </div>
          ))}
        </div>
        <p>
          All profiles ·{' '}
          {Object.entries(data.coverage)
            .map(([k, v]) => k + ' ' + v)
            .join(' · ')}
        </p>
      </article>
    </div>
  )
}
function download(rows) {
  const url = URL.createObjectURL(new Blob([ratingCSV(rows)], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = 'draft-ratings.csv'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}
function PublishedRatings({ state, publication }) {
  const [query, setQuery] = useState('')
  const [poolOnly, setPoolOnly] = useState(false)
  const pool = new Map(state.playerPool.map((p) => [profileId(p), p]))
  const { stats } = useLifetimeStats()
  const [empty, showEmpty] = useState(false)
  const counts = new Map(stats.players.map((p) => [p.id, p.matches]))
  const keys = ['name', 'overall', 'bat', 'bowl', 'field', 'ar', 'basePriceLakh', 'status']
  const order = useSort('published', { key: 'overall', dir: 'desc' }, keys)
  const status = (c) =>
    [pool.has(c.id) ? 'In auction' : 'Outside pool', tags(c)].filter(Boolean).join(' / ')
  const value = (c) =>
    order.key === 'status'
      ? status(c)
      : c.unrated.includes(order.key) || (order.key === 'bowl' && c.pureBatter)
        ? null
        : c[order.key]
  const cards = publication.cards
  const ranks = new Map(cards.filter((c) => c.overall != null).map((c, i) => [c.id, i + 1]))
  const matches = cards
    .filter(
      (c) =>
        (!poolOnly || pool.has(c.id)) && c.name.toLowerCase().includes(query.trim().toLowerCase()),
    )
    .filter((c) => empty || counts.get(c.id) !== 0)
    .sort((a, b) => compareValues(value(a), value(b), order.dir) || a.name.localeCompare(b.name))
  return (
    <div className="rating-view">
      <h1>
        Ratings <small>Published</small>
      </h1>
      <p>
        {cards.length} cards · {cards.filter((c) => c.overall != null).length} ranked ·{' '}
        {cards.filter((c) => pool.has(c.id)).length} in this auction
      </p>
      <p>
        Prices frozen on {new Date(publication.publishedAt).toLocaleString()}. Captain Setup uses
        these ratings.
      </p>
      <div className="identity-controls">
        <input
          type="search"
          aria-label="Search published ratings"
          placeholder="Find player"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <label>
          <input
            type="checkbox"
            checked={poolOnly}
            onChange={(e) => setPoolOnly(e.target.checked)}
          />{' '}
          Current pool only
        </label>
        <label>
          <input type="checkbox" checked={empty} onChange={(e) => showEmpty(e.target.checked)} />
          Show players with no matches
        </label>
      </div>
      <div className="rating-scroll">
        <table>
          <thead>
            <tr>
              {['Player', 'Overall', 'BAT', 'BOW', 'FLD', 'AR', 'Base price', 'Status'].map(
                (h, i) => (
                  <th key={h} aria-sort={order.aria(keys[i])}>
                    <button onClick={() => order.choose(keys[i], i === 0 || i === 7)}>
                      {i === 0 ? '# ' : ''}
                      {h}
                      {order.arrow(keys[i])}
                    </button>
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {matches.map((c) => (
              <tr key={c.id}>
                <td>
                  <b>
                    {c.overall == null ? '\u2014' : ranks.get(c.id)} {c.name}
                  </b>
                  <details>
                    <summary>View card</summary>
                    <PlayerCard state={state} player={pool.get(c.id) ?? c} />
                  </details>
                </td>
                <td className="overall">{stars(c.overall)}</td>
                {['bat', 'bowl', 'field', 'ar'].map((key) => (
                  <td key={key}>
                    {key === 'bowl' && c.pureBatter
                      ? 'Excluded'
                      : c.unrated.includes(key)
                        ? '— Unrated'
                        : stars(c[key])}
                  </td>
                ))}
                <td>{cr(c.basePriceLakh)}</td>
                <td>
                  {[pool.has(c.id) ? 'In auction' : 'Outside pool', tags(c)]
                    .filter(Boolean)
                    .join(' · ')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!matches.length && <p>No matching players.</p>}
    </div>
  )
}

export function Ratings({ draft, state, setState }) {
  const [view, setView] = useState(null)
  const pin = state.market?.publication
  if (pin?.status !== 'published' || pin.id !== state.market.runId)
    return <DraftRatings draft={draft} state={state} setState={setState} />
  const local = draft.run && (view ? view === 'local' : draft.active)
  return (
    <>
      {draft.run && (
        <button onClick={() => setView(local ? 'published' : 'local')}>
          {local ? 'View published ratings' : 'View local draft'}
        </button>
      )}
      {local ? (
        <DraftRatings draft={draft} state={state} setState={setState} />
      ) : (
        <PublishedRatings state={state} publication={pin} />
      )}
    </>
  )
}
function DraftRatings({ draft, state, setState }) {
  const [id, setId] = useState('')
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('All')
  const keys = [
    'name',
    'matches',
    'bat',
    'bowl',
    'field',
    'ar',
    'impact',
    'skill',
    'prevOverall',
    'overall',
    'change',
    'basePriceLakh',
    'coverage',
  ]
  const order = useSort('ratings', { key: 'rank', dir: 'asc' }, [...keys, 'rank'])
  const sort = order.key
  const [empty, setEmpty] = useState(false)
  const [compare, setCompare] = useState('')
  const { run, runs } = draft
  if (!run)
    return (
      <>
        <h1>Ratings</h1>
        <p>
          Load the committed CSV and names backup to calculate impact. {runs.length} earlier runs
          retained.
        </p>
      </>
    )
  const player = run.ratings.find((p) => p.id === id)
  if (player) return <Detail key={id} p={player} draft={draft} close={() => setId('')} />
  const filters = {
    All: () => true,
    ...Object.fromEntries(
      Object.keys(run.health.coverage).map((k) => [k, (p) => p.coverage === k]),
    ),
    Provisional: (p) => p.provisional,
    Manual: (p) => p.manual,
    Override: (p) => p.priceOverride,
    Unranked: (p) => p.rank == null,
  }
  const val = (p) =>
    sort === 'matches' ? p.counts.matches : sort === 'change' ? change(p) : p[sort]
  // IndexedDB keys are independent of the snapshot format used by legacy runs.
  const old = compare ? runs[runs.length - Number(compare)] : null
  const reference = new Map(old?.ratings.map((p) => [p.id, p]))
  const rows = run.ratings
    .map((p) =>
      old
        ? {
            ...p,
            prevOverall: reference.get(p.id)?.overall ?? null,
            prevRank: reference.get(p.id)?.rank ?? null,
          }
        : p,
    )
    .filter((p) => filters[filter](p) && p.name.toLowerCase().includes(search.trim().toLowerCase()))
    .filter((p) => empty || p.counts.matches > 0)
    .sort((a, b) => compareValues(val(a), val(b), order.dir) || a.name.localeCompare(b.name))
  return (
    <div className="rating-view">
      <h1>
        Ratings <small>Draft only</small>
      </h1>
      <p>
        {run.included.length} matches · {run.ratings.filter((p) => p.rank).length} ranked ·{' '}
        {new Date(run.createdAt).toLocaleString()}
      </p>
      {!draft.active && (
        <p className="warn">Previous local draft. Load the committed CSV to recalculate or edit.</p>
      )}
      <Publish run={run} active={draft.active} state={state} setState={setState} />
      <Health data={run.health} />
      <div className="identity-controls">
        <input
          type="search"
          placeholder="Find player"
          aria-label="Find player"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select
          aria-label="Filter ratings"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          {Object.keys(filters).map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
        <label>
          <input type="checkbox" checked={empty} onChange={(e) => setEmpty(e.target.checked)} />{' '}
          Show players with no matches
        </label>
        <select
          aria-label="Sort ratings"
          value={sort}
          onChange={(e) =>
            order.choose(e.target.value, ['name', 'coverage', 'rank'].includes(e.target.value))
          }
        >
          {Object.entries({
            rank: 'Rank',
            change: 'Change',
            coverage: 'Coverage',
            prevOverall: 'Previous',
            skill: 'Skill',
            overall: 'Overall',
            basePriceLakh: 'Base price',
            impact: 'Impact',
            bat: 'Batting',
            bowl: 'Bowling',
            field: 'Fielding',
            ar: 'All-rounder',
            matches: 'Matches',
            name: 'Name',
          }).map(([k, v]) => (
            <option value={k} key={k}>
              {v}
            </option>
          ))}
        </select>
        <button disabled={!draft.active} onClick={draft.recalculate}>
          Recalculate
        </button>
        <button onClick={() => download(rows)}>Export draft CSV</button>
      </div>
      <div className="identity-controls">
        <label>
          Compare with{' '}
          <select
            aria-label="Compare with"
            value={compare}
            onChange={(e) => {
              setCompare(e.target.value)
              order.choose('change')
            }}
          >
            <option value="">Previous draft</option>
            {runs.slice(1).map((r, i) => (
              <option key={runs.length - i - 1} value={runs.length - i - 1}>
                #{runs.length - i - 1} · {r.version === 2 ? 'Impact' : 'Legacy'} ·{' '}
                {new Date(r.createdAt).toLocaleString()}
              </option>
            ))}
          </select>
        </label>
        <button onClick={() => order.choose('change')}>Before and after</button>
      </div>
      <p>Rank uses unrounded scores. For identical V2 ratings, match impact breaks the tie.</p>
      <div className="rating-scroll">
        <table>
          <thead>
            <tr>
              {[
                'Player',
                'Matches',
                'BAT',
                'BOW',
                'FLD',
                'AR',
                'Impact',
                'Skill',
                'Previous',
                'Overall',
                'Change',
                'Base price',
                'Coverage',
              ].map((v, i) => (
                <th key={v} aria-sort={order.aria(keys[i])}>
                  <button onClick={() => order.choose(keys[i], i === 0 || i === 12)}>
                    {i === 0 ? '# ' : ''}
                    {v}
                    {order.arrow(keys[i])}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.id}>
                <td>
                  {p.rank ?? '\u2014'} <button onClick={() => setId(p.id)}>{p.name}</button>
                </td>
                <td>{p.counts.matches}</td>
                {['bat', 'bowl', 'field', 'ar', 'impact', 'skill', 'prevOverall', 'overall'].map(
                  (k) => (
                    <td key={k} className={k === 'overall' ? 'overall' : ''}>
                      {p[k] == null ? '—' : stars(p[k])}
                      {p.unrated.includes(k) && (
                        <small>{p.pureBatter && k === 'bowl' ? 'Excluded' : 'Unrated'}</small>
                      )}
                    </td>
                  ),
                )}
                <td>{arrow(p)}</td>
                <td>{cr(p.basePriceLakh)}</td>
                <td>
                  <Tags p={p} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!rows.length && <p>No players match these filters.</p>}
    </div>
  )
}
