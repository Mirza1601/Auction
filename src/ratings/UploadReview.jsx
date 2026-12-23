import React, { useState, useRef, useEffect, useMemo } from 'react'
import { fromCSV, toCSV, restoreIdentities } from './csv'
import { parsePages, review } from './scorecard'
import { checkDuplicate } from './drafts'
import { fileHash, readPages } from './pdf'
import { useDrafts } from './useDrafts'
import { Ratings, Settings } from './Ratings'
import NameReview from './NameReview'
import { applyNameBackup, catalog, collect, resolve, loadBook } from './identities'
import { supabase, isSupabaseConfigured } from '../lib/supabase'
import './review.css'

const status = (row) => row.check?.status || 'Failed'
const annotate = (row, tolerance) => ({ ...row, check: review(row.match, tolerance) })
const label = (key) =>
  ({
    teamA: 'Team A',
    teamB: 'Team B',
    lb: 'Leg byes',
    wd: 'Wides',
    nb: 'No-balls',
    p: 'Penalty',
    text: 'Dismissal',
    sr: 'SR',
    er: 'ER',
    totalLine: 'Total line',
    overs: 'Overs',
    over: 'Over',
  })[key] || key

function Fields({ record, keys, change }) {
  return (
    <div className="sheet-fields">
      {keys.map((k) => {
        const numeric = typeof record[k] === 'number' || record[k] === null
        return (
          <label key={k} className={numeric ? 'small' : ''}>
            {label(k)}
            <input
              type={numeric ? 'number' : 'text'}
              min={numeric ? 0 : undefined}
              value={record[k] ?? ''}
              onChange={(e) =>
                change(
                  k,
                  numeric ? (e.target.value === '' ? null : Number(e.target.value)) : e.target.value,
                )
              }
            />
          </label>
        )
      })}
    </div>
  )
}

function Preview({ row, edit, save, busy, game, commit }) {
  const { match, check } = row
  return (
    <div className="sheet-preview">
      <Fields
        record={match}
        keys={['teamA', 'teamB', 'result']}
        change={(k, v) =>
          edit((m) => {
            m[k] = v
          })
        }
      />
      {match.innings.map((inn, index) => {
        const c = check.checks[index]
        const update = (fn) => edit((m) => fn(m.innings[index]))
        return (
          <section key={index}>
            <h3>
              {index + 1} · {inn.team} &nbsp; {inn.runs}–{inn.wickets} ({inn.overs})
            </h3>
            <p>
              {c.batRuns} batting + {inn.extras.total} extras · {c.confirmedOuts} confirmed outs ·{' '}
              {c.legal ?? '—'} legal balls · {c.bowlBalls} bowler balls
            </p>
            <Fields
              record={inn}
              keys={['team', 'runs', 'wickets', 'overs', 'totalLine']}
              change={(k, v) =>
                update((i) => {
                  i[k] = v
                })
              }
            />
            <h4>Extras</h4>
            <Fields
              record={inn.extras}
              keys={Object.keys(inn.extras)}
              change={(k, v) =>
                update((i) => {
                  i.extras[k] = v
                })
              }
            />
            {['batting', 'bowling', 'falls'].map((group) => (
              <div key={group}>
                <h4>{group === 'falls' ? 'Fall of wickets' : group}</h4>
                {inn[group].map((record, j) => (
                  <Fields
                    key={j}
                    record={record}
                    keys={Object.keys(record)}
                    change={(k, v) =>
                      update((i) => {
                        i[group][j][k] = v
                      })
                    }
                  />
                ))}
              </div>
            ))}
          </section>
        )
      })}
      {row.pages && (
        <details>
          <summary>Original PDF text</summary>
          {row.pages.map((p, n) => (
            <pre key={n}>
              Page {n + 1}
              {'\n'}
              {p.join('\n')}
            </pre>
          ))}
        </details>
      )}
      <button disabled={busy || !!check.errors.length} onClick={save}>
        Export match CSV
      </button>
      <button disabled={!game.ready || game.committed} onClick={commit}>
        Commit match
      </button>
      {game.missing > 0 && 'Resolve names before committing.'}
      {row.notice && <p role="status">{row.notice}</p>}
    </div>
  )
}

