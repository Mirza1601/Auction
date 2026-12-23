import { pricingDefaults, priceLakh, validatePricing } from './pricing.js'
import { health, rankPlayers } from './health.js'
import { scoreMatches } from './impact.js'
import { balls, dismissal } from './scorecard.js'
import { normalize } from './identities.js'

export const defaults = {
  ...pricingDefaults,
  ball_tolerance: 1,

  min_bat: 12,
  min_bowl: 12,
  min_field: 5,
  cap_bat: 120,
  cap_bowl: 72,
  cap_field: 15,
  k_bat: 40,
  k_bowl: 24,
  k_field: 8,
  k_impact: 5,
  min_impact: 4,
  cap_impact: 15,
  floor: 2,
  neutral: 3,
  full_bat: 12,
  full_bowl: 12,
  full_field: 3,
  blend_power: 2,
  blend_weight: 0.9,
  field_weight: 0.1,
  impact_weight: 0.7,
  skill_weight: 0.3,
  quality_slope: 0.5,
  quality_center: 3,
  q_min: 0.5,
  q_max: 2,
  wicket_value: 6,
  catch_value: 4,
  runout_value: 5,
  stumping_value: 4,
  dismissal_cost: 4,
  win_factor: 1.15,
  hero_bonus: 5,
  tie_margin: 0.05,
  median_low: 2.8,
  median_high: 3.2,
  elite_share: 0.05,
  elite_rating: 4.5,
  correlation_limit: 0.5,
  coverage_gap: 0.3,
  bucket_width: 0.5,
  six_factor: 1.5,
  strike: 0.35,
  power: 0.25,
  output: 0.25,
  safety: 0.15,
  economy: 0.6,
  wickets: 0.4,
  catching: 0.6,
  runouts_stumpings: 0.4,
  anchors: [
    [0, 1],
    [10, 2],
    [25, 2.5],
    [50, 3],
    [75, 3.6],
    [90, 4.1],
    [97, 4.6],
    [100, 5],
  ],
}
export const skills = {
  bat: { name: 'Batting', exposure: 'faced', parts: ['strike', 'power', 'output', 'safety'] },
  bowl: { name: 'Bowling', exposure: 'bowled', parts: ['economy', 'wickets'] },
  field: { name: 'Fielding', exposure: 'matches', parts: ['catching', 'runouts_stumpings'] },
}
export const labels = {
  strike: 'Strike',
  power: 'Power',
  output: 'Output',
  safety: 'Safety',
  economy: 'Economy',
  wickets: 'Wicket-taking',
  catching: 'Catching',
  runouts_stumpings: 'Run-outs and stumpings',
}
export function validateSettings(s) {
  validatePricing(s)
  for (const key of Object.keys(defaults)) {
    if (key === 'anchors') continue
    if (!Number.isFinite(s[key]) || s[key] < 0) throw Error('Enter a non-negative number for ' + key)
    if (/^(min_|cap_|k_|full_)/.test(key) && (!Number.isInteger(s[key]) || s[key] <= 0))
      throw Error(key + ' must be a positive integer')
  }
  if (
    !Number.isInteger(s.ball_tolerance) ||
    s.neutral > 5 ||
    s.floor > s.neutral ||
    s.quality_center > 5 ||
    !s.q_min ||
    s.q_min > s.q_max ||
    s.win_factor < 1 ||
    !s.blend_power ||
    s.tie_margin > 5
  )
    throw Error('Check prior bounds, quality limits, blend power or result settings.')
  if (
    s.median_high < s.median_low ||
    s.median_high > 5 ||
    s.elite_share > 1 ||
    s.elite_rating > 5 ||
    s.correlation_limit > 1 ||
    s.bucket_width < 0.01 ||
    s.bucket_width > 5
  )
    throw Error('Check health thresholds and bucket width.')
  for (const keys of [
    ...Object.values(skills).map((s) => s.parts),
    ['blend_weight', 'field_weight'],
    ['impact_weight', 'skill_weight'],
  ]) {
    if (Math.abs(keys.reduce((n, k) => n + s[k], 0) - 1) > 1e-8)
      throw Error(keys.join(' + ') + ' must add up to 1')
  }
  const a = s.anchors
  if (
    !Array.isArray(a) ||
    a.length < 2 ||
    a[0][0] !== 0 ||
    a.at(-1)[0] !== 100 ||
    a.some(
      ([x, y], i) =>
        !Number.isFinite(x) ||
        !Number.isFinite(y) ||
        y < 0 ||
        y > 5 ||
        (i && (x <= a[i - 1][0] || y < a[i - 1][1])),
    )
  )
    throw Error('Anchors must increase from 0 to 100 with non-decreasing ratings between 0 and 5.')
}

