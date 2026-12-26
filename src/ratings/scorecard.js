export function balls(overs) {
  const parts = /^(\d+)(?:\.([0-5]))?$/.exec(overs)
  return parts ? Number(parts[1]) * 6 + Number(parts[2] || 0) : null
}

export function dismissal(text) {
  const value = text.trim()
  if (/^not out$/i.test(value)) return { type: 'not_out' }
  if (/^retired - not out$/i.test(value)) return { type: 'retired' }
  if (/^hit wicket$/i.test(value)) return { type: 'hit_wicket' }
  if (/^run out$/i.test(value)) return { type: 'run_out' }
  let m = /^run out \((.+)\)$/i.exec(value)
  if (m) return { type: 'run_out', fielder: m[1] }
  m = /^c & b (.+)$/i.exec(value)
  if (m) return { type: 'caught', fielder: m[1], bowler: m[1] }
  m = /^(c|st) (.+?) b (.+)$/i.exec(value)
  if (m) return { type: m[1].toLowerCase() === 'c' ? 'caught' : 'stumped', fielder: m[2], bowler: m[3] }
  m = /^(lbw )?b (.+)$/i.exec(value)
  return m ? { type: m[1] ? 'lbw' : 'bowled', bowler: m[2] } : { type: 'other' }
}

const header = /^(.+) (\d+)-(\d+) \((\d+\.\d)\)$/
function expect(line, pattern, label) {
  const match = pattern.exec(line ?? '')
  if (!match) throw Error('Expected ' + label + ', found “' + (line ?? 'end of document') + '”')
  return match.slice(1)
}

function parseInnings(lines) {
  const [team, runs, wickets, overs] = expect(lines.shift(), header, 'innings')
  expect(lines.shift(), /^Batsman R B 4s 6s SR$/, 'batting headings')
  const batting = [],
    bowling = [],
    falls = []
  while (!lines[0]?.startsWith('Extras ')) {
    const [name, r, b, f, s, sr] = expect(
      lines.shift(),
      /^(.+) (\d+) (\d+) (\d+) (\d+) ([\d.]+)$/,
      'batter',
    )
    const text = lines.shift()
    if (!text || /\d+ \d+ \d+ [\d.]+$/.test(text)) throw Error('Missing dismissal for ' + name)
    batting.push({ name, runs: +r, balls: +b, fours: +f, sixes: +s, sr, text })
  }
  const [total, byes, lb, wd, nb, p] = expect(
    lines.shift(),
    /^Extras \((\d+)\) (\d+) B, (\d+) LB, (\d+) WD, (\d+) NB, (\d+) P$/,
    'extras',
  ).map(Number)
  const [totalLine] = expect(lines.shift(), /^Total (.+)$/, 'total')
  expect(lines.shift(), /^Bowler O M R W ER$/, 'bowling headings')
  while (!lines[0]?.startsWith('Fall of wickets')) {
    const [name, o, m, r, w, er] = expect(
      lines.shift(),
      /^(.+) (\d+\.\d) (\d+) (\d+) (\d+) ([\d.]+)$/,
      'bowler',
    )
    bowling.push({ name, overs: o, maidens: +m, runs: +r, wickets: +w, er })
  }
  expect(lines.shift(), /^Fall of wickets Score Over$/, 'fall of wickets')
  for (const line of lines) {
    const [name, score, over] = expect(line, /^(.+) (\d+\/\d+) (\d+\.\d)$/, 'fall of wicket')
    falls.push({ name, score, over })
  }
  if (!batting.length || !bowling.length) throw Error('Missing player rows for ' + team)
  return {
    team,
    runs: +runs,
    wickets: +wickets,
    overs,
    batting,
    extras: { total, byes, lb, wd, nb, p },
    totalLine,
    bowling,
    falls,
  }
}

export function parsePages(pages) {
  const [title, result, ...lines] = pages.flat()
  const [teamA, teamB] = expect(title, /^(.+) v\/s (.+)$/i, 'match title')
  const starts = lines.flatMap((line, i) => (header.test(line) ? [i] : []))
  if (!result || starts.length !== 2 || starts[0] !== 0)
    throw Error('Expected a result and exactly two innings')
  return {
    teamA,
    teamB,
    result,
    innings: [parseInnings(lines.slice(0, starts[1])), parseInnings(lines.slice(starts[1]))],
  }
}

