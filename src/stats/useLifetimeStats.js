import { applyDays } from '../cards/model'
import { useCallback, useEffect, useRef, useState } from 'react'
import { isSupabaseConfigured, supabase } from '../lib/supabase'
import { DEFAULT_STATS_SETTINGS, summarize } from './lifetime'
const EMPTY = { updatedAt: null, matchesCounted: 0, settings: DEFAULT_STATS_SETTINGS, players: [] }
export function useLifetimeStats() {
  const [stats, set] = useState(EMPTY),
    [loading, load] = useState(true),
    [error, fail] = useState(null)
  const version = useRef(0)
  const refresh = useCallback(async () => {
    const current = ++version.current
    try {
      let data
      if (isSupabaseConfigured) {
        const res = await supabase.rpc('get_lifetime_stats', {}, { get: true })
        if (res.error) throw res.error
        data = res.data
        if (data) {
          const days = await supabase.rpc('scorecards', { brief: true }, { get: true })
          if (days.data?.cards) {
            data = applyDays(data, days.data)
          }
        }
      } else {
        const cached = localStorage.getItem('local_lifetime_stats')
        data = cached
          ? JSON.parse(cached)
          : await (await fetch('/lifetime-stats.json', { cache: 'no-cache' })).json()
      }
      if (current !== version.current) return
      if (!data)
        set({ ...EMPTY, settings: { ...DEFAULT_STATS_SETTINGS, lifetime_stats_public: false } })
      else
        set({
          ...EMPTY,
          updatedAt: data.updatedAt,
          scorecards: data.scorecards || [],
          publication: isSupabaseConfigured
            ? data.publication
            : JSON.parse(localStorage.getItem('auction_nexus_v1') || 'null')?.market?.publication,
          matchesCounted: data.matchesCounted,
          players: data.players.map((p) => summarize(p)),
        })
      fail(null)
    } catch (e) {
      if (current === version.current) {
        set(EMPTY)
        fail('Stats unavailable. ' + e.message)
      }
    } finally {
      if (current === version.current) load(false)
    }
  }, [])
  useEffect(() => {
    refresh()
    const channel =
      'BroadcastChannel' in window ? new BroadcastChannel('auction_lifetime_stats_sync') : null
    if (channel) channel.onmessage = refresh
    const timer = isSupabaseConfigured
      ? setInterval(() => {
          if (!document.hidden) refresh()
        }, 10000)
      : null
    const changed = (e) => {
      if (e.key === 'local_lifetime_stats') refresh()
    }
    window.addEventListener('storage', changed)
    window.addEventListener('focus', refresh)
    return () => {
      version.current++
      window.removeEventListener('storage', changed)
      clearInterval(timer)
      channel?.close()
      window.removeEventListener('focus', refresh)
    }
  }, [refresh])
  return { stats, loading, error, refresh }
}
