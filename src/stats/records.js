export function hallRecords(players) {
  const overs = [],
    innings = [],
    matches = []
  for (const p of players)
    for (const match of p.log) {
      const item = { name: p.name, id: p.id, match }
      // Never split a multi-over spell into imaginary individual overs.
      for (const b of match.bowling) if (b.balls === 6) overs.push({ ...item, ...b })
      for (const b of match.batting) innings.push({ ...item, ...b })
      if (match.bowling.length)
        matches.push({
          ...item,
          runs: match.bowling.reduce((n, b) => n + b.runs, 0),
          balls: match.bowling.reduce((n, b) => n + b.balls, 0),
        })
    }
  function record(title, rows, measure, format, min = false) {
    const sorted = rows
      .filter((p) => Number.isFinite(measure(p)))
      .sort((a, b) => (min ? 1 : -1) * (measure(a) - measure(b)))
    if (!sorted.length) return null
    const winners = sorted.filter((p) => measure(p) === measure(sorted[0]))
    return { title, winners, format }
  }
  const batting = (p) => p.runs + ' off ' + p.balls
  return [
    record(
      'Most runs conceded in one over',
      overs,
      (p) => p.runs,
      (p) => p.runs + ' runs',
    ),
    record(
      'Longest duck',
      innings.filter((p) => p.runs === 0 && !p.notOut),
      (p) => p.balls,
      (p) => p.balls + ' balls',
    ),
    record(
      'Slowest innings · 10+ balls',
      innings.filter((p) => p.balls >= 10),
      (p) => p.runs / p.balls,
      (p) => batting(p) + ' · SR ' + ((100 * p.runs) / p.balls).toFixed(1),
      true,
    ),
    record(
      'Most balls without a boundary',
      innings.filter((p) => !p.fours && !p.sixes),
      (p) => p.balls,
      batting,
    ),
    record(
      'Most balls for a single run',
      innings.filter((p) => p.runs === 1),
      (p) => p.balls,
      batting,
    ),
    record(
      'Most runs conceded in a match',
      matches,
      (p) => p.runs,
      (p) => p.runs + ' runs in ' + p.balls + ' balls',
    ),
  ].filter(Boolean)
}
