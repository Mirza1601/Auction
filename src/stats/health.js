import { computeLifetimeStats } from './lifetime.js'
import { dismissal } from '../ratings/scorecard.js'
const sum = (xs, k) => xs.reduce((a, x) => a + Number(x[k]), 0)
export function checkHealth(rows, index, state, players) {
  const checked = new Date().toISOString()
  let total = 0
  const files = rows.map((row) => {
    const game = state.games.get(row.hash)
    const errors = [...(game?.errors || [])]
    if (row.error) errors.push(row.error)
    const missing = (index.matches.get(row.hash)?.refs || [])
      .filter((r) => !game?.links[r.slot])
      .map((r) => r.raw + ' (' + r.slot + ')')
    const status = row.error?.startsWith('Duplicate of')
      ? 'Duplicate'
      : row.error || errors.length
        ? 'Failed'
        : row.voided
          ? 'Voided'
          : game?.committed
            ? 'Committed'
            : game?.ready
              ? 'Awaiting commit'
              : 'Needs names'
    const checks = (row.match?.innings || []).map((inn) => {
      const runs = sum(inn.batting, 'runs')
      if (status === 'Committed') total += runs
      const e = inn.extras,
        bat = runs + e.total,
        bowl = sum(inn.bowling, 'runs'),
        expected = inn.runs - e.byes - e.lb - e.p
      const wickets =
        sum(inn.bowling, 'wickets') +
        inn.batting.filter((r) => dismissal(r.text).type === 'run_out').length
      if (bat !== inn.runs || bowl !== expected || wickets !== inn.wickets)
        errors.push('Innings mismatch for ' + inn.team)
      return (
        inn.team +
        ' · batting ' +
        bat +
        '/' +
        inn.runs +
        ' · bowling ' +
        bowl +
        '/' +
        expected +
        ' · wickets ' +
        wickets +
        '/' +
        inn.wickets
      )
    })
    return { file: row.file, status, errors, missing, checks, warnings: row.check?.warnings || [] }
  })
  try {
    const snapshot = computeLifetimeStats(index, state, players)
    const credited = sum(
      snapshot.players.map((p) => p.batting),
      'runs',
    )
    const error =
      credited !== total || files.some((f) => f.status === 'Committed' && f.errors.length)
        ? 'Invariants failed. Check the match ledger.'
        : null
    return { checked, files, snapshot, credited, total, error }
  } catch (e) {
    return { checked, files, error: e.message }
  }
}
