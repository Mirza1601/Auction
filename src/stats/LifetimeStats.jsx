import { useMemo, useState } from 'react'
import { useSort, download } from './tables'
import { Link, useSearchParams } from 'react-router-dom'
import { useLifetimeStats } from './useLifetimeStats'
import { computeLeaders, fmtNum, fmtPct, sortStats } from './lifetime'
import PlayerStatsDrawer from './PlayerStatsDrawer'
import './stats.css'

const PAGE_SIZE = 200

export const COLUMNS = {
  batting: [
    { key: 'name', label: 'Player', align: 'left' },
    { key: 'matches', label: 'M' },
    { key: 'innings', label: 'Inn' },
    { key: 'runs', label: 'Runs' },
    { key: 'balls', label: 'Balls' },
    { key: 'fours', label: '4s' },
    { key: 'sixes', label: '6s' },
    { key: 'strikeRate', label: 'SR', rate: true, fmt: (r) => fmtNum(r.batting.strikeRate, 2) },
    { key: 'dismissals', label: 'Out' },
    { key: 'notOuts', label: 'NO' },
    { key: 'average', label: 'Avg', rate: true, fmt: (r) => fmtNum(r.batting.average, 2) },
    { key: 'highestScore', label: 'HS', fmt: (r) => r.batting.highestLabel },
    { key: 'milestones', label: '20+' },
    { key: 'boundaryPct', label: 'Bdry%', rate: true, fmt: (r) => fmtPct(r.batting.boundaryPct) },
  ],
  bowling: [
    { key: 'name', label: 'Player', align: 'left' },
    { key: 'matches', label: 'M' },
    { key: 'balls', label: 'Ov', fmt: (r) => r.bowling.overs },
    { key: 'runs', label: 'Runs' },
    { key: 'wickets', label: 'Wkts' },
    { key: 'economy', label: 'Econ', rate: true, fmt: (r) => fmtNum(r.bowling.economy, 2) },
    { key: 'average', label: 'Avg', rate: true, fmt: (r) => fmtNum(r.bowling.average, 2) },
    { key: 'strikeRate', label: 'SR', rate: true, fmt: (r) => fmtNum(r.bowling.strikeRate, 1) },
    { key: 'bestFigures', label: 'Best', fmt: (r) => r.bowling.bestFigures },
    { key: 'hauls', label: '2W+' },
  ],
  fielding: [
    { key: 'name', label: 'Player', align: 'left' },
    { key: 'matches', label: 'M' },
    { key: 'catches', label: 'Catches' },
    { key: 'runOuts', label: 'Run-outs' },
    { key: 'stumpings', label: 'Stumpings' },
    { key: 'contributions', label: 'Total' },
    { key: 'perMatch', label: '/Match', rate: true, fmt: (r) => fmtNum(r.fielding.perMatch, 2) },
  ],
}

const DEFAULT_SORT = {
  batting: { key: 'runs', dir: 'desc' },
  bowling: { key: 'wickets', dir: 'desc' },
  fielding: { key: 'contributions', dir: 'desc' },
}

