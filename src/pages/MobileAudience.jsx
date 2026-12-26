import { memo, useState, lazy, Suspense } from 'react'
import { Link } from 'react-router-dom'
import { PlayerCard, Strength } from '../ratings/Published'
import { Connection, LiveLot, Avatar, teamName, money, TeamPicker, Slots } from '../components/LiveLot'
import { useLifetimeStats } from '../stats/useLifetimeStats'
import { findStatsPlayer } from '../stats/lifetime'
const PlayerStatsDrawer = lazy(() => import('../stats/PlayerStatsDrawer'))

function Player({state, player:p, squad=false}){
  const active=state.activePlayerId===p.id
  return <li className="viewer-player">
    <Avatar player={p}/>
    <div><b>{p.name}</b><small>{p.role}{!squad && p.soldTo?' · '+teamName(state,p.soldTo):''}</small></div>
    <div className="player-price">{!squad && <small>{active?'On block':p.status}</small>}{money(p.soldPrice||p.basePrice)}</div>
    <PlayerCard state={state} player={p} compact />
  </li>
}

const sameRoster=(a,b)=>a.state.playerPool===b.state.playerPool && a.state.teamA===b.state.teamA && a.state.teamB===b.state.teamB && a.state.market?.publication===b.state.market?.publication && a.state.market?.squadSize===b.state.market?.squadSize && a.state.activePlayerId===b.state.activePlayerId
const Teams=memo(function Teams({state}){
  const [side,setSide]=useState('A')
  const t=state['team'+side]
  if(!t) return null
  const players=t.players.map(id=>state.playerPool.find(p=>p.id===id)).filter(Boolean)
  const spent=players.reduce((total,p)=>total+(p.soldPrice||0),0)
  return <section className="viewer-panel team-view" data-side={side}>
    <TeamPicker state={state} side={side} onChange={setSide}/>
    <h2>{teamName(state,side)}</h2>
    {t.captain&&<span>Captain · {t.captain}</span>}
    <div className="team-funds">
      <div><small>Purse left</small><b>{money(t.purse)}</b></div>
      <div><small>Spent</small><b>{money(spent)}</b></div>
      <div><small>{players.length} acquired</small><Slots state={state} side={side}/></div>
    </div>
    <Strength state={state} side={side}/>
    <h3>Squad</h3>
    <ul>{players.map(p=><Player key={p.id} player={p} state={state} squad/>)}</ul>
    {!players.length&&<p>No players yet</p>}
  </section>
},sameRoster)

const Pool=memo(function Pool({state}){
  const pool=state.playerPool
  return <section className="viewer-panel viewer-pool">
    <h2>Player Pool</h2>
    <div className="pool-stats">
      {['available','sold','unsold','total'].map(k=><div key={k}><b>{k==='total'?pool.length:pool.filter(p=>p.status===k).length}</b><small>{k}</small></div>)}
    </div>
    <ul>{pool.filter(p=>!p.isCaptain).map(p=><Player key={p.id} player={p} state={state}/>)}</ul>
    {!pool.length&&<p>Auction pool not yet configured.</p>}
  </section>
},sameRoster)

export default function MobileAudience({state,connection,active}){
  const { stats } = useLifetimeStats()
  const [drawerPlayer, setDrawerPlayer] = useState(null)
  const canOpenStats = stats.settings?.lifetime_stats_public !== false
  const openActiveStats = () => {
    const match = findStatsPlayer(stats, active)
    setDrawerPlayer(match || { id: active.id, name: active.name, matches: 0, batting: {}, bowling: {}, fielding: {}, log: [] })
  }
  return <div className="viewer">
    <header className="viewer-header">
      <div><b>Auction <span>Nexus</span></b><Connection status={connection}/></div>
      <span className="status-chip">{connection==='Connected'?state.auctionStatus:'Sync pending'}</span>
      <nav aria-label="Audience navigation">
        {canOpenStats && <Link to="/leaderboard">Rating Leaderboard</Link>}
        {canOpenStats && <><Link to="/matches">Match days</Link><Link to="/stats">Stats</Link></>}
        <a href="/admin/login">Admin</a>
      </nav>
    </header>
    <main>
      <LiveLot player={active} state={state} onOpenStats={canOpenStats && active ? openActiveStats : undefined}/>
      <div className="viewer-body">
        <div>
          <details className="viewer-panel feed-history">
            <summary>Live bid log <span key={state.bidLog.length}>{state.bidLog.length}</span></summary>
            {!state.bidLog.length&&<p>No bids yet</p>}
            <ol>{[...state.bidLog].reverse().map((b,i)=><li key={b.ts+'-'+(state.bidLog.length-i)}><span>{teamName(state,b.team)}</span> <b>{money(b.amount)}</b></li>)}</ol>
          </details>
          <details className="viewer-panel feed-history">
            <summary>Auction history <span>{state.auctionHistory.length}</span></summary>
            {!state.auctionHistory.length&&<p>No transactions yet</p>}
            <ol>{state.auctionHistory.slice(0,30).map(h=><li key={h.id}>
              <span><b>{h.playerName}</b><small>{new Date(h.ts).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}{!h.unsold&&' · '+teamName(state,h.team)}</small></span>
              <b>{h.unsold?'Unsold':money(h.amount)}</b>
            </li>)}</ol>
          </details>
          <Teams state={state}/>
        </div>
        <Pool state={state}/>
      </div>
    </main>
    {drawerPlayer && (
      <Suspense fallback={null}>
        <PlayerStatsDrawer player={drawerPlayer} auctionState={state} onClose={() => setDrawerPlayer(null)} />
      </Suspense>
    )}
  </div>
}
