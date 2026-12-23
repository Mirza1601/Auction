import { useEffect, useState } from 'react'
import { isSupabaseConfigured, supabase } from '../lib/supabase'

const empty = { playerPool: [], bidLog: [], trades: [], auctionHistory: [], auctionStatus: 'upcoming' }
function localSnapshot() {
  try {
    return JSON.parse(localStorage.getItem('auction_nexus_v1')) || empty
  } catch {
    return empty
  }
}

// The public feed only reads. Never display a cached bid as live during a reconnect.
export function useAudienceFeed() {
  const [state, setState] = useState(isSupabaseConfigured ? null : localSnapshot)
  const [connection, setConnection] = useState(navigator.onLine ? 'Reconnecting' : 'Offline')
  useEffect(() => {
    let active = true, generation = 0, pending, channel, broadcast
    function invalidate() {
      generation++
      pending?.abort()
      pending = null
      setConnection(navigator.onLine ? 'Reconnecting' : 'Offline')
    }
    function accept(next) {
      if (!active || !navigator.onLine || document.hidden || !next) return
      generation++
      setState(prev => {
        if ((prev?.revision ?? 0) > (next.revision ?? 0)) return prev
        const current = { ...empty, ...next }
        // Reuse unchanged data from full-row notifications so bids do not rebuild the lists.
        if (prev) {
          for (const key of ['playerPool', 'teamA', 'teamB', 'auctionHistory', 'trades', 'bidLog']) {
            if (JSON.stringify(prev[key]) === JSON.stringify(current[key])) current[key] = prev[key]
          }
          if (prev.market?.runId && current.market?.runId === prev.market.runId)
            current.market.publication = prev.market.publication
          if (current.revision != null && prev.revision === current.revision && prev.market && current.market)
            return prev
        }
        return current
      })
      setConnection('Connected')
    }
    async function refresh() {
      if (!active || !navigator.onLine || document.hidden || pending) return
      if (!isSupabaseConfigured) return accept(localSnapshot())
      const request = generation
      const controller = new AbortController()
      pending = controller
      const timer = setTimeout(() => controller.abort(), 6000)
      try {
        const { data, error } = await supabase.from('auction_state').select('state_json, auction_status')
          .eq('id', 1).abortSignal(controller.signal).single()
        if (error || !data?.state_json) throw error
        if (request === generation) accept({ ...data.state_json, auctionStatus: data.auction_status })
      } catch {
        if (active && request === generation) invalidate()
      } finally {
        clearTimeout(timer)
        if (pending === controller) pending = null
      }
    }
    function resume() {
      invalidate()
      refresh()
    }
    if (isSupabaseConfigured) {
      channel = supabase.channel('audience-feed')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'auction_state', filter: 'id=eq.1' }, ({new: row}) => {
          if (row?.state_json) accept({ ...row.state_json, auctionStatus: row.auction_status })
          else if (active) resume()
        }).subscribe(status => {
          if (!active) return
          if (status === 'SUBSCRIBED') refresh()
          else if (['CLOSED','TIMED_OUT','CHANNEL_ERROR'].includes(status)) resume()
        })
    }
    if ('BroadcastChannel' in window) {
      broadcast = new BroadcastChannel('auction_nexus_sync')
      broadcast.onmessage = ({data}) => { if (Array.isArray(data?.playerPool)) accept(data) }
    }
    document.addEventListener('visibilitychange', resume)
    for (const event of ['online', 'offline', 'pageshow']) window.addEventListener(event, resume)
    refresh()
    const timer = isSupabaseConfigured ? setInterval(refresh, 2500) : null
    return () => {
      active = false
      clearInterval(timer)
      pending?.abort()
      broadcast?.close()
      if (channel) supabase.removeChannel(channel)
      document.removeEventListener('visibilitychange', resume)
      for (const event of ['online', 'offline', 'pageshow']) window.removeEventListener(event, resume)
    }
  }, [])
  return {state, connection}
}