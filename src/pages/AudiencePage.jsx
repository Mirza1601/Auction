import { PlayerCard } from '../ratings/Published.jsx'
import { useAudienceFeed } from '../hooks/useAudienceFeed'
import { Avatar, Connection, money, teamName, useCompact, UpdateNotice } from '../components/LiveLot'
import SiteHeader from '../components/SiteHeader'
import { AuctionStatus, WaitingRoom, Squad, Log, PlayerPool, PoolTotals } from '../components/AuctionRoom'
import MobileAudience from './MobileAudience'

export default function AudiencePage() {
  const {state,connection} = useAudienceFeed()
  const compact = useCompact()
  if (!state || connection !== 'Connected') return <main className="feed-wait"><Connection status={connection}/><h1>Auction Nexus</h1><p>{connection==='Offline'?'Waiting for a connection.':'Syncing the latest auction…'}</p></main>
  const active=state.playerPool.find(p=>p.id===state.activePlayerId)
  return <><UpdateNotice state={state}/>{compact?<MobileAudience state={state} connection={connection} active={active}/>:<DesktopAudience state={state} connection={connection}/>}</>
}
function DesktopAudience({state,connection}) {
  const auctionStatus = state.auctionStatus || 'upcoming'
  const activePlayer = state.playerPool?.find(p => p.id === state.activePlayerId)

  const totalA = state.teamA?.players?.reduce((acc, id) => {
    const p = state.playerPool?.find(x => x.id === id)
    return acc + (p?.soldPrice || 0)
  }, 0) || 0

  const totalB = state.teamB?.players?.reduce((acc, id) => {
    const p = state.playerPool?.find(x => x.id === id)
    return acc + (p?.soldPrice || 0)
  }, 0) || 0

  return (
    <>
      <SiteHeader audience>
        <Connection status={connection} />
      </SiteHeader>
      <main className="room wrap" id="content">
        {activePlayer ? (
          <section className="on-air">
            <div className="current-player">
              <Avatar player={activePlayer} eager />
              <div>
                <AuctionStatus status={auctionStatus} />
                <small>Now auctioning</small>
                <h1>{activePlayer.name}</h1>
                <p>
                  {activePlayer.role} · Base price {money(activePlayer.basePrice)}
                </p>
              </div>
            </div>
            <div className="current-price" aria-live="polite" aria-atomic="true">
              <small>Current bid</small>
              <strong data-bid="true">{money(state.currentBid)}</strong>
              <p>
                Highest bidder · {state.currentBidder ? teamName(state, state.currentBidder) : '—'}
              </p>
            </div>
            <PlayerCard state={state} player={activePlayer} />
          </section>
        ) : (
          <WaitingRoom status={auctionStatus} hasPool={state.playerPool.length} />
        )}
        <PoolTotals pool={state.playerPool} />
        <div className="room-sections">
          <section className="squads">
            <h2>Teams</h2>
            <div>
              {['A', 'B'].map((side) => (
                <Squad
                  key={side}
                  state={state}
                  side={side}
                  spent={side === 'A' ? totalA : totalB}
                  players={(state['team' + side]?.players || [])
                    .map((id) => state.playerPool.find((p) => p.id === id))
                    .filter(Boolean)}
                />
              ))}
            </div>
          </section>
          <Log state={state} expanded={state.bidLog.length > 0} />
        </div>
        <PlayerPool state={state} />
      </main>
    </>
  )
}
