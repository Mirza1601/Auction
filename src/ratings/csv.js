import { draftCard, checkDuplicate } from './drafts.js'

// One CSV contains ordered match, innings, batting, bowling and fall rows.
// Derived fields are exported for inspection but always recalculated on import.
const columns =
  'hash,kind,file,teamA,teamB,result,innings,team,runs,wickets,overs,legal,totalLine,total,byes,lb,wd,nb,p,name,balls,fours,sixes,sr,text,type,bowler,fielder,evidence,maidens,er,score,over'.split(
    ',',
  )
const linkedColumns = [...columns, 'playerId', 'bowlerId', 'fielderId', 'status']
const turnColumns = [...linkedColumns, 'turn']
const attendanceColumns = [...turnColumns, 'attendance', 'playedOn']
const numberedColumns = [...attendanceColumns, 'matchNumber', 'dayOrder']
function quote(value) {
  if (value == null) return ''
  const text = String(value)
  if (/[\r\n]/.test(text)) throw Error('Use single-line scoresheet fields')
  // Escape spreadsheet formula prefixes, and escape the escape character itself.
  const safe = /^\s*[=+@'-]/.test(text) ? "'" + text : text
  return '"' + safe.replaceAll('"', '""') + '"'
}

export function toCSV(rows, tolerance) {
  const fields = rows.some((r) => r.matchNumber)
    ? numberedColumns
    : rows.some((r) => r.attendance || r.playedOn)
      ? attendanceColumns
      : rows.some((r) => r.match.innings.some((i) => i.batting.some((b) => b.turn)))
        ? turnColumns
        : rows.some((r) => (r.links && Object.keys(r.links).length) || r.committed || r.voided)
          ? linkedColumns
          : columns
  const lines = [fields.join(',')]
  for (const {
    hash,
    file,
    match,
    links = {},
    committed,
    voided,
    attendance,
    playedOn,
    matchNumber,
    dayOrder,
  } of rows) {
    const card = draftCard(match, tolerance)
    function append(kind, record) {
      const data = { ...record, kind, hash }
      lines.push(fields.map((key) => quote(data[key])).join(','))
    }
    append('match', {
      attendance: JSON.stringify(attendance || []),
      playedOn,
      matchNumber,
      dayOrder,
      file,
      status: voided ? 'voided' : committed ? 'committed' : 'needs_names',
      teamA: card.teamA,
      teamB: card.teamB,
      result: card.result,
    })
    card.innings.forEach((inn, index) => {
      const common = { innings: index + 1, team: inn.team }
      append('innings', { ...inn, ...inn.extras, ...common })
      for (const kind of ['batting', 'bowling', 'falls']) {
        inn[kind].forEach((row, j) => {
          const prefix = index + ':' + j + ':'
          const names =
            kind === 'batting'
              ? {
                  playerId: links[prefix + 'bat'],
                  bowlerId: links[prefix + 'credit'],
                  fielderId: links[prefix + 'field'],
                }
              : kind === 'bowling'
                ? { playerId: links[prefix + 'bowl'] }
                : {}
          append(kind, { ...row, ...common, ...names })
        })
      }
    })
  }
  return lines.join('\r\n') + '\r\n'
}

function parseLine(line, index, fieldsExpected) {
  const fields = []
  const pattern = /(?:^|,)("(?:[^"]|"")*"|[^",]*)(?=,|$)/gy
  let cursor = 0
  while (cursor < line.length) {
    // Prefixing with a delimiter also supports an empty first cell.
    const cell = pattern.exec(line)
    if (!cell || pattern.lastIndex <= cursor) throw Error('Malformed CSV at line ' + index)
    cursor = pattern.lastIndex
    const value = cell[1]
    fields.push(
      value.startsWith('"') ? value.slice(1, -1).replaceAll('""', '"').replace(/^'/, '') : value,
    )
  }
  if (fields.length !== fieldsExpected.length)
    throw Error('Unexpected column count at line ' + index)
  return Object.fromEntries(fieldsExpected.map((key, n) => [key, fields[n]]))
}

