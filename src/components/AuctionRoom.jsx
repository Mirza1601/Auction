import { memo } from 'react'
import { Link } from 'react-router-dom'
import { Avatar, money, teamName, Slots } from './LiveLot'
import { Icon } from './SiteHeader'
import { PlayerCard, Strength } from '../ratings/Published'
import './auction.css'

const messages = {
  upcoming: 'The auction starts soon. Live bids will appear here.',
  paused: 'Bidding is paused. Updates will resume with the auction.',
  completed: 'Bidding has ended. View the final squads and auction history below.',
  live: 'Waiting for the next player to come up for bid.',
}

export function Ball() {
  return (
    <div className="ball-scene" aria-hidden="true">
      <svg className="flight" viewBox="0 0 1000 500" fill="none">
        <defs>
          <linearGradient id="trail" x1="0" y1="1" x2="1" y2="0">
            <stop stopColor="#ff7131" stopOpacity="0" />
            <stop offset=".36" stopColor="#ff763d" />
            <stop offset=".76" stopColor="#ff763d" />
            <stop offset="1" stopColor="#ff763d" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path fill="url(#trail)" opacity=".11" d="M-40 486Q536 447 1040 -12Q528 466 -40 486" />
        <path fill="url(#trail)" opacity=".07" d="M-40 493Q536 447 1040 -12Q528 500 -40 493" />
        <g stroke="url(#trail)">
          <path d="M-40 486Q536 447 1040 -12" strokeOpacity=".85" strokeWidth="1.4" />
          <path d="M-55 460Q546 480 1080 75" strokeOpacity=".55" strokeDasharray="3 8" />
          <path d="M-30 524Q465 440 972 -128" strokeOpacity=".32" />
          <path d="M-30 546Q470 436 984 -184" strokeOpacity=".18" />
        </g>
      </svg>
      <picture>
        <source media="(max-width: 720px)" srcSet="/ball-small.webp" />
        <img width="850" height="850" alt="" src="/ball.webp" fetchpriority="high" />
      </picture>
    </div>
  )
}

export function AuctionStatus({ status }) {
  return (
    <span className="auction-phase" data-phase={status}>
      {status}
    </span>
  )
}

export function WaitingRoom({ status, hasPool, showStats = true }) {
  return (
    <section className="wait-stage">
      <div className="stage-content">
        <AuctionStatus status={status} />
        <h1>
          Auction Room<span>.</span>
        </h1>
        <p>{messages[status] || messages.upcoming}</p>
        <div className="stage-links">
          {hasPool || !showStats ? (
            <a className="action" href="#pool">
              Player pool <Icon name="down" />
            </a>
          ) : (
            <Link className="action" to="/players">
              Browse players <Icon name="next" />
            </Link>
          )}
          <a className="history-link" href="#history">
            <Icon name="history" />
            Auction history
          </a>
        </div>
      </div>
      <Ball />
    </section>
  )
}

export const PoolTotals = memo(function PoolTotals({ pool }) {
  return (
    <dl className="pool-totals" aria-label="Player pool summary">
      {['total', 'available', 'sold', 'unsold'].map((key) => (
        <div key={key}>
          <dt>
            <Icon name={key} size={23} />
            {key === 'total' ? 'Total players' : key}
          </dt>
          <dd>{key === 'total' ? pool.length : pool.filter((p) => p.status === key).length}</dd>
        </div>
      ))}
    </dl>
  )
})

export function PlayerRow({ state, player: p, squad = false }) {
  return (
    <li className="player-row">
      <Avatar player={p} />
      <div>
        <b>{p.name}</b>
        <small>
          {p.role}
          {!squad && p.soldTo ? ' · ' + teamName(state, p.soldTo) : ''}
        </small>
      </div>
      <div className="player-price">
        {!squad && <small>{state.activePlayerId === p.id ? 'On block' : p.status}</small>}
        {money(p.soldPrice || p.basePrice)}
      </div>
      <PlayerCard state={state} player={p} compact />
    </li>
  )
}

export function Squad({ state, side, players, spent, children }) {
  const team = state['team' + side]
  return (
    <article className="squad" data-side={side}>
      {children}
      <header>
        <svg width="34" height="38" viewBox="0 0 34 38" aria-hidden="true">
          <path
            d="M17 2 32 7v11q0 10-15 18Q2 28 2 18V7Z"
            stroke="currentColor"
            strokeWidth="1.8"
            fill="currentColor"
            fillOpacity=".09"
          />
          <text
            x="17"
            y="24"
            textAnchor="middle"
            fontSize="16"
            fontWeight="650"
            fill="currentColor"
          >
            {side}
          </text>
        </svg>
        <div>
          <h3>{teamName(state, side)}</h3>
          {team?.captain && team.teamName && <small>Captain · {team.captain}</small>}
        </div>
        <span>
          {team?.players?.length || 0} {team?.players?.length === 1 ? 'player' : 'players'}
        </span>
      </header>
      <div className="team-funds">
        <div>
          <small>Purse left</small>
          <b>{money(team?.purse)}</b>
        </div>
        <div>
          <small>Spent</small>
          <b>{money(spent)}</b>
        </div>
        {team && state.market && <Slots state={state} side={side} />}
      </div>
      {team && <Strength state={state} side={side} />}
      {players.length ? (
        <ul aria-label={teamName(state, side) + ' squad'}>
          {players.map((p) => (
            <PlayerRow key={p.id} player={p} state={state} squad />
          ))}
        </ul>
      ) : (
        <p className="squad-empty">No players yet</p>
      )}
    </article>
  )
}

export function Log({ state, expanded = false }) {
  return (
    <section className="room-log" id="history">
      <h2>Auction history</h2>
      <div className="log-body">
        <details className="bids" open={expanded}>
          <summary>
            Live bid log <span>{state.bidLog.length}</span>
            <Icon name="chevron" />
          </summary>
          {!state.bidLog.length && <p>No bids yet</p>}
          <ol>
            {[...state.bidLog].reverse().map((b, i) => (
              <li key={b.ts + '-' + (state.bidLog.length - i)}>
                <span>{teamName(state, b.team)}</span> <b>{money(b.amount)}</b>
              </li>
            ))}
          </ol>
        </details>
        {state.auctionHistory.length ? (
          <h3 className="transaction-heading">
            Transactions
            <span>
              {state.auctionHistory.length > 30 && 'Latest 30 of '}
              {state.auctionHistory.length}
            </span>
          </h3>
        ) : (
          <p>No transactions yet</p>
        )}
        <ol>
          {state.auctionHistory.slice(0, 30).map((h) => (
            <li key={h.id}>
              <span>
                <b>{h.playerName}</b>
                <small>
                  {new Date(h.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  {!h.unsold && ' · ' + teamName(state, h.team)}
                </small>
              </span>
              <b>{h.unsold ? 'Unsold' : money(h.amount)}</b>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}

export function PlayerPool({ state, showStats = true }) {
  return (
    <section className="room-pool" id="pool">
      <header>
        <h2>Player pool</h2>
        {showStats && (
          <Link to="/players">
            All players <Icon name="next" size={16} />
          </Link>
        )}
      </header>
      <ul>
        {state.playerPool
          .filter((p) => !p.isCaptain)
          .map((p) => (
            <PlayerRow key={p.id} player={p} state={state} />
          ))}
      </ul>
      {!state.playerPool.length && <p>The player pool hasn’t been set up yet.</p>}
      {state.playerPool.length > 0 && state.playerPool.every((p) => p.isCaptain) && (
        <p>Only captains have been added so far.</p>
      )}
    </section>
  )
}
