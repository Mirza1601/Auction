import { review } from './scorecard.js'

export const bookKey = 'auction_identity_book_v1'
export function emptyBook() {
  return { revision: 0, aliases: {}, created: [], audit: [] }
}
export function loadBook() {
  return JSON.parse(localStorage.getItem(bookKey) || 'null') || emptyBook()
}

export function normalize(raw) {
  return raw
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .trim()
    .replace(/\s+/g, ' ')
}

function distance(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 0; i < a.length; i++) {
    const next = [i + 1]
    for (let j = 0; j < b.length; j++)
      next.push(Math.min(next[j] + 1, prev[j + 1] + 1, prev[j] + Number(a[i] !== b[j])))
    prev = next
  }
  return prev[b.length]
}

// Soundex is only a suggestion signal. It never authorizes a link.
function phonetic(name) {
  const letters = name.replace(/[^a-z]/g, '')
  if (!letters) return ''
  const codes = ['', 'bfpv', 'cgjkqsxz', 'dt', 'l', 'mn', 'r']
  const digits = [...letters].map((c) => codes.findIndex((group) => group.includes(c)))
  return (
    letters[0] +
    digits
      .filter((n, i) => i && n > 0 && digits[i - 1] !== n)
      .join('')
      .padEnd(3, '0')
      .slice(0, 3)
  )
}
function similarity(key, name) {
  const other = normalize(name)
  const edits = distance(key, other)
  const sounds = !!phonetic(key) && phonetic(key) === phonetic(other)
  return { edits, sounds, rank: edits - (sounds ? 0.5 : 0) }
}

export function suggest(key, players) {
  const options = players
    .map((p) => ({ ...p, ...similarity(key, p.name) }))
    .sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name))
  const exact = options.filter((p) => !p.edits)
  return {
    best: exact.length > 1 ? null : options[0],
    exact: exact.length === 1,
    duplicates: exact.length > 1,
  }
}