export function validateProfile(p) {
  if (p.pureBatter != null && typeof p.pureBatter !== 'boolean')
    throw Error('Pure batter must be on or off.')
  priceLakh(null, pricingDefaults, p.priceLakh)
  for (const key of ['bat', 'bowl', 'field', 'overall']) {
    if (p[key] != null && (!Number.isFinite(p[key]) || p[key] < 0 || p[key] > 5))
      throw Error('Priors and overall override must be between 0 and 5.')
  }
}

export function percentile(value, pool, lower = false) {
  let total = 0,
    below = 0
  for (const [stat, weight] of pool) {
    total += weight
    if (stat === value) below += weight / 2
    else if (lower ? stat > value : stat < value) below += weight
  }
  return total ? (100 * below) / total : null
}
export function interpolate(p, anchors) {
  for (let i = 1; i < anchors.length; i++) {
    const [x, y] = anchors[i],
      [prev, base] = anchors[i - 1]
    if (p <= x) return base + ((p - prev) * (y - base)) / (x - prev)
  }
  return anchors.at(-1)[1]
}
export function shrink(n, data, k, prior) {
  return data == null || !n ? prior : (n * data + k * prior) / (n + k)
}

const zero = () => ({
  matches: 0,
  innings: 0,
  runs: 0,
  faced: 0,
  fours: 0,
  sixes: 0,
  outs: 0,
  bowled: 0,
  conceded: 0,
  wickets: 0,
  catches: 0,
  runOuts: 0,
  stumpings: 0,
})
// One match appearance per person even if they appear for both sides or bat twice.
export function aggregate(index, state) {
  const totals = new Map(),
    history = new Map(),
    included = []
  for (const [hash, game] of index.matches) {
    const linked = state.games.get(hash)
    if (!linked?.committed || game.row.voided) continue
    included.push(hash)
    const perGame = new Map()
    for (const ref of game.refs) {
      if (ref.kind === 'bowler credit') continue // W column is authoritative
      const id = linked.links[ref.slot]
      if (!id) throw Error('Missing identity in ' + game.row.file)
      if (!perGame.has(id)) perGame.set(id, { ...zero(), matches: 1 })
      const a = perGame.get(id),
        r = ref.stats
      if (ref.kind === 'batting') {
        a.innings++
        a.runs += r.runs
        a.faced += r.balls
        a.fours += r.fours
        a.sixes += r.sixes
        if (!['retired', 'not_out', 'other'].includes(dismissal(r.text).type)) a.outs++
      } else if (ref.kind === 'bowling') {
        a.bowled += balls(r.overs)
        a.conceded += r.runs
        a.wickets += r.wickets
      } else if (ref.kind === 'fielding') {
        if (r.type === 'caught') a.catches++
        if (r.type === 'run_out') a.runOuts++
        if (r.type === 'stumped') a.stumpings++
      }
    }
    for (const [id, t] of perGame) {
      if (!totals.has(id)) {
        totals.set(id, zero())
        history.set(id, [])
      }
      const sum = totals.get(id)
      for (const key of Object.keys(t)) sum[key] += t[key]
      history.get(id).push({ hash, file: game.row.file, ...t })
    }
  }
  return { totals, history, included }
}
function rates(t, s) {
  const div = (x, y) => (y ? x / y : null)
  return {
    strike: div(t.runs, t.faced),
    power: div(t.fours + s.six_factor * t.sixes, t.faced),
    output: div(t.runs, t.innings),
    safety: div(t.outs, t.innings),
    economy: div(t.conceded, t.bowled),
    wickets: div(t.wickets, t.bowled),
    catching: div(t.catches, t.matches),
    runouts_stumpings: div(t.runOuts + t.stumpings, t.matches),
  }
}
const scale = (x) => (x == null ? null : Math.round(x * 20 * 1e8) / 1e8)
export function qualities(totals, players, s = defaults, profiles = {}) {
  validateSettings(s)
  const data = players.map(({ id, name }) => {
    const t = totals.get(id) || zero()
    const r = rates(t, s)
    // Preserve the scorecard, but do not use an excluded discipline to set percentiles.
    if (profiles[id]?.pureBatter) r.economy = r.wickets = null
    return { id, name, t, r }
  })
  const pools = {}
  for (const [key, skill] of Object.entries(skills)) {
    for (const part of skill.parts) {
      pools[part] = data
        .filter((p) => p.t[skill.exposure] >= s['min_' + key] && p.r[part] != null)
        .map((p) => [p.r[part], Math.min(p.t[skill.exposure], s['cap_' + key])])
    }
  }

  return data.map(({ id, name, t, r }) => {
    const profile = profiles[id] || {}
    validateProfile(profile)
    const pureBatter = !!profile.pureBatter
    const values = {},
      parts = {},
      priors = {},
      unrated = [],
      skillProvisional = []
    for (const [key, skill] of Object.entries(skills)) {
      if (pureBatter && key === 'bowl') {
        unrated.push(key)
        continue
      }
      const n = t[skill.exposure],
        k = s['k_' + key],
        prior = profile[key] ?? participationPrior(n, s['full_' + key], s)
      priors[key] = prior
      if (n < s['min_' + key] && profile[key] == null) unrated.push(key)
      if (n < k) skillProvisional.push(key)
      let score = 0
      for (const part of skill.parts) {
        const pct =
          r[part] == null ? null : percentile(r[part], pools[part], ['safety', 'economy'].includes(part))
        const raw = pct == null ? null : interpolate(pct, s.anchors)
        const blended = shrink(n, raw, k, prior)
        parts[part] = {
          rate: r[part],
          percentile: pct,
          data: scale(raw),
          score: scale(blended),
          pool: pools[part].length,
        }
        score += s[part] * blended
      }
      values[key] = score
    }
    const { bat, bowl, field } = values
    const batting = t.faced >= s.min_bat,
      bowling = !pureBatter && t.bowled >= s.min_bowl
    const coverage = batting ? (bowling ? 'Complete' : 'Bat only') : bowling ? 'Bowl only' : 'Unproven'
    const blend = skillBlend(bat, pureBatter ? 0 : bowl, field, s)
    return {
      id,
      name,
      counts: t,
      pureBatter,
      coverage,
      unrated,
      skillProvisional,
      priors,
      parts,
      bat: scale(bat),
      bowl: pureBatter ? null : scale(bowl),
      field: scale(field),
      batWeight: blend.batWeight,
      bowlWeight: blend.bowlWeight,
      skillBB: scale(blend.bb),
      skill: scale(blend.skill),
    }
  })
}
export function participationPrior(n, full, s = defaults) {
  return s.floor + (s.neutral - s.floor) * Math.min(1, n / full)
}
export function skillBlend(bat, bowl, field, s = defaults) {
  const largest = Math.max(bat, bowl)
  const a = largest ? (bat / largest) ** s.blend_power : 1,
    b = largest ? (bowl / largest) ** s.blend_power : 1
  const batWeight = a / (a + b),
    bowlWeight = 1 - batWeight
  const bb = batWeight * bat + bowlWeight * bowl
  return { batWeight, bowlWeight, bb, skill: s.blend_weight * bb + s.field_weight * field }
}
export function finish(base, summary, s, profiles = {}, previous = []) {
  const pool = base
    .filter((p) => p.counts.matches >= s.min_impact)
    .map((p) => [summary.get(p.id).average, Math.min(p.counts.matches, s.cap_impact)])
  const prev = new Map(previous.map((p) => [p.id, p]))
  const ratings = base.map((p) => {
    const m = p.counts.matches,
      profile = profiles[p.id] || {}
    const sums = summary.get(p.id) || {
      batImpact: 0,
      bowlImpact: 0,
      fieldImpact: 0,
      total: 0,
      average: null,
      heroes: 0,
    }
    const priors = [profile.bat, p.pureBatter ? null : profile.bowl].filter((x) => x != null)
    const impactPrior = priors.length ? priors.reduce((a, b) => a + b, 0) / priors.length : s.neutral
    const pct = m ? percentile(sums.average, pool) : null
    const raw = pct == null ? null : interpolate(pct, s.anchors)
    const impact = scale(shrink(m, raw, s.k_impact, impactPrior))
    const computed = m ? scale((s.impact_weight * impact + s.skill_weight * p.skill) / 20) : null
    return {
      ...p,
      ...sums,
      impactPrior,
      impactPercentile: pct,
      impactData: scale(raw),
      impact,
      computed,
      manual: profile.overall != null,
      overall: m ? (scale(profile.overall) ?? computed) : null,
      provisional: m < s.k_impact,
      prevOverall: prev.get(p.id)?.overall ?? null,
      prevRank: prev.get(p.id)?.rank ?? null,
    }
  })
  return rankPlayers(ratings, s.tie_margin).map((p) => ({
    ...p,
    basePriceLakh: priceLakh(p.overall, s, profiles[p.id]?.priceLakh),
    priceOverride: profiles[p.id]?.priceLakh != null,
  }))
}
export function calculate(
  index,
  state,
  players,
  book,
  settings = defaults,
  profiles = {},
  previous = [],
) {
  const stats = aggregate(index, state)
  const used = new Set([...stats.totals.keys(), ...Object.values(book.aliases).flat()])
  const roster = players.filter((p) => used.has(p.id) || !book.aliases[normalize(p.name)]?.length)
  const effective = { ...profiles }
  for (const id of book.pureBatters || []) {
    effective[id] = { pureBatter: true, ...profiles[id] }
  }
  const base = qualities(stats.totals, roster, settings, effective)
  const { summary, history, events, constants } = scoreMatches(index, state, stats, base, settings)
  const ratings = finish(base, summary, settings, profiles, previous)
  return { ...stats, ratings, history, events, constants, health: health(ratings, settings) }
}
export const stars = (v) => (v == null ? '— Unrated' : (v / 20).toFixed(1))
export const change = (p) =>
  p.prevOverall == null || p.overall == null ? null : (p.overall - p.prevOverall) / 20
