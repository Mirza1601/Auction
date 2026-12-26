import { label as dayLabel } from '../cards/date'
import React, { useState, useEffect, useRef, useMemo } from 'react'
import { fileHash } from '../ratings/pdf'
import { isSupabaseConfigured, supabase } from '../lib/supabase'
import { checkHealth } from './health'
const reviewKey = 'scoresheet_problems'
let queue = Promise.resolve()
export function useHealth(rows, index, state, players, busy) {
  const health = useMemo(
    () => checkHealth(rows, index, state, players),
    [rows, index, state, players],
  )
  const [failure, setFailure] = useState('')
  const last = useRef('')
  const active = useRef(false)
  useEffect(() => {
    if (busy || !index.matches.size) return
    if (
      isSupabaseConfigured &&
      rows.some((r) => r.matchNumber && !r.voided && !state.games.get(r.hash)?.committed)
    )
      return
    const hashes = [...index.matches.keys()]
    if (health.snapshot?.matchesCounted) active.current = true
    if (!active.current || health.error) return
    // Loading an older export for inspection is not a commit.
    if (isSupabaseConfigured && !rows.some((row) => row.dirty)) return
    const { updatedAt, matchesCounted, players: roster } = health.snapshot
    const payload = { matchesCounted, players: roster, scorecards: health.snapshot.scorecards }
    const key = JSON.stringify([payload, hashes])
    if (key === last.current) return
    last.current = key
    const save = async () => {
      try {
        if (isSupabaseConfigured) {
          const { error } = await supabase.rpc('save_lifetime_stats', { payload, hashes })
          if (error) throw error
        } else
          localStorage.setItem('local_lifetime_stats', JSON.stringify({ ...payload, updatedAt }))
        if ('BroadcastChannel' in window) {
          const ch = new BroadcastChannel('auction_lifetime_stats_sync')
          ch.postMessage('changed')
          setTimeout(() => ch.close(), 1000)
        }
        setFailure('')
      } catch (e) {
        last.current = ''
        setFailure('Public stats update failed. Previous numbers may be stale. ' + e.message)
      }
    }
    queue = queue.then(save, save)
  }, [health, index, busy, rows])
  return { ...health, failure }
}
export function Verify({ row, players, game, update, children }) {
  const [pdf, setPdf] = useState(row.original),
    [url, setUrl] = useState(''),
    [error, setError] = useState('')
  const [reported, report] = useState(() =>
    JSON.parse(localStorage.getItem(reviewKey) || '[]').includes(row.hash),
  )
  useEffect(() => {
    if (!pdf) return
    const src = URL.createObjectURL(pdf)
    setUrl(src)
    return () => URL.revokeObjectURL(src)
  }, [pdf])
  const linked = new Set(Object.values(game.links))
  return (
    <>
      <div className="verify-tools">
        <button
          disabled={reported}
          onClick={() => {
            const list = JSON.parse(localStorage.getItem(reviewKey) || '[]')
            localStorage.setItem(reviewKey, JSON.stringify([...new Set([...list, row.hash])]))
            report(true)
          }}
        >
          {reported ? 'Reported for review' : 'Report a problem'}
        </button>
        <label>
          Played but did not bat, bowl or field
          <select
            multiple
            value={row.attendance || []}
            onChange={(e) =>
              update({ attendance: [...e.target.selectedOptions].map((o) => o.value) })
            }
          >
            {players
              .filter((p) => !linked.has(p.id))
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </select>
        </label>
        <span>
          {row.matchNumber
            ? 'Match ' + row.matchNumber + (row.playedOn ? ' / ' + dayLabel(row.playedOn) : '')
            : 'Choose the match date above before committing.'}
        </span>
        {!pdf && (
          <label>
            Verify original PDF
            <input
              type="file"
              accept=".pdf"
              onChange={async (e) => {
                const file = e.target.files[0]
                if (!file) return
                if ((await fileHash(new Uint8Array(await file.arrayBuffer()))) !== row.hash)
                  return setError('This file does not match the saved hash.')
                setError('')
                setPdf(file)
              }}
            />
          </label>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
      <div className={url ? 'verify-grid' : ''}>
        {url && <iframe title="Original PDF" src={url} />}
        <div>{children}</div>
      </div>
    </>
  )
}
export function DataHealth({ health, rows, open }) {
  const { files, snapshot, total, credited, error, failure, checked } = health
  const reports = JSON.parse(localStorage.getItem(reviewKey) || '[]')
  const bad =
    error ||
    failure ||
    !files.length ||
    files.some(
      (f, i) =>
        f.errors.length ||
        f.missing.length ||
        reports.includes(rows[i].hash) ||
        !['Committed', 'Voided'].includes(f.status),
    )
  const [hidden, hide] = useState(
    () => localStorage.getItem('missing_seen') === rows.map((r) => r.hash).join(),
  )
  const [regular, select] = useState('')
  const ordered = [...(snapshot?.players || [])]
    .filter((p) => p.matches && p.matches < snapshot.matchesCounted)
    .sort((a, b) => b.matches - a.matches)
  const candidate = ordered.find((p) => p.id === regular) || ordered[0]
  const missing = rows.filter(
    (r) =>
      r.committed &&
      !r.voided &&
      candidate &&
      !Object.values(r.links || {}).includes(candidate.id) &&
      !r.attendance?.includes(candidate.id),
  )
  return (
    <section className="data-health">
      <h1>Data Health</h1>
      <strong style={{ color: bad ? '#ff8e97' : '#69e4b4' }}>
        {bad ? 'Review required' : 'Checks passed'}
      </strong>{' '}
      · Last check {new Date(checked).toLocaleString()}
      <p>
        {files.length} files · {snapshot?.matchesCounted} committed and active · {credited} player
        runs / {total} innings runs
      </p>
      <p>
        {files.filter((f) => f.warnings.length).length} files with warnings ·{' '}
        {files.reduce((n, f) => n + f.missing.length, 0)} unresolved references ·{' '}
        {files.filter((f) => f.status === 'Duplicate').length} duplicates
      </p>
      <h2>Reported problems</h2>
      {reports.length ? (
        reports.map((hash) => <p key={hash}>{rows.find((r) => r.hash === hash)?.file || hash}</p>)
      ) : (
        <p>None on this device</p>
      )}
      {candidate && (
        <details open={!hidden}>
          <summary>Check missing appearances</summary>
          <p>Players ordered by appearances. Confirm attendance in the preview.</p>
          <select value={candidate.id} onChange={(e) => select(e.target.value)}>
            {ordered.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} · {p.matches}
              </option>
            ))}
          </select>
          {missing.map((r) => (
            <p key={r.hash}>
              <button onClick={() => open(rows.indexOf(r))}>{r.file}</button>
            </p>
          ))}
          <button
            onClick={() => {
              localStorage.setItem('missing_seen', rows.map((r) => r.hash).join())
              hide(true)
            }}
          >
            Dismiss for this batch
          </button>
        </details>
      )}
      <h2>File ledger</h2>
      {files.map((f, i) => (
        <article key={i}>
          <b>{f.file}</b>
          <p>{f.status}</p>
          {[...f.errors, ...f.missing, ...f.warnings, ...f.checks].map((msg, j) => (
            <p key={j}>{msg}</p>
          ))}
          {rows[i].match && <button onClick={() => open(i)}>Verify</button>}
        </article>
      ))}
    </section>
  )
}
