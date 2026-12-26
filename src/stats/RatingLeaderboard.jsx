import { useState } from 'react'
import { hallRecords } from './records'
import { Link, useSearchParams } from 'react-router-dom'
import { useLifetimeStats } from './useLifetimeStats'
import { publishedStandings, visibleStandings } from './leaderboard'
import { useSort } from './tables'
import './stats.css'
import './leaderboard.css'

const columns = { rank: 'Rank', name: 'Player', matches: 'Matches', rating: 'Rating' }

function Profile({ player, className, children }) {
  return player.playerId ? (
    <Link className={className} to={'/players/' + encodeURIComponent(player.playerId)}>
      {children}
    </Link>
  ) : (
    <span className={className}>{children}</span>
  )
}

function Medal({ rank }) {
  return (
    <svg viewBox="0 0 68 64" width="68" height="64" aria-label={'Rank ' + rank} role="img">
      <path
        fill="currentColor"
        opacity=".72"
        d="M20 36 10 59 22 55 27 63 34 43 41 63 46 55 58 59 48 36Z"
      />
      <circle cx="34" cy="26" r="24" fill="currentColor" />
      <circle cx="34" cy="26" r="20" fill="#160e24" stroke="currentColor" strokeWidth="2" />
      <circle cx="34" cy="26" r="17" fill="currentColor" opacity=".18" />
      <text x="34" y="34" textAnchor="middle" fontSize="23" fontWeight="800" fill="currentColor">
        {rank}
      </text>
    </svg>
  )
}

function Standings({ players }) {
  const [name, setName] = useState('')
  const [tag, setTag] = useState('')
  const order = useSort('board', { key: 'rank', dir: 'asc' }, Object.keys(columns))
  const tags = [...new Set(players.flatMap((p) => p.tags))].sort()
  const selected = tags.includes(tag) ? tag : ''
  const rows = visibleStandings(players, name, selected, order)
  return (
    <>
      <section className="rb-podium" aria-label="Top three players">
        {players.slice(0, 3).map((p) => (
          <Profile key={p.id} player={p} className={'rb-medalist rb-place-' + p.rank}>
            <Medal rank={p.rank} />
            <strong>{p.name}</strong>
            {p.tags.includes('Provisional') && <small>Provisional</small>}
            <span>
              {p.rating.toFixed(2)} <small>/ 5</small>
            </span>
          </Profile>
        ))}
      </section>
      <p className="ls-meta">
        Rankings require 8 matches, with exceptions for Ali and Junaid. Consistency counts for 20%
        of batting and bowling. Ratings gain weight with match experience up to 30 games.
        Overall uses the best of batting, bowling and all-rounder plus up to 0.30 for fielding.
      </p>
      <div className="rb-tools">
        <input
          aria-label="Search players"
          type="search"
          placeholder="Search players"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <select
          value={selected}
          aria-label="Filter by tag"
          onChange={(e) => setTag(e.target.value)}
        >
          <option value="">All tags</option>
          {tags.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      </div>
      <div
        className="rb-table-wrap"
        tabIndex="0"
        role="region"
        aria-label="Published player standings"
      >
        <table>
          <thead>
            <tr>
              {Object.entries(columns).map(([key, label]) => (
                <th key={key} scope="col" aria-sort={order.aria(key)}>
                  <button onClick={() => order.choose(key, key === 'name' || key === 'rank')}>
                    {label}
                    {order.arrow(key)}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.id}>
                <td>{p.rank}</td>
                <td>
                  <Profile player={p} className="rb-player">
                    <strong>{p.name}</strong>
                    {p.tags.length > 0 && <small>{p.tags.join(' · ')}</small>}
                  </Profile>
                </td>
                <td>{p.matches ?? '—'}</td>
                <td>
                  <span className="rb-meter" aria-hidden="true">
                    <i style={{ width: p.rating * 20 + '%' }} />
                  </span>
                  {p.rating.toFixed(2)}
                </td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={4}>
                  No matching players.{' '}
                  <button
                    className="ls-refresh"
                    onClick={() => {
                      setName('')
                      setTag('')
                    }}
                  >
                    Reset filters
                  </button>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  )
}

const tabs = {
  overall: 'Overall',
  bat: 'Batting',
  bowl: 'Bowling',
  field: 'Fielding',
  ar: 'All-rounder',
  shame: 'Hall of Shame',
}
function Records({ players }) {
  const records = hallRecords(players)
  return (
    <>
      <p className="ls-meta">
        Verified scorecard records. Only spells of exactly six legal balls qualify for over records.
        Dot balls aren’t recorded.
      </p>
      <div className="record-grid">
        {records.map(({ title, winners, format }) => (
          <article key={title}>
            <h2>{title}</h2>
            {winners.map((p, i) => (
              <div key={i}>
                <b>{format(p)}</b>
                <Link to={'/players/' + encodeURIComponent(p.id) + '?match=' + p.match.matchNumber}>
                  {p.name} &middot; Match {p.match.matchNumber}
                </Link>
                <small>
                  {p.match.teamA} vs {p.match.teamB}
                </small>
              </div>
            ))}
          </article>
        ))}
      </div>
      {!records.length && <p>No qualifying records yet.</p>}
    </>
  )
}
export default function RatingLeaderboard() {
  const { stats, loading, error, refresh } = useLifetimeStats()
  const [params] = useSearchParams()
  const tab = Object.hasOwn(tabs, params.get('tab')) ? params.get('tab') : 'overall'
  const players = publishedStandings(stats, tab)
  return (
    <div className="ls-page">
      <header className="ls-header">
        <div className="ls-brand">
          <b>
            Auction <span>Nexus</span>
          </b>
        </div>
        <nav className="ls-nav" aria-label="Audience navigation">
          <Link to="/">Live Auction</Link>
          <Link to="/stats">Lifetime Stats</Link>
          <Link to="/players">Players</Link>
          <Link to="/leaderboard" aria-current="page">
            Ratings
          </Link>
        </nav>
      </header>
      <main className="ls-main rb-main">
        <div className="ls-topbar">
          <div>
            <h1>Rating Leaderboard</h1>
            {!!players.length && (
              <p className="ls-meta">
                <span>
                  <b>{players.length}</b> ranked players · Published ratings out of 5
                </span>
              </p>
            )}
          </div>
          <button className="ls-refresh" disabled={loading} onClick={refresh}>
            Refresh
          </button>
        </div>
        <nav className="rating-tabs" aria-label="Rating categories">
          {Object.entries(tabs).map(([key, label]) => (
            <Link
              key={key}
              aria-current={key === tab ? 'page' : undefined}
              to={'/leaderboard?tab=' + key}
            >
              {label}
            </Link>
          ))}
        </nav>
        {loading ? (
          <p role="status">Loading ratings…</p>
        ) : error ? (
          <p role="alert">{error}</p>
        ) : !stats.settings.lifetime_stats_public ? (
          <p>Public stats are currently hidden.</p>
        ) : tab === 'shame' ? (
          <Records players={stats.players} />
        ) : !players.length ? (
          <p>No published ratings yet.</p>
        ) : (
          <Standings key={tab} players={players} />
        )}
      </main>
    </div>
  )
}