export function fromCSV(text) {
  const [header, ...lines] = text
    .replace(/^\uFEFF/, '')
    .trimEnd()
    .split(/\r?\n/)
  const schema =
    header === numberedColumns.join(',')
      ? numberedColumns
      : header === attendanceColumns.join(',')
        ? attendanceColumns
        : header === turnColumns.join(',')
          ? turnColumns
          : header === linkedColumns.join(',')
            ? linkedColumns
            : columns
  if (header !== schema.join(',')) throw Error('Use a CSV exported from Scoresheets')
  const rows = []
  let current, inn
  for (const [index, line] of lines.entries()) {
    const r = parseLine(line, index + 2, schema)
    const numbers = (...keys) =>
      Object.fromEntries(
        keys.map((key) => {
          if (!/^\d+$/.test(r[key]) || !Number.isSafeInteger(+r[key]))
            throw Error('Invalid ' + key + ' at line ' + (index + 2))
          return [key, +r[key]]
        }),
      )
    const {
      kind,
      hash,
      file,
      teamA,
      teamB,
      result,
      team,
      overs,
      totalLine,
      name,
      sr,
      er,
      score,
      over,
    } = r
    if (kind === 'match') {
      if (!/^[a-f0-9]{64}$/.test(hash) || !file) throw Error('Invalid match identifier')
      checkDuplicate(rows, hash)
      current = { hash, file, match: { teamA, teamB, result, innings: [] } }
      if (schema !== columns) {
        if (schema === attendanceColumns || schema === numberedColumns) {
          if (r.matchNumber) current.matchNumber = Number(r.matchNumber)
          if (r.dayOrder) current.dayOrder = Number(r.dayOrder)
          current.attendance = JSON.parse(r.attendance || '[]')
          if (
            !Array.isArray(current.attendance) ||
            current.attendance.some((id) => typeof id !== 'string')
          )
            throw Error('Invalid attendance')
          if (r.playedOn) current.playedOn = r.playedOn
        }
        current.links = {}
        current.committed = r.status === 'committed' || r.status === 'voided'
        if (r.status === 'voided') current.voided = true
      }
      rows.push(current)
      inn = null
      continue
    }
    if (!current || current.hash !== hash) throw Error('Unmatched CSV row')
    const innings = current.match.innings
    if (kind === 'innings') {
      inn = {
        team,
        ...numbers('runs', 'wickets'),
        overs,
        totalLine,
        extras: numbers('total', 'byes', 'lb', 'wd', 'nb', 'p'),
        batting: [],
        bowling: [],
        falls: [],
      }
      innings.push(inn)
    }
    if (!inn || inn.team !== team || String(innings.length) !== r.innings)
      throw Error('Unmatched innings')
    if (current.links && (kind === 'batting' || kind === 'bowling')) {
      const prefix = innings.length - 1 + ':' + inn[kind].length + ':'
      if (r.playerId) current.links[prefix + (kind === 'batting' ? 'bat' : 'bowl')] = r.playerId
      if (kind === 'batting' && r.bowlerId) current.links[prefix + 'credit'] = r.bowlerId
      if (kind === 'batting' && r.fielderId) current.links[prefix + 'field'] = r.fielderId
    }
    if (kind === 'batting')
      inn.batting.push({
        name,
        ...numbers('runs', 'balls', 'fours', 'sixes'),
        sr,
        text: r.text,
        ...(r.turn ? numbers('turn') : {}),
      })
    else if (kind === 'bowling')
      inn.bowling.push({ name, overs, ...numbers('maidens', 'runs', 'wickets'), er })
    else if (kind === 'falls') inn.falls.push({ name, score, over })
    else if (kind !== 'innings') throw Error('Unknown row type ' + kind)
  }
  if (
    !rows.length ||
    rows.some(
      (r) =>
        r.match.innings.length !== 2 ||
        r.match.innings.some((i) => !i.batting.length || !i.bowling.length),
    )
  )
    throw Error('Incomplete CSV')
  return rows
}

// A portable backup of decisions only. No matches or scores are included.
const nameColumns = ['record', 'key', 'name', 'time', 'action', 'before', 'after', 'counts']
export function identityCSV(book) {
  const lines = [nameColumns.join(',')]
  const role = (p) => (book.pureBatters?.includes(p.id) ? 'pure_batter' : '')
  for (const p of book.directory || [])
    lines.push(['reference', p.id, p.name, '', role(p), '', '', ''].map(quote).join(','))
  for (const p of book.created)
    lines.push(['profile', p.id, p.name, '', role(p), '', '', ''].map(quote).join(','))
  for (const a of book.audit)
    lines.push(
      [
        'decision',
        a.key,
        '',
        a.time,
        a.action,
        JSON.stringify(a.before),
        JSON.stringify(a.after),
        JSON.stringify(a.counts),
      ]
        .map(quote)
        .join(','),
    )
  return lines.join('\r\n') + '\r\n'
}
export function restoreIdentities(text) {
  const [header, ...lines] = text.trim().split(/\r?\n/)
  if (header !== nameColumns.join(',') || !lines.length)
    throw Error('Choose a names backup exported from this screen.')
  const book = { revision: 1, aliases: {}, audit: [], created: [] }
  for (const [index, line] of lines.entries()) {
    const r = parseLine(line, index + 2, nameColumns)
    if (r.record === 'reference' || r.record === 'profile') {
      if (r.action && r.action !== 'pure_batter') throw Error('Unknown rating role')
      if (r.action) (book.pureBatters ??= []).push(r.key)
    }
    if (r.record === 'reference') {
      book.directory ||= []
      if (!r.key || !r.name.trim() || book.directory.some((p) => p.id === r.key))
        throw Error('Invalid player reference')
      book.directory.push({ id: r.key, name: r.name })
      continue
    }
    if (r.record === 'profile') {
      if (!r.key.startsWith('sheet_') || !r.name.trim() || book.created.some((p) => p.id === r.key))
        throw Error('Invalid profile')
      book.created.push({ id: r.key, name: r.name, from_scoresheet: true })
      continue
    }
    const before = JSON.parse(r.before),
      after = JSON.parse(r.after),
      counts = JSON.parse(r.counts)
    if (
      r.record !== 'decision' ||
      !r.key ||
      Object.hasOwn(Object.prototype, r.key) ||
      !Number.isFinite(Date.parse(r.time)) ||
      !Array.isArray(after) ||
      new Set(after).size !== after.length ||
      after.some((id) => typeof id !== 'string' || !id) ||
      JSON.stringify(book.aliases[r.key] || []) !== JSON.stringify(before) ||
      !counts ||
      Object.values(counts).some((n) => !Number.isInteger(n))
    )
      throw Error('Invalid decision on row ' + (index + 2))
    book.audit.push({ time: r.time, key: r.key, action: r.action, before, after, counts })
    if (after.length) book.aliases[r.key] = after
    else delete book.aliases[r.key]
  }
  return book
}
