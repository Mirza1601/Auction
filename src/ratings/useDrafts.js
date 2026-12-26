import { bookKey, loadBook } from './identities.js'
import { pricingDefaults, priceLakh } from './pricing.js'
import { useEffect, useRef, useState } from 'react'
import { calculateV2 as calculate } from './v2.js'
import { defaults, validateSettings, validateProfile } from './engine.js'

const configKey = 'auction_impact_preferences_v2'
function initial() {
  try {
    const config = JSON.parse(localStorage.getItem(configKey))
    const legacy = config ? null : JSON.parse(localStorage.getItem('auction_rating_preferences_v1'))
    const settings = { ...defaults, ...config?.settings }
    const profiles = config?.profiles || legacy?.profiles || {}
    validateSettings(settings)
    Object.values(profiles).forEach(validateProfile)
    return { settings, profiles }
  } catch {
    return { settings: defaults, profiles: {} }
  }
}
// Append only, including runs from the previous engine. Store derived impact
// components separately from the source rows, which stay in the user's CSV.
function archive(value) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('auction_rating_drafts_v1', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('runs', { autoIncrement: true })
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result,
        tx = db.transaction('runs', value ? 'readwrite' : 'readonly'),
        store = tx.objectStore('runs')
      const req = value ? store.add(value) : store.getAll()
      tx.oncomplete = () => {
        db.close()
        resolve(value || req.result.reverse())
      }
      tx.onabort = () => {
        db.close()
        reject(tx.error)
      }
    }
  })
}
export function useDrafts(index, state, players, book, busy, setBook) {
  const [config, setConfig] = useState(initial)
  const [runs, setRuns] = useState([])
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState('')
  const [counter, setCounter] = useState(0)
  const signature = useRef('')
  const last = useRef(null)
  const { settings, profiles } = config
  useEffect(() => {
    let active = true
    archive()
      .then((old) => {
        if (active) {
          last.current = old[0]
          // Backfill a price preview on screen only. Keep legacy archives unchanged.
          setRuns(
            old.map((run) =>
              run.version === 2 && run.settings.min_lakh == null
                ? {
                    ...run,
                    settings: { ...pricingDefaults, ...run.settings },
                    ratings: run.ratings.map((p) => ({
                      ...p,
                      basePriceLakh: priceLakh(p.overall),
                    })),
                  }
                : run,
            ),
          )
        }
      })
      .catch((e) => {
        if (active) setError('Archive unavailable. ' + e.message)
      })
      .finally(() => {
        if (active) setLoaded(true)
      })
    return () => {
      active = false
    }
  }, [])
  useEffect(() => {
    if (!loaded || busy || !index.matches.size) return
    const included = [...index.matches].filter(
      ([hash, g]) => state.games.get(hash).committed && !g.row.voided,
    )
    if (
      !included.length &&
      !signature.current &&
      ![...index.matches.values()].some((g) => g.row.voided)
    )
      return
    const next = JSON.stringify([
      included.map(([hash, g]) => [
        hash,
        g.row.match,
        g.row.attendance,
        g.row.playedOn,
        state.games.get(hash).links,
      ]),
      players,
      book.pureBatters,
      config,
      counter,
    ])
    if (signature.current === next) return
    const calc = calculate(index, state, players, book, settings, profiles, last.current?.ratings)
    signature.current = next
    const { included: matches, ratings, events, constants, health, history } = calc
    const draft = {
      id: crypto.randomUUID(),
      version: 2,
      engine: 'V2',
      status: 'draft',
      createdAt: new Date().toISOString(),
      settings,
      profiles,
      included: matches,
      ratings,
      events,
      constants,
      health,
      history,
    }
    last.current = draft
    setRuns((old) => [draft, ...old])
    archive(draft).catch((e) => setError('Draft available in this tab only. ' + e.message))
  }, [index, state, players, book, settings, profiles, config, counter, loaded, busy])
  function saveConfig(next, role) {
    validateSettings(next.settings)
    Object.values(next.profiles).forEach(validateProfile)
    if (role && !!book.pureBatters?.includes(role.id) !== role.pureBatter) {
      if (loadBook().revision !== book.revision)
        throw Error('Names changed in another tab. Reload first.')
      const ids = new Set(book.pureBatters)
      if (role.pureBatter) ids.add(role.id)
      else ids.delete(role.id)
      const updated = { ...book, pureBatters: [...ids], revision: book.revision + 1 }
      localStorage.setItem(bookKey, JSON.stringify(updated))
      setBook(updated)
    }
    localStorage.setItem(configKey, JSON.stringify(next))
    setConfig(next)
  }
  const run = runs[0]?.version === 2 ? runs[0] : null
  return {
    run,
    runs,
    history: run?.history,
    settings,
    profiles,
    saveConfig,
    error,
    loaded,
    recalculate: () => setCounter((n) => n + 1),
    active: !!signature.current,
  }
}