export function catalog(master, pool, created) {
  const byId = new Map()
  for (const p of [...master, ...created])
    byId.set(p.id, { id: p.id, name: p.name, from_scoresheet: p.from_scoresheet })
  for (const p of pool) {
    const id = p.masterPlayerId || p.id
    if (id && !byId.has(id)) byId.set(id, { id, name: p.name, from_scoresheet: p.fromScoresheet })
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
}

// A reference identifies a slot on one scorecard. Bowling and dismissal credits
// belong to the opposing side. No side or team name enters a saved alias.
export function collect(rows) {
  const groups = new Map(),
    matches = new Map()
  for (const row of rows) {
    if (!row.match) continue
    const { match, hash } = row
    const check = row.check || review(match)
    const game = { row, refs: [], errors: [...check.errors] }
    matches.set(hash, game)
    const sides = [new Set(), new Set()]
    function add(raw, side, kind, slot, line, stats, paired) {
      const key = normalize(raw)
      if (!key) {
        game.errors.push('Name has no letters or digits • ' + raw)
        return
      }
      if (!groups.has(key))
        groups.set(key, {
          key,
          raw: new Set(),
          teams: new Set(),
          roles: new Set(),
          games: new Set(),
          refs: [],
          required: 1,
          lookalikes: [],
        })
      const group = groups.get(key)
      const team = match.innings[side].team
      const ref = {
        key,
        raw,
        side,
        kind,
        slot,
        line,
        stats,
        paired,
        hash,
        file: row.file,
        team,
        opponent: match.innings[1 - side].team,
        teammates: sides[side],
      }
      sides[side].add(raw)
      group.raw.add(raw)
      group.teams.add(team)
      group.roles.add(kind)
      group.games.add(hash)
      group.refs.push(ref)
      game.refs.push(ref)
    }
    match.innings.forEach((inn, i) => {
      inn.batting.forEach((b, j) => {
        const prefix = i + ':' + j + ':'
        add(b.name, i, 'batting', prefix + 'bat', b.runs + ' off ' + b.balls + ' · ' + b.text, b)
        const d = check.checks[i].decisions[j]
        const detail = b.name + ' · ' + b.text
        if (d.bowler) add(d.bowler, 1 - i, 'bowler credit', prefix + 'credit', detail, d)
        if (d.fielder)
          add(
            d.fielder,
            1 - i,
            'fielding',
            prefix + 'field',
            detail,
            d,
            /^c & b /i.test(b.text.trim()) ? prefix + 'credit' : null,
          )
      })
      inn.bowling.forEach((b, j) =>
        add(
          b.name,
          1 - i,
          'bowling',
          i + ':' + j + ':bowl',
          b.overs + ' overs · ' + b.wickets + '/' + b.runs,
          b,
        ),
      )
    })
    for (const key of new Set(game.refs.map((r) => r.key))) {
      const refs = game.refs.filter((r) => r.key === key)
      // One player can represent both teams. Only repeated rows in one table force a split.
      let needed = 0
      for (const side of [0, 1]) {
        const same = refs.filter((r) => r.side === side)
        if (same.length)
          needed = Math.max(
            needed,
            1,
            ...['batting', 'bowling'].map(
              (kind) => same.filter((r) => r.kind === kind && r.stats.turn !== 2).length,
            ),
          )
      }
      groups.get(key).required = Math.max(groups.get(key).required, needed)
    }
  }
  const ordered = [...groups.values()].sort(
    (a, b) => b.games.size - a.games.size || a.key.localeCompare(b.key),
  )
  for (const g of ordered)
    g.lookalikes = ordered
      .filter((other) => {
        if (other === g) return false
        const { edits, sounds } = similarity(g.key, other.key)
        return edits === 1 || (edits === 2 && sounds)
      })
      .map((other) => other.key)
  return { ordered, groups, matches }
}

export function resolve(index, book, players) {
  const known = new Set(players.map((p) => p.id))
  const pending = new Set(),
    conflicts = [],
    games = new Map()
  for (const [hash, game] of index.matches) {
    const links = {},
      seen = new Map(),
      errors = [...game.errors]
    let missing = 0
    for (const r of game.refs) {
      const ids = book.aliases[r.key] || []
      const previous = game.row.links?.[r.slot]
      const id = ids.length === 1 ? ids[0] : previous
      if (ids.length < index.groups.get(r.key).required || !id || !ids.includes(id) || !known.has(id)) {
        pending.add(r.key)
        missing++
        continue
      }
      if (r.kind === 'batting' && r.stats.turn === 2) {
        const first = game.refs.find(
          (x) => x.side === r.side && x.kind === 'batting' && x.key === r.key && !x.stats.turn,
        )
        if (!first || links[first.slot] !== id) {
          const message = game.row.file + ' · Both batting turns must belong to ' + r.raw
          pending.add(r.key)
          conflicts.push(message)
          errors.push(message)
        }
      }
      const prior = seen.get(id) || []
      const clash = prior.find(
        (x) =>
          x.side === r.side &&
          ['batting', 'bowling'].includes(r.kind) &&
          x.kind === r.kind &&
          !(r.kind === 'batting' && r.stats.turn === 2 && x.key === r.key && !x.stats.turn),
      )
      if (clash || (r.paired && links[r.paired] !== id)) {
        const message =
          game.row.file +
          ' · ' +
          (clash
            ? clash.raw + ' and ' + r.raw + ' cannot share this player (' + r.kind + ')'
            : 'Caught and bowled must use one player')
        pending.add(r.key)
        if (clash) pending.add(clash.key)
        conflicts.push(message)
        errors.push(message)
      }
      prior.push(r)
      seen.set(id, prior)
      links[r.slot] = id
    }
    const ready = !errors.length && !missing
    const committed =
      ready && !!game.row.committed && game.refs.every((r) => game.row.links?.[r.slot] === links[r.slot])
    games.set(hash, { links, missing, errors, ready, committed })
  }
  return { pending, conflicts, games }
}

// Apply a proposed operation to a copy first. Re-evaluate the whole batch so
// distinct spellings cannot put one person in two batting/bowling slots.
export function propose(rows, book, players, changes, created = [], action = 'Map') {
  const next = structuredClone(book)
  const available = [...players, ...created]
  for (const player of created) {
    if (
      !normalize(player.name) ||
      available.some((p) => p.id !== player.id && normalize(p.name) === normalize(player.name))
    )
      throw Error('Use a unique display name or select the existing player.')
    next.created.push(player)
  }
  const index = collect(rows)
  const changed = rows.map((r) => (r.match ? { ...r, links: { ...r.links } } : r))
  const byHash = new Map(changed.map((r) => [r.hash, r]))
  const time = new Date().toISOString()
  for (const { key, ids, assignments = {} } of changes) {
    const g = index.groups.get(key)
    if (!key || normalize(key) !== key) throw Error('Invalid alias')
    if (new Set(ids).size !== ids.length || ids.some((id) => !available.some((p) => p.id === id)))
      throw Error('Choose a different player for each identity.')
    if (ids.length && ids.length < (g?.required || 1)) throw Error('This name requires a split.')
    const counts = {}
    for (const ref of g?.refs || []) {
      const row = byHash.get(ref.hash)
      const id = ids.length === 1 ? ids[0] : assignments[ref.hash + '/' + ref.slot]
      if (ids.length > 1 && !ids.includes(id)) throw Error('Assign every appearance before saving.')
      if (id) {
        row.links[ref.slot] = id
        counts[id] = (counts[id] || 0) + 1
      } else delete row.links[ref.slot]
      row.dirty = true
      row.committed = false
    }
    next.audit.push({ time, action, key, before: next.aliases[key] || [], after: ids, counts })
    if (ids.length) next.aliases[key] = ids
    else delete next.aliases[key]
  }
  next.revision++
  const result = resolve(collect(changed), next, available)
  const previous = resolve(index, book, players)
  const newConflict = result.conflicts.find((c) => !previous.conflicts.includes(c))
  if (newConflict) throw Error(newConflict)
  return { book: next, rows: changed, result, previous, available }
}

export function exactChanges(index, book, players) {
  const changes = []
  for (const g of index.ordered) {
    if (book.aliases[g.key] || g.required > 1) continue
    const pick = suggest(g.key, players)
    if (pick.exact) changes.push({ key: g.key, ids: [pick.best.id] })
  }
  return changes
}

export function totals(index, state, id) {
  const stats = { matches: 0, runs: 0, balls: 0, wickets: 0, fielding: 0 }
  for (const [hash, game] of index.matches) {
    const refs = game.refs.filter((r) => state.games.get(hash).links[r.slot] === id)
    if (refs.length) stats.matches++
    for (const r of refs) {
      if (r.kind === 'batting') {
        stats.runs += r.stats.runs
        stats.balls += r.stats.balls
      }
      if (r.kind === 'bowling') stats.wickets += r.stats.wickets
      if (r.kind === 'fielding') stats.fielding++
    }
  }
  return stats
}

export function applyNameBackup(next, revision) {
  const current = loadBook()
  if (current.revision !== revision) throw Error('Names changed in another tab. Reload first.')
  const conflict = current.audit.some(
    (event, i) =>
      !next.audit[i] ||
      ['time', 'key', 'action', 'before', 'after', 'counts'].some(
        (k) => JSON.stringify(event[k]) !== JSON.stringify(next.audit[i][k]),
      ),
  )
  if (conflict)
    throw Error(
      'This names file is older or has a different decision history. Existing decisions were left intact.',
    )
  const sameRoles =
    JSON.stringify([...(current.pureBatters || [])].sort()) ===
    JSON.stringify([...(next.pureBatters || [])].sort())
  if (current.audit.length === next.audit.length && sameRoles) return current
  if (
    !window.confirm(
      'Restore ' +
        next.audit.length +
        ' decisions and ' +
        next.created.length +
        ' profiles?' +
        (sameRoles ? '' : ' This will also restore the pure batter settings.'),
    )
  )
    return current
  next.revision = current.revision + 1
  localStorage.setItem(bookKey, JSON.stringify(next))
  return next
}