export default function LifetimeStatsPage({ isAdmin = false }) {
  const { stats, loading, error, refresh } = useLifetimeStats()
  const auctionState = { market: { publication: stats.publication } }
  const [params, setParams] = useSearchParams()
  const tab = Object.hasOwn(COLUMNS, params.get('tab')) ? params.get('tab') : 'batting'
  const sort = useSort(
    tab,
    DEFAULT_SORT[tab],
    COLUMNS[tab].map((c) => c.key),
  )
  const [query, setQuery] = useState('')
  const [showEmpty, setShowEmpty] = useState(false)
  const [selectedId, setSelectedId] = useState(null)
  const [page, setPage] = useState(0)

  const settings = stats.settings
  const isVisible = settings.lifetime_stats_public || isAdmin

  const leaders = useMemo(() => computeLeaders(stats.players, settings), [stats.players, settings])

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase()
    const filtered = stats.players.filter((p) => {
      if (!showEmpty && p.matches === 0) return false
      if (q && !p.name.toLowerCase().includes(q)) return false
      return true
    })
    return sortStats(filtered, tab, sort.key, sort.dir)
  }, [stats.players, query, showEmpty, tab, sort])

  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE))
  const pageRows = rows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)
  const selectedPlayer = selectedId ? stats.players.find((p) => p.id === selectedId) : null

  const switchTab = (next) => {
    setParams((p) => {
      p.set('tab', next)
      return p
    })
    setPage(0)
  }
  function toggleSort(k) {
    setPage(0)
    sort.choose(k, k === 'name')
  }
  function exportTable() {
    const cols = Object.entries(COLUMNS).flatMap(([d, cols]) => cols.slice(2).map((c) => [d, c]))
    download('lifetime', [
      ['Player', 'Matches', ...cols.map(([d, c]) => d + ' ' + c.label)],
      ...stats.players.map((p) => [
        p.name,
        p.matches,
        ...cols.map(([d, c]) =>
          c.key === 'highestScore'
            ? p.batting.highestLabel
            : c.key === 'balls' && d === 'bowling'
              ? p.bowling.overs
              : p[d][c.key],
        ),
      ]),
    ])
  }
  const updatedLabel = stats.updatedAt
    ? new Date(stats.updatedAt).toLocaleString([], {
        dateStyle: 'medium',
        timeStyle: 'short',
      })
    : 'Not synced yet'

  const columns = COLUMNS[tab].map((col) => {
    if (tab === 'batting' && col.key === 'milestones') {
      return { ...col, label: `${settings.batting_milestone}+` }
    }
    if (tab === 'bowling' && col.key === 'hauls') {
      return { ...col, label: `${settings.bowling_haul}W+` }
    }
    return col
  })

  return (
    <div className="ls-page">
      <header className="ls-header">
        <div className="ls-brand">
          <b>
            Auction <span>Nexus</span>
          </b>
          <span className="ls-sub-label">Lifetime Stats</span>
        </div>
        <nav className="ls-nav" aria-label="Audience navigation">
          <Link to="/">Live Auction</Link>
          <Link to="/stats" aria-current="page">
            Lifetime Stats
          </Link>
          <Link to="/players">Players</Link>
          <Link to="/matches">Match days</Link>
          <Link to="/leaderboard">Ratings</Link>
          <Link to="/admin/login">Admin</Link>
        </nav>
      </header>

      <main className="ls-main">
        {!isVisible ? (
          <section className="ls-card ls-hidden">
            <h1>Lifetime Stats</h1>
            <p>Lifetime stats are currently hidden by the admin.</p>
          </section>
        ) : (
          <>
            <section className="ls-topbar">
              <div>
                <h1>Lifetime Stats</h1>
                <p className="ls-meta">
                  <span>
                    <b>{stats.matchesCounted}</b> matches counted
                  </span>
                  <span>Stats updated {updatedLabel}</span>
                </p>
              </div>
              <button type="button" className="ls-refresh" onClick={refresh} disabled={loading}>
                {loading ? 'Refreshing…' : 'Refresh'}
              </button>
            </section>

            <button className="ls-refresh" onClick={exportTable}>
              Download lifetime CSV
            </button>
            {error && (
              <p className="ls-error" role="alert">
                {error}
              </p>
            )}

            <div className="ls-tabs" role="tablist" aria-label="Stat discipline">
              {['batting', 'bowling', 'fielding'].map((t) => (
                <button
                  key={t}
                  type="button"
                  role="tab"
                  aria-selected={tab === t}
                  className={tab === t ? 'active' : ''}
                  onClick={() => switchTab(t)}
                >
                  {t[0].toUpperCase() + t.slice(1)}
                </button>
              ))}
            </div>

            <section className="ls-leaders" aria-label={`${tab} leaders`}>
              {leaders[tab].map((card) => (
                <button
                  key={card.key}
                  type="button"
                  className="ls-leader-card"
                  disabled={!card.player}
                  onClick={() => card.player && setSelectedId(card.player.id)}
                >
                  <span className="ls-leader-label">{card.label}</span>
                  <strong className="ls-leader-value">{card.value}</strong>
                  <span className="ls-leader-name">
                    {card.player ? card.player.name : 'No qualified player'}
                  </span>
                  {card.subtitle && <small>{card.subtitle}</small>}
                </button>
              ))}
            </section>

            <section className="ls-controls">
              <label className="ls-search">
                <span className="sr-only">Search players</span>
                <input
                  type="search"
                  placeholder="Search player name…"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value)
                    setPage(0)
                  }}
                />
              </label>
              <label className="ls-toggle">
                <input
                  type="checkbox"
                  checked={showEmpty}
                  onChange={(e) => {
                    setShowEmpty(e.target.checked)
                    setPage(0)
                  }}
                />
                <span>Show players with no matches</span>
              </label>
            </section>

            <section className="ls-table-wrap rating-scroll" aria-label={`${tab} stats table`}>
              <table className="ls-table lifetime-grid">
                <thead>
                  <tr>
                    <th scope="col" aria-label="Position">
                      #
                    </th>
                    {columns.map((col) => {
                      const active = sort.key === col.key
                      return (
                        <th
                          aria-sort={sort.aria(col.key)}
                          key={col.key}
                          className={col.align === 'left' ? 'left' : ''}
                        >
                          <button
                            type="button"
                            className={`ls-sort${active ? ' active' : ''}`}
                            onClick={() => toggleSort(col.key)}
                            aria-label={`Sort by ${col.label}`}
                          >
                            {col.label}
                            {active ? (sort.dir === 'asc' ? ' ↑' : ' ↓') : ''}
                          </button>
                        </th>
                      )
                    })}
                  </tr>
                </thead>
                <tbody>
                  {pageRows.map((p, i) => {
                    const sec = tab === 'fielding' ? p.fielding : p[tab]
                    return (
                      <tr key={p.id} onClick={() => setSelectedId(p.id)}>
                        <td className="position">{page * PAGE_SIZE + i + 1}</td>
                        {columns.map((col) => {
                          if (col.key === 'name') {
                            return (
                              <td key="name" className="left ls-name-cell">
                                <Link
                                  className="ls-name-btn"
                                  to={'/players/' + encodeURIComponent(p.id)}
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  {p.name}
                                </Link>
                                {(tab === 'batting' || tab === 'bowling') && sec.lowSample && (
                                  <span className="ls-low-inline">Low sample</span>
                                )}
                              </td>
                            )
                          }
                          const value = col.fmt
                            ? col.fmt(p)
                            : col.key === 'matches'
                              ? p.matches
                              : sec[col.key]
                          return (
                            <td key={col.key} className={col.rate && sec.lowSample ? 'ls-dim' : ''}>
                              {value}
                            </td>
                          )
                        })}
                      </tr>
                    )
                  })}
                  {!pageRows.length && (
                    <tr>
                      <td colSpan={columns.length + 1} className="ls-empty-row">
                        {loading ? 'Loading stats…' : 'No matching players.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </section>

            {totalPages > 1 && (
              <div className="ls-pager">
                <button
                  type="button"
                  disabled={page === 0}
                  onClick={() => setPage((p) => Math.max(0, p - 1))}
                >
                  Previous
                </button>
                <span>
                  Page {page + 1} of {totalPages}
                </span>
                <button
                  type="button"
                  disabled={page + 1 >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                >
                  Next
                </button>
              </div>
            )}
          </>
        )}
      </main>

      <PlayerStatsDrawer
        player={selectedPlayer}
        auctionState={auctionState}
        onClose={() => setSelectedId(null)}
      />
    </div>
  )
}