export default function UploadReview({ close, pool, auction, updateAuction }) {
  const [tab, setTab] = useState(
    auction.market?.publication?.status === 'published' ? 'Ratings' : 'Upload & Review',
  )
  const [book, setBook] = useState(loadBook)
  const [master, setMaster] = useState([])
  const [source, setSource] = useState(
    isSupabaseConfigured ? 'Checking master library…' : 'Using auction pool and local profiles',
  )
  useEffect(() => {
    if (!isSupabaseConfigured) return
    let active = true
    supabase
      .from('master_players')
      .select('id,name')
      .order('name')
      .then(({ data, error }) => {
        if (!active) return
        if (error) setSource('Master library unavailable. Using auction pool and local profiles.')
        else {
          setMaster(data)
          setSource(data.length + ' master profiles loaded')
        }
      })
    return () => {
      active = false
    }
  }, [])
  const [rows, setRows] = useState([])
  const players = useMemo(() => {
    // Keep reviewed labels when the live library gives two profiles the same display name.
    const directory = book.directory || []
    const duplicates = new Set(
      master.filter((p, i) => master.some((q, j) => i !== j && q.name === p.name)).map((p) => p.id),
    )
    const labels = directory.filter((p) => duplicates.has(p.id))
    return catalog([...directory, ...master, ...labels], pool, book.created)
  }, [master, pool, book])
  const index = useMemo(() => collect(rows), [rows])
  const state = useMemo(() => resolve(index, book, players), [index, book, players])
  const [busy, setBusy] = useState('')
  const [info, setInfo] = useState('')
  const [open, setOpen] = useState(null)
  const draft = useDrafts(index, state, players, book, busy, setBook)
  const tolerance = draft.settings.ball_tolerance
  useEffect(() => {
    setRows((old) => old.map((r) => (r.match ? annotate(r, tolerance) : r)))
  }, [tolerance])
  const input = useRef(null)
  async function upload(files) {
    if (busy || !files.length) return
    const list = [...rows]
    try {
      setBusy('Opening files…')
      let pdf
      for (const [n, file] of files.entries()) {
        setBusy('Reading ' + (n + 1) + ' / ' + files.length + ' · ' + file.name)
        try {
          if (/\.csv$/i.test(file.name)) {
            const text = await file.text()
            if (text.trimStart().startsWith('record,key,name,time,action,')) {
              setBook(applyNameBackup(restoreIdentities(text), book.revision))
              continue
            }
            for (const row of fromCSV(text)) {
              try {
                checkDuplicate(list, row.hash)
                list.push(annotate(row, tolerance))
              } catch (e) {
                list.push({ file: row.file, error: e.message })
              }
            }
            setRows([...list])
            continue
          }
          if (!pdf) {
            pdf = await import('pdfjs-dist/build/pdf.mjs')
            pdf.GlobalWorkerOptions.workerSrc = (
              await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
            ).default
          }
          const bytes = new Uint8Array(await file.arrayBuffer())
          const hash = await fileHash(bytes)
          checkDuplicate(list, hash)
          const pages = await readPages(pdf, bytes)
          const match = parsePages(pages)
          list.push(annotate({ file: file.name, hash, pages, match, dirty: true }, tolerance))
        } catch (e) {
          list.push({ file: file.name, error: e.message })
        }
        setRows([...list])
      }
    } catch (e) {
      setInfo(e.message)
    } finally {
      setBusy('')
    }
  }

  function toggleVoid(n) {
    setRows((old) =>
      old.map((r, j) => (n === j ? { ...r, voided: !r.voided, dirty: true, notice: '' } : r)),
    )
  }

  async function reparse(n, file) {
    if (!file) return
    try {
      setBusy('Re-reading original PDF…')
      const bytes = new Uint8Array(await file.arrayBuffer())
      if ((await fileHash(bytes)) !== rows[n].hash)
        throw Error('Choose the original PDF for this match.')
      const pdf = await import('pdfjs-dist/build/pdf.mjs')
      pdf.GlobalWorkerOptions.workerSrc = (
        await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
      ).default
      const pages = await readPages(pdf, bytes)
      const match = parsePages(pages)
      if (
        !window.confirm(
          'Replace the local preview with the printed rows? Corrections and split assignments for this match will need review again.',
        )
      )
        return
      setRows((old) =>
        old.map((r, j) =>
          n === j ? annotate({ file: r.file, hash: r.hash, pages, match, dirty: true }, tolerance) : r,
        ),
      )
      setOpen(n)
      setInfo('')
      setTab('Upload & Review')
    } catch (e) {
      setInfo(e.message)
    } finally {
      setBusy('')
    }
  }

  function edit(index, change) {
    const match = structuredClone(rows[index].match)
    change(match)
    setRows(
      rows.map((r, j) =>
        j === index
          ? annotate(
              { ...r, match, links: {}, voided: false, committed: false, dirty: true, notice: '' },
              tolerance,
            )
          : r,
      ),
    )
  }

  function commit(indices) {
    setRows(
      rows.map((r, i) => {
        const game = state.games.get(r.hash)
        if (!indices.includes(i) || !game?.ready) return r
        return {
          ...r,
          links: game.links,
          committed: true,
          dirty: true,
          notice: 'Committed locally. Export the CSV to keep this decision.',
        }
      }),
    )
  }

  function save(indices) {
    try {
      const csv = toCSV(
        indices.map((i) => {
          const r = rows[i],
            game = state.games.get(r.hash)
          return { ...r, links: game.links, committed: game.committed }
        }),
        tolerance,
      )
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
      const a = document.createElement('a')
      a.href = url
      a.download = 'scoresheets.csv'
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 30000)
      setRows(
        rows.map((r, n) =>
          indices.includes(n) ? { ...r, dirty: false, notice: 'CSV download requested' } : r,
        ),
      )
      setInfo('')
    } catch (e) {
      setInfo(e.message)
    }
  }

  const canCommit = rows.flatMap((r, n) => {
    const game = state.games.get(r.hash)
    return game?.ready && !game.committed ? [n] : []
  })
  const ready = rows.flatMap((r, n) => (r.check && !r.check.errors.length ? [n] : []))
  return (
    <main className="sheets">
      <button
        disabled={!!busy}
        onClick={() => {
          if (!rows.some((r) => r.dirty) || window.confirm('Leave and discard unsaved previews?'))
            close()
        }}
      >
        ← Auction
      </button>
      <nav className="identity-controls">
        {['Upload & Review', 'Name Review', 'Names', 'Matches', 'Ratings', 'Settings'].map((t) => (
          <button disabled={!!busy} key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>
            {t}
            {t === 'Name Review' ? ' (' + state.pending.size + ')' : ''}
          </button>
        ))}
      </nav>
      {(!auction.market || tab !== 'Ratings' || rows.length > 0) && (
        <p>
          {source} · {index.ordered.length} names ·{' '}
          {rows.filter((r) => state.games.get(r.hash)?.committed && !r.voided).length} committed matches
        </p>
      )}
      {draft.error && <p className="issue">{draft.error}</p>}
      {tab === 'Ratings' ? (
        <Ratings draft={draft} state={auction} setState={updateAuction} />
      ) : tab === 'Settings' ? (
        <Settings draft={draft} />
      ) : tab === 'Matches' ? (
        <>
          <h1>Matches</h1>
          <p>Void or restore a match to rebuild the draft. Export your updated CSV to keep changes.</p>
          {info && (
            <p role="alert" className="issue">
              {info}
            </p>
          )}
          <button disabled={!!busy || !ready.length} onClick={() => save(ready)}>
            Export scoresheets CSV
          </button>
          {rows.map((r, n) => {
            const game = state.games.get(r.hash)
            return (
              <article key={n}>
                <b>{r.file}</b>
                <p>
                  {r.error ||
                    (r.voided
                      ? 'Voided'
                      : game?.committed
                        ? 'Committed'
                        : game?.ready
                          ? 'Ready to commit'
                          : 'Needs review')}
                </p>
                {game && (
                  <>
                    <button
                      disabled={!!busy}
                      onClick={() => {
                        setTab('Upload & Review')
                        setOpen(n)
                      }}
                    >
                      Review
                    </button>
                    {game.committed && (
                      <button disabled={!!busy} onClick={() => toggleVoid(n)}>
                        {r.voided ? 'Restore match' : 'Void match'}
                      </button>
                    )}
                    <label>
                      Re-parse original PDF{' '}
                      <input
                        type="file"
                        accept=".pdf"
                        disabled={!!busy}
                        onChange={(e) => {
                          reparse(n, e.target.files[0])
                          e.target.value = ''
                        }}
                      />
                    </label>
                  </>
                )}
              </article>
            )
          })}
        </>
      ) : tab !== 'Upload & Review' ? (
        <NameReview key={tab} {...{ tab, index, book, setBook, rows, setRows, players, state, draft }} />
      ) : (
        <>
          <h1>Upload &amp; Review</h1>
          <p>
            For the reviewed batch, select <b>player-names.csv</b> and <b>scoresheets-linked.csv</b>{' '}
            together, then open Ratings.
          </p>
          <p>
            Files are processed on this device. Export a CSV to keep your changes. Reloading clears this
            preview.
          </p>
          {info && <p className="issue">{info}</p>}
          <button
            className="drop"
            disabled={!!busy}
            onClick={() => input.current.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault()
              upload([...e.dataTransfer.files])
            }}
          >
            {busy || 'Drop scoresheet PDFs or a saved CSV here, or choose files'}
          </button>
          <input
            hidden
            type="file"
            accept="application/pdf,.pdf,text/csv,.csv"
            multiple
            ref={input}
            onChange={(e) => {
              upload([...e.target.files])
              e.target.value = ''
            }}
          />
          <div className="counts">
            {['Parsed', 'Parsed with warnings', 'Failed'].map((k) => (
              <strong key={k}>
                {rows.filter((r) => status(r) === k).length} {k}
              </strong>
            ))}
            <button disabled={!!busy || !canCommit.length} onClick={() => commit(canCommit)}>
              Commit {canCommit.length} ready matches
            </button>
            <button disabled={!!busy || !ready.length} onClick={() => save(ready)}>
              Export {ready.length} matches to CSV
            </button>
          </div>
          {rows.map((row, n) => (
            <article key={n}>
              <button
                className="sheet-title"
                aria-expanded={open === n}
                disabled={!row.match || !!busy}
                onClick={() => setOpen(open === n ? null : n)}
              >
                <span>
                  {row.match ? '▸ ' : ''}
                  {row.file}
                </span>
                <b>
                  {status(row)} {row.dirty ? '· Unsaved' : row.match ? '· CSV' : ''}
                </b>
              </button>
              {row.match && (
                <p>
                  {row.match.innings
                    .map((i) => i.team + ' ' + i.runs + '-' + i.wickets + ' (' + i.overs + ')')
                    .join('  /  ')}{' '}
                  · {row.match.result}
                </p>
              )}
              {row.match && (
                <p className="resolution">
                  {row.voided
                    ? 'Voided'
                    : state.games.get(row.hash).committed
                      ? 'Committed'
                      : state.games.get(row.hash).ready
                        ? 'Ready to commit'
                        : state.games.get(row.hash).missing +
                          ' unresolved references · Check names and validation'}
                </p>
              )}
              {row.error && <p className="issue">{row.error}</p>}
              {row.check?.errors.map((e, j) => (
                <p className="issue" key={j}>
                  {e}
                </p>
              ))}
              {row.check?.warnings.map((e, j) => (
                <p className="warn" key={j}>
                  {e}
                </p>
              ))}
              {open === n && row.match && (
                <fieldset disabled={!!busy}>
                  <Preview
                    game={state.games.get(row.hash)}
                    commit={() => commit([n])}
                    row={row}
                    edit={(fn) => edit(n, fn)}
                    save={() => save([n])}
                    busy={!!busy}
                  />
                </fieldset>
              )}
            </article>
          ))}
        </>
      )}
    </main>
  )
}
