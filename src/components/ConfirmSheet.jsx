import { useEffect, useRef } from 'react'

export default function ConfirmSheet({ title, detail, original, current, action, close }) {
  const dialog = useRef(null)
  const busy = useRef(false)
  const changed = current.revision !== original.revision || current.activePlayerId !== original.activePlayerId ||
    current.currentBid !== original.currentBid || current.currentBidder !== original.currentBidder ||
    current.auctionStatus !== original.auctionStatus ||
    JSON.stringify([current.teamA,current.teamB,current.lastSale]) !== JSON.stringify([original.teamA,original.teamB,original.lastSale])
  useEffect(() => {
    const element=dialog.current
    element.showModal()
    return () => element.close()
  },[])
  function confirm() {
    if (changed || busy.current) return
    busy.current = true
    close()
    action()
  }
  return <dialog className="confirm-sheet" ref={dialog} onCancel={close} aria-labelledby="operation-title">
    <h2 id="operation-title">{title}?</h2>
    <p>{changed ? 'The auction changed. Close and check the latest details.' : detail}</p>
    <button onClick={close} autoFocus>Cancel</button>
    <button disabled={changed} onClick={confirm}>Confirm {title.toLowerCase().replace(/^confirm /,'')}</button>
  </dialog>
}