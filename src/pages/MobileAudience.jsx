import { memo, useState, lazy, Suspense } from 'react'
import SiteHeader from '../components/SiteHeader'
import { AuctionStatus, WaitingRoom, Squad, Log, PlayerPool, PoolTotals } from '../components/AuctionRoom'
import { Connection, LiveLot, TeamPicker } from '../components/LiveLot'
import { useLifetimeStats } from '../stats/useLifetimeStats'
import { findStatsPlayer } from '../stats/lifetime'
const PlayerStatsDrawer = lazy(() => import('../stats/PlayerStatsDrawer'))

const sameRoster=(a,b)=>a.state.playerPool===b.state.playerPool && a.state.teamA===b.state.teamA && a.state.teamB===b.state.teamB && a.state.market?.publication===b.state.market?.publication && a.state.market?.squadSize===b.state.market?.squadSize && a.state.activePlayerId===b.state.activePlayerId
const Teams=memo(function Teams({state}){
  const [side,setSide]=useState('A')
  const t=state['team'+side]
  if(!t) return null
  const players=t.players.map(id=>state.playerPool.find(p=>p.id===id)).filter(Boolean)
  const spent=players.reduce((total,p)=>total+(p.soldPrice||0),0)
  return (
    <section className="squads">
      <h2>Teams</h2>
      <Squad state={state} side={side} players={players} spent={spent}>
        <TeamPicker state={state} side={side} onChange={setSide}/>
      </Squad>
    </section>
  )
},sameRoster)

const Pool = memo(PlayerPool, (a,b) => sameRoster(a,b) && a.showStats === b.showStats)

export default function MobileAudience({state,connection,active}){
  const { stats } = useLifetimeStats()
  const [drawerPlayer, setDrawerPlayer] = useState(null)
  const canOpenStats = stats.settings?.lifetime_stats_public !== false
  const openActiveStats = () => {
    const match = findStatsPlayer(stats, active)
    setDrawerPlayer(match || { id: active.id, name: active.name, matches: 0, batting: {}, bowling: {}, fielding: {}, log: [] })
  }
  return (
    <>
      <SiteHeader audience showStats={canOpenStats}>
        <Connection status={connection} />
      </SiteHeader>
      <main id="content" className="room wrap compact-room">
        {active ? (
          <>
            <AuctionStatus status={state.auctionStatus} />
            <LiveLot
              player={active}
              state={state}
              onOpenStats={canOpenStats && active ? openActiveStats : undefined}
            />
          </>
        ) : (
          <WaitingRoom
            status={state.auctionStatus}
            hasPool={state.playerPool.length}
            showStats={canOpenStats}
          />
        )}
        <PoolTotals pool={state.playerPool} />
        <div className="room-sections">
          <Teams state={state} />
          <Log state={state} />
        </div>
        <Pool state={state} showStats={canOpenStats} />
      </main>
      {drawerPlayer && (
        <Suspense fallback={null}>
          <PlayerStatsDrawer
            player={drawerPlayer}
            auctionState={state}
            onClose={() => setDrawerPlayer(null)}
          />
        </Suspense>
      )}
    </>
  )
}
