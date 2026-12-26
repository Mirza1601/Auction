export function chronological(a, b) {
  if (!a.playedOn && !b.playedOn) return a.matchNumber - b.matchNumber
  if (!a.playedOn) return 1
  if (!b.playedOn) return -1
  return (
    a.playedOn.localeCompare(b.playedOn) ||
    (a.dayOrder ?? Infinity) - (b.dayOrder ?? Infinity) ||
    a.matchNumber - b.matchNumber
  )
}
export const iso = (d) =>
  [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-')
export function parseDate(s) {
  const v = s.includes('/') ? s.split('/').reverse().join('-') : s
  return /^\d{4}-\d\d-\d\d$/.test(v) && iso(local(v)) === v ? v : ''
}
export function local(v) {
  const [y, m, d] = v.split('-').map(Number)
  return new Date(y, m - 1, d, 12)
}
export const label = (v) =>
  v
    ? local(v)
        .toLocaleDateString('en-GB', {
          weekday: 'short',
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        })
        .replace(',', '')
    : 'Undated'
