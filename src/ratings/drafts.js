import { balls, review } from './scorecard.js'

export function draftCard(match, tolerance) {
  const { checks, errors } = review(match, tolerance)
  if (errors.length) throw Error(errors.join(' • '))
  return {
    ...match,
    innings: match.innings.map((inn, index) => ({
      ...inn,
      legal: checks[index].legal,
      batting: inn.batting.map((row, j) => ({ ...row, ...checks[index].decisions[j] })),
      bowling: inn.bowling.map((row) => ({ ...row, legal: balls(row.overs) })),
    })),
  }
}

export function editable(card) {
  return {
    ...card,
    innings: card.innings.map(({ legal, batting, bowling, ...inn }) => ({
      ...inn,
      batting: batting.map(({ type, bowler, fielder, evidence, ...row }) => row),
      bowling: bowling.map(({ legal, ...row }) => row),
    })),
  }
}

export function checkDuplicate(existing, hash) {
  const duplicate = existing.find((row) => row.hash === hash && row.match)
  if (duplicate)
    throw Error(
      'Duplicate of ' + duplicate.match.teamA + ' v/s ' + duplicate.match.teamB + ' • ' + duplicate.file,
    )
}
