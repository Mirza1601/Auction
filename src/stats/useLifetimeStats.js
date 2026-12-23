import { useCallback, useEffect, useState } from 'react'
import { isSupabaseConfigured, supabase } from '../lib/supabase'
import { DEFAULT_STATS_SETTINGS, normalizeSettings } from './lifetime'

const EMPTY = {
  updatedAt: null,
  matchesCounted: 0,
  settings: DEFAULT_STATS_SETTINGS,
  players: [],
}

function normalizePayload(data) {
  if (!data || !Array.isArray(data.players)) return null
  return {
    updatedAt: data.updatedAt || null,
    matchesCounted: Number(data.matchesCounted) || 0,
    settings: normalizeSettings(data.settings),
    players: data.players,
  }
}

export function useLifetimeStats() {
  const [data, setData] = useState(EMPTY)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const refresh = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      // 1. Prefer Supabase read-only RPC when configured.
      if (isSupabaseConfigured) {
        const { data: rpcData, error: rpcError } = await supabase.rpc('get_lifetime_stats')
        const parsed = !rpcError ? normalizePayload(rpcData) : null
        if (parsed && parsed.players.length > 0) {
          setData(parsed)
          setLoading(false)
          return
        }
      }
      // 2. Fallback to the static whitelisted public snapshot.
      const res = await fetch('/lifetime-stats.json', { cache: 'no-cache' })
      if (!res.ok) throw new Error('Unable to load lifetime stats.')
      const json = await res.json()
      const parsed = normalizePayload(json)
      if (parsed) setData(parsed)
    } catch (err) {
      setError(err?.message || 'Unable to load lifetime stats.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    refresh()
    let channel, broadcast
    if (isSupabaseConfigured) {
      channel = supabase
        .channel('lifetime-stats-feed')
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'lifetime_stats', filter: 'id=eq.1' },
          () => refresh(),
        )
        .subscribe()
    }
    if ('BroadcastChannel' in window) {
      broadcast = new BroadcastChannel('auction_lifetime_stats_sync')
      broadcast.onmessage = () => refresh()
    }
    return () => {
      broadcast?.close()
      if (channel) supabase.removeChannel(channel)
    }
  }, [refresh])

  return { stats: data, loading, error, refresh }
}