const normalize = (s) => s.trim().toLowerCase().replace(/\s+/g, ' ')
const sum = (rows, key) => rows.reduce((n, row) => n + row[key], 0)
export function checkInnings(i, tolerance = 1) {
  const { batting, bowling, falls, extras: e } = i
  const errors = [],
    warnings = []
  const batRuns = sum(batting, 'runs'),
    batBalls = sum(batting, 'balls')
  const bowlRuns = sum(bowling, 'runs'),
    printedBalls = balls(i.overs)
  const bowlBalls = bowling.reduce((n, b) => n + balls(b.overs), 0)
  const repaired =
    printedBalls === null &&
    /^\d+\.[6-9]$/.test(i.overs) &&
    bowling.every((b) => balls(b.overs) !== null) &&
    bowlBalls === batBalls - e.nb
  const legal = repaired ? bowlBalls : printedBalls
  if (repaired)
    warnings.push(
      'Printed ' + i.overs + ' overs • using ' + legal + ' balls from bowlers and batter balls minus NB',
    )
  const decisions = batting.map((b) => dismissal(b.text))
  const outs = batting.filter((_, idx) => !['not_out', 'retired', 'other'].includes(decisions[idx].type))
  // A second batting turn requires explicit confirmation and two recorded dismissals.
  batting.forEach((b, j) => {
    if (b.turn === undefined) return
    const key = normalize(b.name)
    const prior = batting.slice(0, j).filter((p) => normalize(p.name) === key)
    if (
      b.turn !== 2 ||
      prior.length !== 1 ||
      !outs.includes(prior[0]) ||
      !outs.includes(b) ||
      falls.filter((f) => normalize(f.name) === key).length !== 2
    )
      errors.push('Invalid second batting turn for ' + b.name)
  })
  const unknown = decisions.filter((d) => d.type === 'other').length
  for (const row of [i, e, ...batting, ...bowling, ...falls]) {
    if (
      Object.values(row).some(
        (v) =>
          v === null ||
          (typeof v === 'number' && (!Number.isSafeInteger(v) || v < 0)) ||
          (typeof v === 'string' && !v.trim()),
      )
    ) {
      errors.push('Missing or invalid value in ' + (row.name || i.team))
    }
  }
  if (batRuns + e.total !== i.runs)
    errors.push('Batting ' + batRuns + ' + extras ' + e.total + ' ≠ ' + i.runs)
  if (e.byes + e.lb + e.wd + e.nb + e.p !== e.total)
    errors.push('Extras breakdown differs from ' + e.total)
  if (outs.length > i.wickets || outs.length + unknown < i.wickets)
    errors.push('Confirmed dismissals ' + outs.length + ' vs header ' + i.wickets)
  if (legal === null)
    errors.push(
      'Invalid overs ' +
        i.overs +
        ' • bowling rows total ' +
        bowlBalls +
        ' balls, batter balls ' +
        batBalls +
        ' minus ' +
        e.nb +
        ' NB',
    )
  if (!i.totalLine.startsWith(i.runs + '-' + i.wickets + ' (' + i.overs + ') '))
    warnings.push('Printed Total row differs from header')
  if (bowlRuns !== i.runs - e.byes - e.lb - e.p)
    warnings.push('Bowler runs ' + bowlRuns + ' vs expected ' + (i.runs - e.byes - e.lb - e.p))
  if (legal !== null && bowlBalls !== legal)
    warnings.push('Bowler balls ' + bowlBalls + ' vs header ' + legal)
  if (legal !== null && Math.abs(batBalls - legal - e.nb) > tolerance)
    warnings.push('Batter balls ' + batBalls + ' vs expected ' + (legal + e.nb))
  const credits = new Map()
  decisions.forEach((d, index) => {
    const b = batting[index]
    if (d.type === 'other') errors.push('Review dismissal for ' + b.name + ' “' + b.text + '”')
    if (d.bowler) {
      const key = normalize(d.bowler)
      credits.set(key, (credits.get(key) || 0) + 1)
    }
    if (b.balls && Math.abs((b.runs * 100) / b.balls - Number(b.sr)) > 0.005001)
      warnings.push(
        b.name +
          ' printed SR ' +
          b.sr +
          ' vs ' +
          ((b.runs * 100) / b.balls).toFixed(2) +
          ' from ' +
          b.runs +
          ' off ' +
          b.balls,
      )
    if (4 * b.fours + 6 * b.sixes > b.runs) warnings.push('Boundaries exceed runs for ' + b.name)
  })
  const printed = new Map()
  for (const b of bowling) {
    if (balls(b.overs) === null) errors.push('Invalid overs for ' + b.name + ' ' + b.overs)
    const deliveries = balls(b.overs)
    if (deliveries && Math.abs((b.runs * 6) / deliveries - Number(b.er)) > 0.005001)
      warnings.push(
        b.name +
          ' printed ER ' +
          b.er +
          ' vs ' +
          ((b.runs * 6) / deliveries).toFixed(2) +
          ' from ' +
          b.runs +
          ' in ' +
          b.overs +
          ' overs',
      )
    const key = normalize(b.name)
    printed.set(key, (printed.get(key) || 0) + b.wickets)
  }
  // Compare totals by raw spelling only. Individual rows remain separate for split review.
  const hits = decisions.filter((d) => d.type === 'hit_wicket')
  if (hits.length) {
    const missing = bowling.filter((b) => b.wickets > (credits.get(normalize(b.name)) || 0))
    const consistent = [...credits].every(([key, n]) => printed.get(key) >= n)
    const hitIndex = decisions.findIndex((d) => d.type === 'hit_wicket')
    const fall = falls.filter((f) => normalize(f.name) === normalize(batting[hitIndex].name))
    if (
      hits.length === 1 &&
      missing.length === 1 &&
      consistent &&
      printed.size === bowling.length &&
      sum(bowling, 'wickets') === decisions.filter((d) => d.bowler).length + 1 &&
      !unknown &&
      fall.length === 1 &&
      outs.length === i.wickets &&
      falls.length === i.wickets
    ) {
      hits[0].bowler = missing[0].name
      hits[0].evidence = 'Only unmatched wicket in bowling W column'
      const key = normalize(missing[0].name)
      credits.set(key, (credits.get(key) || 0) + 1)
      warnings.push(
        fall[0].name +
          ' hit wicket at ' +
          fall[0].score +
          ' (' +
          fall[0].over +
          ') • ' +
          hits[0].bowler +
          ' inferred from W column',
      )
    } else errors.push('Hit wicket • cannot identify a unique bowler')
  }
  for (const [key, wickets] of printed) {
    const count = credits.get(key) || 0
    if (count !== wickets)
      warnings.push(key + ' printed W ' + wickets + ' vs ' + count + ' named dismissals')
    credits.delete(key)
  }
  for (const key of credits.keys()) warnings.push('Bowler missing from table “' + key + '”')
  const remaining = falls.map((f) => normalize(f.name))
  const missing = []
  for (const row of batting.filter((_, idx) => !['not_out', 'retired'].includes(decisions[idx].type))) {
    const index = remaining.indexOf(normalize(row.name))
    if (index < 0) missing.push(row.name)
    else remaining.splice(index, 1)
  }
  if (missing.length || remaining.length || falls.length !== i.wickets)
    warnings.push(
      'Check dismissed names [' +
        missing.join(', ') +
        '] vs fall of wickets [' +
        remaining.join(', ') +
        '] • ' +
        falls.length +
        ' falls',
    )
  return {
    errors,
    warnings,
    decisions,
    repaired,
    batRuns,
    batBalls,
    bowlBalls,
    bowlRuns,
    legal,
    confirmedOuts: outs.length,
    unknown,
  }
}

