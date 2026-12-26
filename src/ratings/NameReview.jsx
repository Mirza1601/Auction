import { useCompact } from '../components/LiveLot'
import { applyNameBackup } from './identities.js'
import {calculateV2 as calculate} from './v2.js'
import { stars } from './engine.js'
import { identityCSV, restoreIdentities } from './csv.js'
import React, { useState } from 'react'
import { suggest, exactChanges, totals, propose, bookKey, loadBook } from './identities.js'

const display = (g) => [...g.raw].join(' / ')
const playerLabel = (p) => p.name + ' · ' + p.id + (p.from_scoresheet ? ' · From scoresheet' : '')
const makePlayer = (name) => ({
  name: name.trim(),
  id: 'sheet_' + crypto.randomUUID(),
  from_scoresheet: true,
})
const groupByMatch = (g) => [...g.games].map((hash) => g.refs.filter((r) => r.hash === hash))

function Picker({ players, value, change, empty, label }) {
  return (
    <select aria-label={label} value={value} onChange={(e) => change(e.target.value)}>
      <option value="">{empty}</option>
      {players.map((p) => (
        <option value={p.id} key={p.id}>
          {playerLabel(p)}
        </option>
      ))}
    </select>
  )
}

function Evidence({ group, choices, assignments, setAssignments }) {
  return groupByMatch(group).map((refs) => {
    const first = refs[0]
    return (
      <section key={first.hash}>
        <b>{first.file}</b>
        {[0, 1].map((side) => {
          const sideRefs = refs.filter((r) => r.side === side)
          if (!sideRefs.length) return null
          const r = sideRefs[0]
          return (
            <div key={side}>
              <p>
                {r.team} vs {r.opponent} · Teammates:{' '}
                {[...r.teammates].filter((n) => !group.raw.has(n)).join(', ') || '—'}
              </p>
              {choices &&
                sideRefs.length > 1 &&
                ['batting', 'bowling'].every(
                  (kind) => sideRefs.filter((ref) => ref.kind === kind).length < 2,
                ) && (
                  <select
                    aria-label={'Assign all lines for ' + r.team}
                    value=""
                    onChange={(e) => {
                      const value = e.target.value
                      if (value)
                        setAssignments((old) => ({
                          ...old,
                          ...Object.fromEntries(
                            sideRefs.map((ref) => [ref.hash + '/' + ref.slot, value]),
                          ),
                        }))
                    }}
                  >
                    <option value="">Assign all these lines…</option>
                    {choices.map((name, i) => (
                      <option key={i} value={String(i)}>
                        {name || 'Player ' + (i + 1)}
                      </option>
                    ))}
                  </select>
                )}
              {sideRefs.map((ref) => {
                const slot = ref.hash + '/' + ref.slot
                return (
                  <div className="appearance" key={slot}>
                    <span>
                      {ref.raw} · {ref.kind} · {ref.line}
                    </span>
                    {choices && (
                      <select
                        aria-label={slot}
                        value={assignments[slot] ?? ''}
                        onChange={(e) => setAssignments((old) => ({ ...old, [slot]: e.target.value }))}
                      >
                        <option value="">Assign appearance</option>
                        {choices.map((name, i) => (
                          <option key={i} value={String(i)}>
                            {name || 'Player ' + (i + 1)}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                )
              })}
            </div>
          )
        })}
      </section>
    )
  })
}

function Editor({ group, players, index, book, preview }) {
  const key = group.key
  const saved = book.aliases[key] || []
  const suggestion = suggest(key, players)
  const required = group.required > 1 || saved.length > 1
  const [mode, setMode] = useState(required || saved.length > 1 ? 'split' : 'map')
  const [id, setId] = useState(saved[0] || suggestion.best?.id || '')
  const [name, setName] = useState([...group.raw][0] || key)
  const [target, setTarget] = useState('')
  const [people, setPeople] = useState(() =>
    Array.from({ length: Math.max(2, saved.length, group.required) }, (_, i) => ({
      id: saved[i] || '',
      name: '',
    })),
  )
  const [assignments, setAssignments] = useState(() => {
    const result = {}
    if (saved.length > 1)
      for (const r of group.refs) {
        const pos = saved.indexOf(index.matches.get(r.hash).row.links?.[r.slot])
        if (pos !== -1) result[r.hash + '/' + r.slot] = String(pos)
      }
    return result
  })
  const [error, setError] = useState('')
  const playerName = (id) => players.find((p) => p.id === id)?.name || id
  const targetIds = book.aliases[target] || []
  const previous = book.audit.filter((a) => a.key === key && a.action === 'Split').at(-1)
  function submit() {
    try {
      const created = []
      function create(text) {
        if (!text.trim()) throw Error('Enter a display name.')
        const p = makePlayer(text)
        created.push(p)
        return p.id
      }
      if (mode === 'split') {
        const ids = people.map((p) => p.id || create(p.name))
        const links = Object.fromEntries(
          Object.entries(assignments).map(([slot, index]) => [slot, index === '' ? null : ids[index]]),
        )
        preview([{ key, ids, assignments: links }], created, 'Split')
      } else if (mode === 'merge') {
        if (!target) throw Error('Choose another spelling.')
        const selected = targetIds[0] || id
        if (!selected) throw Error('Choose the common player.')
        preview(
          [...new Set([key, target])].map((key) => ({ key, ids: [selected] })),
          [],
          'Merge',
        )
      } else {
        const selected = mode === 'create' ? create(name) : id
        if (!selected) throw Error('Select a player.')
        preview([{ key, ids: [selected] }], created, mode === 'create' ? 'Create' : 'Map')
      }
    } catch (e) {
      setError(e.message)
    }
  }
  return (
    <div className="identity-editor">
      <div className="identity-controls">
        <select
          aria-label="Decision"
          value={mode}
          onChange={(e) => {
            setMode(e.target.value)
            setError('')
          }}
        >
          {!required && (
            <>
              <option value="map">Map to player</option>
              <option value="create">Create player</option>
              <option value="merge">Merge spellings</option>
            </>
          )}
          <option value="split">Split identities</option>
        </select>
        {mode === 'merge' && (
          <select aria-label="Other spelling" value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="">Merge with…</option>
            {index.ordered
              .filter((g) => g.key !== key && g.required === 1 && !(book.aliases[g.key]?.length > 1))
              .sort(
                (a, b) =>
                  Number(group.lookalikes.includes(b.key)) - Number(group.lookalikes.includes(a.key)),
              )
              .map((g) => (
                <option value={g.key} key={g.key}>
                  {display(g)}
                </option>
              ))}
          </select>
        )}
        {(mode === 'map' || (mode === 'merge' && !targetIds.length)) && (
          <Picker players={players} value={id} label="Map to" change={setId} empty="Choose player" />
        )}
        {mode === 'merge' && !!targetIds.length && <b>→ {playerName(targetIds[0])}</b>}
        {mode === 'create' && (
          <input aria-label="Display name" value={name} onChange={(e) => setName(e.target.value)} />
        )}
      </div>
      {mode === 'split' ? (
        <>
          <p>
            Choose an existing profile or enter a new display name for each person. Assign every line
            separately.
          </p>
          {previous && (
            <p>
              Earlier assignments ·{' '}
              {Object.entries(previous.counts)
                .map(([id, count]) => playerName(id) + ' (' + count + ' lines)')
                .join(', ')}
            </p>
          )}
          {people.map((person, i) => (
            <div className="identity-controls" key={i}>
              <b>Player {i + 1}</b>
              <Picker
                label={'Player ' + (i + 1)}
                players={players}
                value={person.id}
                change={(id) => setPeople(people.map((p, j) => (j === i ? { ...p, id } : p)))}
                empty="Create new player"
              />
              {!person.id && (
                <input
                  value={person.name}
                  placeholder="Display name"
                  onChange={(e) =>
                    setPeople(people.map((p, j) => (j === i ? { ...p, name: e.target.value } : p)))
                  }
                />
              )}
            </div>
          ))}
          <button onClick={() => setPeople([...people, { id: '', name: '' }])}>+ Add person</button>
          {people.length > Math.max(2, group.required) && (
            <button
              onClick={() => {
                setPeople(people.slice(0, -1))
                setAssignments(
                  Object.fromEntries(
                    Object.entries(assignments).filter(([, i]) => i !== String(people.length - 1)),
                  ),
                )
              }}
            >
              Remove last person
            </button>
          )}
          <p>{group.refs.filter((r) => !assignments[r.hash + '/' + r.slot]).length} unassigned lines</p>
          <Evidence
            group={group}
            choices={people.map((p) => (p.id ? playerName(p.id) + ' · ' + p.id : p.name))}
            assignments={assignments}
            setAssignments={setAssignments}
          />
        </>
      ) : (
        <details>
          <summary>Match lines &amp; teammates</summary>
          <Evidence group={group} />
        </details>
      )}
      {error && <p className="issue">{error}</p>}
      <button onClick={submit}>Preview decision</button>
    </div>
  )
}

function Impact({ proposal, index, cancel, confirm, draft }) {
  const { previous, result, available, changes, book } = proposal
  // Preview the full recalculation after re-committing valid, previously committed matches.
  const hypothetical = {
    games: new Map(
      [...result.games].map(([hash, game]) => [
        hash,
        { ...game, committed: game.ready && previous.games.get(hash).committed },
      ]),
    ),
  }
  const projected = calculate(index, hypothetical, available, book, draft.settings, draft.profiles)
  const affected = new Set(changes.flatMap((c) => [...c.ids, ...(proposal.old.aliases[c.key] || [])]))
  function summary(state, id) {
    const t = totals(index, state, id)
    return [t.matches, t.runs, t.balls, t.wickets, t.fielding].join(' / ')
  }
  return (
    <article role="dialog" aria-label="Check changes" className="impact">
      <h2>Check changes</h2>
      {book.audit.slice(-changes.length).map((a) => (
        <p key={a.key}>
          <b>{a.key}</b> · {a.before.join(', ') || 'Unlinked'} → {a.after.join(', ') || 'Unlinked'}
        </p>
      ))}
      <p>Loaded matches / runs / balls faced / wickets / fielding credits</p>
      {[...affected].map((id) => (
        <p key={id}>
          <b>{available.find((p) => p.id === id)?.name || id}</b> · {summary(previous, id)} →{' '}
          {summary(result, id)}
          {draft.active && (
            <>
              {' '}
              · Overall {stars(draft.run?.ratings.find((p) => p.id === id)?.overall)} →{' '}
              {stars(projected.ratings.find((p) => p.id === id)?.overall)}
            </>
          )}
        </p>
      ))}
      <p>
        The projection includes previously committed matches that remain valid. Recommit affected matches
        to include them in your actual draft.
      </p>
      <button onClick={confirm}>Confirm changes</button>
      <button onClick={cancel}>Cancel</button>
    </article>
  )
}

export default function NameReview({ tab, index, book, setBook, rows, setRows, players, state, draft }) {
  const [open, setOpen] = useState('')
  const [query, setQuery] = useState('')
  const [proposal, setProposal] = useState(null)
  const [error, setError] = useState('')
  const phone = useCompact('(max-width: 599px)') && tab === 'Name Review'
  const [cursor, setCursor] = useState(0)
  const [showAll, setShowAll] = useState(false)
  const exact = exactChanges(index, book, players)
  const matchesQuery = (g) =>
    [g.key, ...g.raw, ...(book.aliases[g.key] || [])]
      .join(' ')
      .toLowerCase()
      .includes(query.trim().toLowerCase())
  const groups =
    tab === 'Names'
      ? Object.keys(book.aliases)
          .sort()
          .map(
            (key) =>
              index.groups.get(key) || {
                key,
                raw: new Set([key]),
                refs: [],
                teams: new Set(),
                roles: new Set(),
                games: new Set(),
                lookalikes: [],
                required: 1,
              },
          )
      : index.ordered.filter((g) => showAll || state.pending.has(g.key))
  const filtered = groups.filter(matchesQuery)
  const position = Math.max(0, Math.min(cursor, filtered.length - 1))
  function page(n) {
    setCursor(n)
    setOpen('')
    setError('')
  }
  function backup() {
    const url = URL.createObjectURL(
      new Blob([identityCSV({ ...book, directory: players.filter((p) => !p.from_scoresheet) })], {
        type: 'text/csv;charset=utf-8',
      }),
    )
    const a = document.createElement('a')
    a.href = url
    a.download = 'player-names.csv'
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 30000)
  }
  async function restore(file) {
    if (!file) return
    try {
      const next = restoreIdentities(await file.text())
      setBook(applyNameBackup(next, book.revision))
      setError('')
    } catch (e) {
      setError(e.message)
    }
  }
  function preview(changes, created, action) {
    setError('')
    try {
      const next = propose(rows, book, players, changes, created, action)
      setProposal({ ...next, changes, old: book })
      window.scrollTo(0, 0)
    } catch (e) {
      setError(e.message)
    }
  }
  function confirm() {
    try {
      if (loadBook().revision !== book.revision)
        throw Error('Names changed in another tab. Export your CSV and reload.')
      localStorage.setItem(bookKey, JSON.stringify(proposal.book))
      setBook(proposal.book)
      setRows(proposal.rows)
      setProposal(null)
      setOpen('')
      setError('')
    } catch (e) {
      setError(e.message)
    }
  }
  return (
    <>
      <h1>{tab}</h1>
      <p>
        Aliases, new profile names and the decision log stay in this browser. Export the scoresheet CSV
        to keep appearance assignments and match status.
      </p>
      {tab === 'Names' && (
        <div className="identity-controls">
          <button disabled={!book.audit.length} onClick={backup}>
            Download names backup
          </button>
          {!proposal && (
            <label>
              Restore names CSV{' '}
              <input
                type="file"
                accept=".csv"
                onChange={(e) => {
                  restore(e.target.files[0])
                  e.target.value = ''
                }}
              />
            </label>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="issue">
          {error}
        </p>
      )}
      {proposal && (
        <Impact
          draft={draft}
          proposal={proposal}
          index={index}
          cancel={() => setProposal(null)}
          confirm={confirm}
        />
      )}
      <div hidden={!!proposal}>
        <div className="identity-controls">
          <input
            type="search"
            aria-label="Search names"
            placeholder="Search names"
            value={query}
            onChange={(e) => {setQuery(e.target.value); setCursor(0)}}
          />
          {tab === 'Name Review' && (
            <>
              <button disabled={!exact.length} onClick={() => preview(exact, [], 'Accept exact')}>
                Accept all exact matches ({exact.length})
              </button>
              <button onClick={() => setShowAll(!showAll)}>
                {showAll ? 'Pending only' : 'Show all names'}
              </button>
            </>
          )}
        </div>
        {state.conflicts.map((c, i) => (
          <p className="issue" key={i}>
            {c}
          </p>
        ))}
        {tab === 'Names' && (
          <details>
            <summary>Decision log ({book.audit.length})</summary>
            {[...book.audit].reverse().map((a, i) => (
              <p key={i}>
                {a.time} · {a.action} · {a.key} · {a.before.join(', ')} →{' '}
                {a.after.join(', ') || 'Unlinked'}
              </p>
            ))}
          </details>
        )}
        {!groups.length && (
          <p>
            {tab === 'Names'
              ? 'No saved names.'
              : index.ordered.length
                ? 'All names resolved. Return to Upload & Review to commit.'
                : 'Add a scoresheet or CSV to begin.'}
          </p>
        )}
        {phone && filtered.length > 0 && <div className="name-pages">
          <button disabled={position === 0} onClick={()=>page(position-1)}>Previous</button>
          <span aria-live="polite">{position+1} of {filtered.length}</span>
          <button disabled={position+1 >= filtered.length} onClick={()=>page(position+1)}>Next</button>
        </div>}
        {(phone ? filtered.slice(position,position+1) : filtered).map((g) => {
          const ids = book.aliases[g.key] || []
          const { best, exact, duplicates } = suggest(g.key, players)
          const split = g.required > 1 || ids.length > 1
          return (
            <article key={g.key}>
              <button
                className="sheet-title"
                aria-expanded={open === g.key}
                onClick={() => {
                  setOpen(open === g.key ? '' : g.key)
                  setError('')
                }}
              >
                <b>
                  {open === g.key ? '▾' : '▸'} {display(g)} · {g.games.size} matches
                </b>
                <span>
                  {split
                    ? 'Split · ' + Math.max(ids.length, g.required) + ' people'
                    : ids.length
                      ? 'Mapped'
                      : 'Review'}
                </span>
              </button>
              <p>
                {[...g.teams].join(', ')} · {[...g.roles].join(', ')}
              </p>
              {!!ids.length && (
                <p>
                  Linked to{' '}
                  {ids
                    .map(
                      (id) =>
                        (players.find((p) => p.id === id)?.name || 'Missing profile') + ' (' + id + ')',
                    )
                    .join(' / ')}
                </p>
              )}
              {!ids.length && !split && best && (
                <p>
                  Suggested · {best.name} ·{' '}
                  {exact
                    ? 'Unique exact match'
                    : best.edits + ' edits' + (best.sounds ? ' · similar sound' : '')}
                </p>
              )}
              {duplicates && (
                <p className="warn">Multiple profiles have this name. Check the profile IDs.</p>
              )}
              {!!g.lookalikes.length && (
                <p className="warn">
                  Similar spellings · {g.lookalikes.map((k) => display(index.groups.get(k))).join(', ')}.
                  Same person?
                </p>
              )}
              {open === g.key && (
                <>
                  <Editor group={g} players={players} book={book} index={index} preview={preview} />
                  {!!ids.length && (
                    <button onClick={() => preview([{ key: g.key, ids: [] }], [], 'Delete')}>
                      Delete alias…
                    </button>
                  )}
                  {error && <p className="issue">{error}</p>}
                </>
              )}
            </article>
          )
        })}
      </div>
    </>
  )
}
