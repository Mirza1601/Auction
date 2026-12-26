import React, { useState } from 'react'
import { arrow, stars, labels, skills } from './engine.js'
import { cr, publicSnapshot, tags, profileId } from './pricing.js'
import { publishBlock, publishedCard, sides, balance, linkExact } from './market.js'
import { PurseSetup } from './PurseSetup.jsx'
import './published.css'

export function Publish({ run, active, state, setState }) {
  const [busy, setBusy] = useState(false)
  const current = state.market?.publication
  const block =
    publishBlock(state) ||
    (!active || !run.included.length
      ? 'Load committed matches before publishing.'
      : current?.id === run.id
        ? 'This run is pinned. Recalculate to create a new draft.'
        : '')
  async function publish() {
    const { publication, changedRatings, changedPrices } = publicSnapshot(run, current)
    const links = linkExact(state.playerPool, publication.cards).filter(
      (p, i) => p !== state.playerPool[i],
    )
    const warnings = run.health.checks.filter((c) => !c.pass).map((c) => c.label)
    const details = [
      changedRatings + ' player ratings and ' + changedPrices + ' base prices will change.',
      links.length + ' unique exact names will be linked.',
      warnings.length ? 'Health warnings · ' + warnings.join(', ') : '',
      'Freeze these prices for this auction? The audience will see the published cards.',
    ].filter(Boolean)
    if (!window.confirm(details.join('\n'))) return
    setBusy(true)
    try {
      await setState((s) => s, {
        type: 'publish',
        publication,
        settings: run.settings,
        included: run.included,
      })
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="publish-strip">
      <button disabled={!!block || busy} onClick={publish}>
        {busy ? 'Publishing…' : 'Publish ratings'}
      </button>
      <div>
        <strong>
          {current
            ? 'Published ' + new Date(current.publishedAt).toLocaleString()
            : 'No published ratings'}
        </strong>
        <small>{block || 'Preview the changes and confirm before sharing this draft.'}</small>
      </div>
    </div>
  )
}
export function PlayerCard({ state, player, compact = false }) {
  const c = publishedCard(state, player)
  if (!c) return null
  const badge = player.isCaptain ? (
    <b className="captain-mark" title="Captain">
      C
    </b>
  ) : null
  const body = (
    <section className={'player-rating ' + c.tier} aria-label={player.name + ' published rating'}>
      <header>
        <strong>{c.overall == null ? '—' : stars(c.overall)}</strong>
        <div>
          {badge} <b>{player.name}</b>
          <small>
            {tags(c) || 'Overall'} · {arrow(c)}
          </small>
        </div>
        <b>{cr(c.basePriceLakh)}</b>
      </header>
      <div className="discipline">
        {Object.entries(skills).map(([k, skill]) => {
          const unknown = c.unrated.includes(k)
          return (
            <div key={k}>
              <b>
                {k === 'bat' ? 'BAT' : k === 'bowl' ? 'BOW' : 'FLD'} {unknown ? '—' : stars(c[k])}
              </b>
              {unknown ? (
                <small>{c.pureBatter && k === 'bowl' ? 'Excluded' : 'Unrated'}</small>
              ) : (
                c.engine !== 'V2' &&
                skill.parts.map((key) => (
                  <small key={key}>
                    {labels[key]} <b>{stars(c.parts[key])}</b>
                  </small>
                ))
              )}
            </div>
          )
        })}
        {c.ar != null && (
          <div>
            <b>AR {stars(c.ar)}</b>
          </div>
        )}
      </div>
    </section>
  )
  if (!compact) return body
  return (
    <details className="compact-rating" onClick={(e) => e.stopPropagation()}>
      <summary>
        {badge} {c.overall == null ? '—' : stars(c.overall)} · {cr(c.basePriceLakh)} {tags(c)}
      </summary>
      {body}
    </details>
  )
}
export function Strength({ state, side }) {
  if (!state.market) return null
  const list = state['team' + side].players
  const total = list.reduce(
    (sum, id) =>
      sum +
      (publishedCard(
        state,
        state.playerPool.find((p) => p.id === id),
      )?.overall ?? 0),
    0,
  )
  const size = state.market.squadSize
  return (
    <div className="strength">
      Strength {stars(total)} · {list.length}
      {size ? ' / ' + size : ' players'}
      {size && list.length >= size ? ' · Complete' : ''}
    </div>
  )
}
function TeamPick({ state, setState, side }) {
  const [query, search] = useState('')
  const m = state.market,
    team = state['team' + side],
    cap = m.captains[side]
  const pick = (id) => setState((s) => s, { type: 'captain', side, id })
  const candidates = state.playerPool.filter(
    (p) => p.status === 'available' && p.name.toLowerCase().includes(query.trim().toLowerCase()),
  )
  return (
    <article>
      <h3>{team.teamName}</h3>
      <p>
        {cr(m.purseLakh)} − {cr(cap?.price ?? 0)} = <b>{cr(balance(m, side))}</b>
      </p>
      <Strength state={state} side={side} />
      {cap && (
        <PlayerCard state={state} player={state.playerPool.find((p) => p.id === cap.poolId)} />
      )}
      {!m.locked && (
        <>
          <input
            type="search"
            aria-label={'Search team ' + side}
            placeholder="Search the pool"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <select
            aria-label={'Captain ' + side}
            value=""
            onChange={(e) => {
              pick(e.target.value)
              search('')
            }}
          >
            <option disabled value="">
              {candidates.length ? (cap ? 'Swap captain' : 'Pick captain') : 'No available players'}
            </option>
            {candidates.map((p) => {
              const c = publishedCard(state, p)
              return (
                <option key={p.id} value={p.id}>
                  {p.name} · {stars(c.overall)} · {cr(c.basePriceLakh)} {tags(c)}
                </option>
              )
            })}
          </select>
          {cap && <button onClick={() => pick(null)}>Remove captain</button>}
        </>
      )}
    </article>
  )
}
export function CaptainSetup({ state, setState, close }) {
  const m = state.market
  const [size, setSize] = useState(m?.squadSize ?? '')
  const [search, setSearch] = useState('')
  const available = m?.publication.cards.filter(
    (c) =>
      !state.playerPool.some((p) => profileId(p) === c.id) &&
      c.name.toLowerCase().includes(search.toLowerCase()),
  )
  return (
    <main className="captain-setup">
      <button onClick={close}>← Auction</button>
      <h1>Captain Setup</h1>
      {!m ? (
        <p>Publish ratings from Scoresheets → Ratings to unlock captain picks.</p>
      ) : (
        <>
          <p>
            {m.locked
              ? 'Captains and squad size are locked.'
              : 'Picks are optional. Starting the auction locks captains and squad size.'}
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              setState((s) => s, { type: 'size', size: size === '' ? null : Number(size) })
            }}
          >
            <label>
              Squad size per team{' '}
              <input
                disabled={m.locked}
                type="number"
                min="1"
                step="1"
                value={size}
                placeholder="Unlimited"
                onChange={(e) => setSize(e.target.value)}
              />
            </label>
            {!m.locked && <button>Save size</button>}{' '}
            <span>{m.squadSize ? 'Limit ' + m.squadSize : 'Unlimited'}</span>
          </form>
          <PurseSetup state={state} setState={setState} />
          <div className="pick-grid">
            {sides.map((side) => (
              <TeamPick key={side} side={side} state={state} setState={setState} />
            ))}
          </div>
          {!m.locked && (
            <details>
              <summary>Add published players to the pool</summary>
              <input
                aria-label="Find published player"
                placeholder="Search published players"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <div className="published-list">
                {available.map((c) => (
                  <button
                    key={c.id}
                    onClick={() =>
                      setState((s) => ({
                        ...s,
                        playerPool: [
                          ...s.playerPool,
                          {
                            id: crypto.randomUUID(),
                            masterPlayerId: c.id,
                            name: c.name,
                            status: 'available',
                            role: 'All Rounder',
                          },
                        ],
                      }))
                    }
                  >
                    + {c.name} · {stars(c.overall)} · {cr(c.basePriceLakh)} {tags(c)}
                  </button>
                ))}
              </div>
            </details>
          )}
          <details>
            <summary>Purse ledger · {m.ledger.length} entries</summary>
            {m.ledger.map((e) => (
              <p key={e.id}>
                {state['team' + e.side].teamName} · {e.type} ·{' '}
                {state.playerPool.find((p) => profileId(p) === e.playerId)?.name ?? ''} ·{' '}
                {e.amount > 0 ? '−' : '+'}
                {cr(Math.abs(e.amount))}
              </p>
            ))}
          </details>
        </>
      )}
    </main>
  )
}
