import { useEffect, useState, useRef } from 'react'
import { PlayerCard } from '../ratings/Published'

export const money = value => '₹' + Number(value || 0).toFixed(1) + ' Cr'
export const teamName = (state, side) => state['team'+side]?.teamName || state['team'+side]?.captain || 'Team '+side

export function useCompact(query = '(max-width: 1023px)') {
  const [matches,set] = useState(() => matchMedia(query).matches)
  useEffect(() => {
    const media=matchMedia(query)
    const change=()=>set(media.matches)
    media.addEventListener('change',change)
    change()
    return ()=>media.removeEventListener('change',change)
  },[query])
  return matches
}

export function Connection({status}) {
  return <span className="link-status" data-state={status} role="status">{status}</span>
}

export function UpdateNotice({state}) {
  const [message,setMessage]=useState('')
  const previous=useRef(state)
  useEffect(()=>{
    const last=previous.current
    previous.current=state
    const event=state.auctionHistory[0]
    let next=''
    if (event && event.id!==last.auctionHistory[0]?.id && state.auctionHistory.length>=last.auctionHistory.length)
      next=event.playerName+(event.unsold?' · Unsold':' sold to '+teamName(state,event.team)+' · '+money(event.amount))
    else if(state.trades.length>last.trades.length) {
      const trade=state.trades[0]
      next='Trade · '+[...(trade.teamAPlayers || []),...(trade.teamBPlayers || [])].join(', ')
    } else if(state.currentBidder && (state.currentBid!==last.currentBid || state.currentBidder!==last.currentBidder))
      next=teamName(state,state.currentBidder)+' bid '+money(state.currentBid)
    if (next) setMessage(next)
  },[state])
  useEffect(()=>{
    if (!message) return
    const id=setTimeout(()=>setMessage(''),2000)
    return ()=>clearTimeout(id)
  },[message])
  const [high, setHigh]=useState(false)
  useEffect(()=>{
    if (!message) return
    function place() {
      const box = document.querySelector('[data-bid]')?.getBoundingClientRect()
      setHigh(!!box && box.bottom>innerHeight-110 && box.top<innerHeight)
    }
    place()
    window.addEventListener('scroll',place,{passive:true})
    return ()=>window.removeEventListener('scroll',place)
  },[message])
  return <div hidden={!message} className={'feed-notice'+(high?' high':'')} role="status" aria-atomic="true"><span key={message}>{message}</span></div>
}

export function Avatar({player, eager=false}){
  return player.image ? <img className="portrait" src={player.image} loading={eager?'eager':'lazy'} decoding="async" alt=""/> :
    <span aria-hidden="true" className="portrait">{player.name.trim().split(/\s+/).map(n=>n[0]).slice(0,2).join('')}</span>
}

export function LiveLot({state,player,onOpenStats,children}){
  const leader=state.currentBidder
  return <section className="live-lot" aria-label="Auction block" data-leader={leader}>
    {player ? <>
      <div className="lot-person">
        <Avatar player={player} eager />
        <div><span className="eyebrow">On the block</span><h1>{player.name}</h1><span className="lot-role">{player.role}</span></div>
      </div>
      <div className="lot-bid" aria-live="polite" aria-atomic="true">
        <span className="eyebrow">Current bid</span>
        <strong data-bid="true">{money(state.currentBid)}</strong>
        <div className="lot-leader">{leader ? <>Leading <b key={leader}>{teamName(state,leader)}</b></> : 'Awaiting first bid'}</div>
      </div>
      <div className="lot-foot">
        <span>Base price <b>{money(player.basePrice)}</b></span>
        {onOpenStats && <button type="button" className="ls-lot-btn" onClick={onOpenStats}>Lifetime stats</button>}
        <PlayerCard state={state} player={player} compact/>
      </div>
    </> : <div className="lot-empty">
      <h2>{state.auctionStatus==='completed'?'Auction complete':state.auctionStatus==='paused'?'Auction paused':state.auctionStatus==='live'?'Waiting for the next player':'Auction starts soon'}</h2>
      {children}
    </div>}
  </section>
}

export function TeamPicker({state,side,onChange}){
  return <div className="team-picker" role="group" aria-label="View team">
    {['A','B'].map(s=><button key={s} aria-pressed={side===s} onClick={()=>onChange(s)}>{teamName(state,s)}</button>)}
  </div>
}

export function Slots({state,side}){
  const limit=state.market?.squadSize
  return <span className="slots">{limit?Math.max(0,limit-state['team'+side].players.length)+' slots left':'Unlimited slots'}</span>
}