function median(values) {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2
}
function midranks(values) {
  const sorted = values.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v)
  const ranks = []
  for (let i = 0; i < sorted.length;) {
    let end = i + 1
    while (end < sorted.length && sorted[i].v === sorted[end].v) end++
    const rank = (i + end + 1) / 2
    while (i < end) {
      ranks[sorted[i].i] = rank
      i++
    }
  }
  return ranks
}
export function spearman(x, y) {
  if (!x.length || x.length !== y.length) return null
  const a = midranks(x),
    b = midranks(y),
    avg = (a.length + 1) / 2
  let xy = 0,
    xx = 0,
    yy = 0
  for (let i = 0; i < a.length; i++) {
    const u = a[i] - avg,
      v = b[i] - avg
    xy += u * v
    xx += u * u
    yy += v * v
  }
  return xx && yy ? xy / Math.sqrt(xx * yy) : null
}
export function histogram(rows, width) {
  const bins = Array.from({ length: Math.ceil(5 / width) }, (_, i) => ({
    low: i * width,
    high: Math.min(5, (i + 1) * width),
    count: 0,
  }))
  for (const p of rows)
    if (p.overall != null) bins[Math.min(bins.length - 1, Math.floor(p.overall / (20 * width)))].count++
  return bins
}
export function health(rows, s) {
  const rated = rows.filter((p) => p.overall != null)
  const scores = rated.map((p) => p.overall / 20)
  const mid = median(scores)
  const share = scores.length ? scores.filter((x) => x >= s.elite_rating).length / scores.length : null
  const rho = spearman(
    scores,
    rated.map((p) => p.counts.faced + p.counts.bowled + p.counts.matches),
  )
  const coverage = Object.fromEntries(
    ['Complete', 'Bat only', 'Bowl only', 'Unproven'].map((label) => [
      label,
      rows.filter((p) => p.coverage === label).length,
    ]),
  )
  const subgroup = (complete) =>
    median(rated.filter((p) => (p.coverage === 'Complete') === complete).map((p) => p.overall / 20))
  const complete = subgroup(true),
    other = subgroup(false)
  const gap = complete == null || other == null ? null : complete - other
  return {
    coverage,
    complete,
    other,
    histogram: histogram(rows, s.bucket_width),
    checks: [
      {
        label: 'Median overall',
        value: mid,
        target: s.median_low + '–' + s.median_high,
        pass: mid != null && mid >= s.median_low && mid <= s.median_high,
      },
      {
        label: 'Share at ' + s.elite_rating + ' or higher',
        value: share,
        percent: true,
        target: '≤ ' + s.elite_share * 100 + '%',
        pass: share != null && share <= s.elite_share,
      },
      {
        label: 'Spearman correlation with exposure',
        value: rho,
        target: '< ' + s.correlation_limit,
        pass: rho != null && rho < s.correlation_limit,
      },
      {
        label: 'Complete minus other median',
        value: gap,
        target: '≥ ' + s.coverage_gap,
        pass: gap != null && gap >= s.coverage_gap,
      },
    ],
  }
}
export function measure(check) {
  return check.value == null
    ? 'Unavailable'
    : check.percent
      ? (check.value * 100).toFixed(1) + '%'
      : check.value.toFixed(3)
}
// Use the highest ungrouped overall as the anchor. A pairwise tolerance
// comparator would be non-transitive when three nearby scores overlap.
export function rankPlayers(rows, margin) {
  const sorted = [...rows]
    .filter((p) => p.overall != null)
    .sort((a, b) => b.overall - a.overall || a.id.localeCompare(b.id))
  const ranked = []
  for (let i = 0; i < sorted.length;) {
    let end = i + 1
    while (end < sorted.length && sorted[i].overall - sorted[end].overall <= 20 * margin + 1e-10) end++
    const group = sorted
      .slice(i, end)
      .sort((a, b) => b.impact - a.impact || b.overall - a.overall || a.id.localeCompare(b.id))
    for (const p of group) ranked.push({ ...p, rank: ranked.length + 1 })
    i = end
  }
  return [...ranked, ...rows.filter((p) => p.overall == null).map((p) => ({ ...p, rank: null }))]
}
