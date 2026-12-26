import SiteHeader from '../components/SiteHeader'
import React, { useEffect, useState, useMemo } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { chronological, heading, leaders, score, tables, extras, local, label } from './model'
import './cards.css'
export async function rpc(name, args = {}, get = false) {
  const { data, error } = await supabase.rpc(name, args, { get })
  if (error) throw Error(error.message)
  return data
}
export function Download({ c, formats }) {
  const [open, set] = useState(false),
    [msg, status] = useState('')
  if (!formats?.length) return null
  async function choose(fmt) {
    status('Preparing…')
    set(false)
    try {
      const fresh = await rpc('download_card', { n: c.matchNumber, fmt })
      if (!fresh) throw Error('Match unavailable')
      if (fmt === 'Print' && JSON.stringify(c) !== JSON.stringify(fresh))
        throw Error('Match changed. Reopen it before printing.')
      await (await import('./download')).download(fresh, fmt)
      status('')
    } catch (e) {
      status(e.message)
    }
  }
  return (
    <div className="sc-download">
      <button aria-expanded={open} onClick={() => set(!open)}>
        Download ↓
      </button>
      {open && (
        <div>
          {formats.map((f) => (
            <button key={f} onClick={() => choose(f)}>
              {f}
            </button>
          ))}
        </div>
      )}
      <small role="status">{msg}</small>
    </div>
  )
}
function Player({ id, name }) {
  return <Link to={'/players/' + encodeURIComponent(id)}>{name}</Link>
}
function Dismissal({ r }) {
  const names = [
    ['fielder', r.fielderName],
    ['bowler', r.bowlerName],
  ].filter((x) => x[1])
  let rest = r.how || '—'
  return (
    <>
      {names.map(([k, name]) => {
        const pos = rest.indexOf(name)
        if (pos < 0) return null
        const a = rest.slice(0, pos)
        rest = rest.slice(pos + name.length)
        return (
          <React.Fragment key={k}>
            {a}
            <Player id={r[k + 'Id']} name={name} />
          </React.Fragment>
        )
      })}
      {rest}
    </>
  )
}
export function Detail({ c, formats }) {
  return (
    <article>
      <div className="sc-top">
        <div>
          <small>
            {heading(c)} · Match {c.matchNumber}
          </small>
          <h1>{c.innings.map((i) => i.team).join(' v ')}</h1>
          <strong>{c.result}</strong>
        </div>
        <Download {...{ c, formats }} />
      </div>
      {c.innings.map((i, n) => (
        <section key={n}>
          <h2>
            {i.team}
            <span>{score(i)}</span>
          </h2>
          {tables(i).map(
            ([head, ...rows], k) =>
              rows.length > 0 && (
                <React.Fragment key={k}>
                  <div className="sc-scroll">
                    <table>
                      <thead>
                        <tr>
                          {head.map((h) => (
                            <th key={h}>{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((row, j) => {
                          const r = [i.batting, i.bowling, i.falls][k][j]
                          return (
                            <tr key={j}>
                              {row.map((v, a) => (
                                <td key={a}>
                                  {!a ? (
                                    <Player {...r} />
                                  ) : !k && a === 1 ? (
                                    <Dismissal r={r} />
                                  ) : v == null ? (
                                    '—'
                                  ) : k < 2 && a === row.length - 1 ? (
                                    v.toFixed(2)
                                  ) : (
                                    v
                                  )}
                                </td>
                              ))}
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                  {!k && (
                    <div className="sc-extra">
                      {extras(i.extras)}
                      <b>Total {score(i)}</b>
                    </div>
                  )}
                </React.Fragment>
              ),
          )}
        </section>
      ))}
    </article>
  )
}
function Tile({ c }) {
  return (
    <Link className="sc-tile" to={'/matches/' + c.matchNumber}>
      <small>
        Match {c.matchNumber} <span>View scorecard ↗</span>
      </small>
      {c.innings.map((i, n) => (
        <b key={n}>
          {i.team}
          <span>{score(i)}</span>
        </b>
      ))}
      <strong>{c.result}</strong>
      <footer>
        {leaders([c])
          .map((s, n) => (n ? 'Bowl: ' : 'Bat: ') + s)
          .join('   ·   ')}
      </footer>
    </Link>
  )
}
function Group({ g, virtual, showDate }) {
  const ref = React.useRef(),
    [range, set] = useState([0, 12])
  useEffect(() => {
    if (!virtual) return
    const update = () => {
      const start = Math.floor(-ref.current.getBoundingClientRect().top / 184)
      set([
        Math.max(0, Math.min(g.list.length, start - 3)),
        Math.max(0, start + Math.ceil(innerHeight / 184) + 4),
      ])
    }
    update()
    window.addEventListener('scroll', update)
    return () => window.removeEventListener('scroll', update)
  }, [g, virtual])
  const [a, b] = virtual ? range : [0, g.list.length]
  return (
    <div className="sc-group">
      <header>
        <b>
          {showDate && heading(g.all[0]) + ' · '}
          {g.list.length} {g.list.length === 1 ? 'match' : 'matches'}
        </b>
        <small>
          {g.all[0].playedOn &&
            leaders(g.all).map((s, k) => (
              <span key={s}>
                {k ? 'Bowling' : 'Batting'} · {s}
              </span>
            ))}
        </small>
      </header>
      <div
        className={virtual ? '' : 'day-games'}
        ref={ref}
        style={{ paddingTop: a * 184, paddingBottom: Math.max(0, g.list.length - b) * 184 }}
      >
        {g.list.slice(a, b).map((c) => (
          <Tile key={c.matchNumber} c={c} />
        ))}
      </div>
    </div>
  )
}
export function List({ cards }) {
  const [params, setParams] = useSearchParams()
  const day = params.get('day') || ''
  const q = params.get('q') || ''
  const setDay = (value) => setParams(value ? { day: value } : {})
  const search = (value) => setParams(value ? { q: value } : {}, { replace: true })
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [day])
  const groups = useMemo(() => {
    const grouped = new Map()
    for (const c of cards) {
      const d = c.playedOn
      if (!grouped.has(d)) grouped.set(d, { all: [], list: [] })
      const g = grouped.get(d)
      g.all.push(c)
      if (
        [
          heading(c),
          c.playedOn,
          c.result,
          'Match ' + c.matchNumber,
          ...c.innings.flatMap((i) => [
            i.team,
            ...[...i.batting, ...i.bowling].flatMap((r) => [r.name, r.fielderName, r.bowlerName]),
          ]),
        ]
          .join(' ')
          .toLowerCase()
          .includes(q.trim().toLowerCase())
      )
        g.list.push(c)
    }
    return [...grouped].sort(([a], [b]) => b.localeCompare(a))
  }, [cards, q])
  const visible = groups.filter(([d, g]) => (!day || d === day) && g.list.length)
  return (
    <>
      <div className="day-intro">
        <div>
          {day && (
            <Link className="day-back" to="/matches">
              All match days
            </Link>
          )}
          <h1>
            {day
              ? visible.length
                ? heading(visible[0][1].all[0])
                : 'Day unavailable'
              : 'Match days'}
          </h1>
          {!day && (
            <p>
              {groups.length} {groups.length === 1 ? 'day' : 'days'} &nbsp; / &nbsp; {cards.length}{' '}
              matches
            </p>
          )}
        </div>
        <div className="sc-controls">
          {!day && (
            <input
              type="search"
              aria-label="Search matches"
              placeholder="Search teams, players or results"
              value={q}
              onChange={(e) => search(e.target.value)}
            />
          )}
          <select aria-label="Filter date" value={day} onChange={(e) => setDay(e.target.value)}>
            <option value="">All dates</option>
            {groups.map(([d, g]) => (
              <option key={d} value={d}>
                {heading(g.all[0])}
              </option>
            ))}
          </select>
        </div>
      </div>
      {day || q.trim() ? (
        visible.map(([d, g]) => (
          <Group key={d} g={g} virtual={cards.length > 100} showDate={!day} />
        ))
      ) : (
        <div className="day-index">
          {visible.map(([d, g]) => {
            const date = local(d)
            const pairings = new Map()
            for (const c of g.all) {
              const names = c.innings.map((i) => i.team)
              const key = JSON.stringify([...names].sort())
              if (!pairings.has(key)) pairings.set(key, { names, count: 0 })
              pairings.get(key).count++
            }
            return (
              <Link
                key={d}
                className="day-link"
                to={'/matches?day=' + d}
                aria-label={heading(g.all[0]) + ', ' + g.all.length + ' matches'}
              >
                <time dateTime={d}>
                  <span>{date.toLocaleDateString('en-GB', { month: 'short' })}</span>
                  <b>{date.getDate()}</b>
                </time>
                <div className="day-pairs">
                  <small>
                    {date.toLocaleDateString('en-GB', {
                      weekday: 'long',
                      day: 'numeric',
                      month: 'long',
                      year: 'numeric',
                    })}
                    {g.all[0].title ? ' / ' + g.all[0].title : ''}
                  </small>
                  {[...pairings].map(([key, { names, count }]) => (
                    <div key={key}>
                      {names[0]} <em>vs</em> {names[1]}
                      {pairings.size > 1 && <small> ({count})</small>}
                    </div>
                  ))}
                </div>
                <span className="day-count">
                  {g.all.length} {g.all.length === 1 ? 'match' : 'matches'}
                </span>
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  aria-hidden="true"
                >
                  <path d="m9 5 7 7-7 7" />
                </svg>
              </Link>
            )
          })}
        </div>
      )}
      {!visible.length && (
        <p>{q ? 'No matches found. Try another team or player.' : 'No matches available.'}</p>
      )}
    </>
  )
}
export default function Scorecards() {
  const { id } = useParams(),
    [data, set] = useState(null),
    [error, fail] = useState('')
  useEffect(() => {
    let alive = true,
      timer,
      stamp,
      running = false,
      queued = false
    async function load() {
      if (!alive) return
      if (running) {
        queued = true
        return
      }
      running = true
      clearTimeout(timer)
      try {
        const next = await rpc('scorecards', stamp ? { stamp } : {}, true)
        if (alive) {
          fail('')
          if (next.cards) {
            stamp = next.updated
            set({ ...next, cards: next.cards.filter((c) => c.playedOn).sort(chronological) })
          }
        }
      } catch (e) {
        if (alive) fail('Unable to load scorecards. Retrying…')
      }
      running = false
      if (alive) timer = setTimeout(load, queued ? 0 : 5000)
      queued = false
    }
    const channel = supabase
      .channel('scorecards')
      .on('broadcast', { event: 'changed' }, load)
      .subscribe()
    load()
    return () => {
      alive = false
      clearTimeout(timer)
      supabase.removeChannel(channel)
    }
  }, [])
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [id])
  const cards = data?.cards || [],
    idx = cards.findIndex((c) => String(c.matchNumber) === id)
  return (
    <>
      <SiteHeader />
      <main className="sc" id="content">
        <div className="sc-wrap">
          {error ? (
            <section className="sc-unavailable" role="status">
              <h1>Match days</h1>
              <p>{error}</p>
            </section>
          ) : !data ? (
            'Loading…'
          ) : !id ? (
            <List cards={cards} />
          ) : idx < 0 ? (
            'Match unavailable'
          ) : (
            <>
              <Link className="day-back day-parent" to={'/matches?day=' + cards[idx].playedOn}>
                All matches on {label(cards[idx].playedOn)}
              </Link>
              <Detail key={id} c={cards[idx]} formats={data.formats} />
              <nav>
                {[-1, 1].map(
                  (k) =>
                    cards[idx + k] && (
                      <Link key={k} to={'/matches/' + cards[idx + k].matchNumber}>
                        {k < 0 ? '← Previous' : 'Next →'} · Match {cards[idx + k].matchNumber}
                      </Link>
                    ),
                )}
              </nav>
            </>
          )}
          {data && <footer>Last updated {new Date(data.updated).toLocaleString()} </footer>}
        </div>
      </main>
    </>
  )
}