export function arrow(p) {
  const delta = change(p)
  if (delta == null) return '—'
  if (Math.abs(delta) < 0.05) return '0.0'
  return (delta > 0 ? '↑ +' : '↓ ') + delta.toFixed(1)
}
export function csvRecords(rows) {
  const fields = Object.keys(rows[0] || {})
  const quote = (value) => {
    const v = String(value ?? '')
    return (
      '"' +
      (typeof value === 'string' && /^\s*[=+@'-]/.test(v) ? "'" : '') +
      v.replaceAll('"', '""') +
      '"'
    )
  }
  return (
    [fields.join(','), ...rows.map((row) => fields.map((k) => quote(row[k])).join(','))].join('\r\n') +
    '\r\n'
  )
}
export function ratingCSV(rows) {
  return csvRecords(
    rows.map((p) => ({
      rank: p.rank,
      name: p.name,
      id: p.id,
      overall: stars(p.overall),
      impact: stars(p.impact),
      skill: stars(p.skill),
      bat: stars(p.bat),
      bowl: stars(p.bowl),
      field: stars(p.field),
      unrated: p.unrated.join(' '),
      coverage: p.coverage,
      pureBatter: p.pureBatter,
      provisional: p.provisional,
      manual: p.manual,
      basePriceLakh: p.basePriceLakh,
      priceOverride: p.priceOverride,
      heroes: p.heroes,
      previous: stars(p.prevOverall),
      previousRank: p.prevRank,
      change: arrow(p),
      batWeight: p.batWeight,
      bowlWeight: p.bowlWeight,
      batImpact: p.batImpact,
      bowlImpact: p.bowlImpact,
      fieldImpact: p.fieldImpact,
      average: p.average,
      ...p.counts,
    })),
  )
}