export function review(match, tolerance) {
  const checks = match.innings.map((i) => checkInnings(i, tolerance))
  const errors = [],
    warnings = []
  if (![match.teamA, match.teamB, match.result].every((v) => v.trim()))
    errors.push('Missing title or result')
  if (
    [match.teamA, match.teamB].sort().join('|') !==
    match.innings
      .map((i) => i.team)
      .sort()
      .join('|')
  )
    errors.push('Check team names against title')
  for (const [index, i] of match.innings.entries()) {
    const c = checks[index]
    errors.push(...c.errors.map((e) => i.team + ' • ' + e))
    warnings.push(...c.warnings.map((e) => i.team + ' • ' + e))
    for (const rows of [i.batting, i.bowling]) {
      const names = rows.filter((r) => r.turn !== 2).map((r) => normalize(r.name))
      for (const name of new Set(names.filter((n, j) => names.indexOf(n) !== j)))
        warnings.push(
          'Split repeated name in ' +
            i.team +
            ' innings (' +
            (rows === i.batting ? 'batting' : 'bowling') +
            ') • ' +
            name,
        )
    }
  }
  return {
    checks,
    errors,
    warnings,
    status: errors.length ? 'Failed' : warnings.length ? 'Parsed with warnings' : 'Parsed',
  }
}
