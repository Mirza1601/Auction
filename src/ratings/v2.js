import { calculate as legacy, defaults } from './engine.js'
import { scoreMatches } from './impact.js'
import { health, rankPlayers } from './health.js'
import { priceLakh } from './pricing.js'
import { matchLines, countLine } from '../stats/matches.js'

import { minimumMatches, eligible, experience } from './eligibility.js'

const clamp = (v, max = 5) => Math.max(0, Math.min(max, v))
const scale = (v) => (v == null ? null : +(20 * clamp(v)).toFixed(8))
const sum = (xs, key) => xs.reduce((a, x) => a + x[key], 0)
const mean = (xs, key) => sum(xs, key) / xs.length
const mix = (a, b, w) => a + (b - a) * w
function curve(v, points, values = [0, 1, 2, 3, 4, 4.5, 5]) {
  for (let i = 1; i < points.length; i++) {
    if (v <= points[i])
      return mix(
        values[i - 1],
        values[i],
        clamp((v - points[i - 1]) / (points[i] - points[i - 1]), 1),
      )
  }
  return values.at(-1)
}
const runsScore = (v) => curve(v, [0, 3, 7, 12, 20, 26, 35])
const speedScore = (v) => curve(v, [0, 80, 120, 170, 220, 260, 320])
const economyScore = (v) => curve(-v, [-34, -25, -18, -12, -8, -6, -4])
const wicketsScore = (v) => curve(v, [0, 0.1, 0.25, 0.5, 0.8, 1, 1.5])
export function wicketWeight(bat) {
  return bat == null
    ? 1
    : bat >= 4.5
      ? 1.8
      : bat >= 4
        ? 1.5
        : bat >= 3.5
          ? 1.25
          : bat >= 3
            ? 1
            : bat >= 2
              ? 0.75
              : 0.5
}
export function allRounder(bat, bowl) {
  return Math.max(0.35 * (bat + bowl) + 1.4, 0.875 * Math.max(bat, bowl))
}
function confidence(score, n, target, prior = 2.5) {
  return mix(prior, clamp(score), clamp(n / target, 1))
}
// Give the weaker half extra weight. A consistently poor run still scores poorly.
export function consistency(rows, key) {
  const sorted = [...rows].sort((a, b) => a[key] - b[key])
  const lower = sorted.slice(0, Math.ceil(rows.length / 2))
  return (mean(rows, key) + mean(lower, key)) / 2
}
function batting(rows, prior) {
  if (!rows.length) return null
  const balls = sum(rows, 'faced'),
    runs = sum(rows, 'runs'),
    outs = sum(rows, 'outs')
  const output = runsScore(runs / rows.length)
  const speed = balls ? speedScore((100 * runs) / balls) : 2.5
  const average = outs ? curve(runs / outs, [0, 4, 9, 16, 28, 40, 60]) : output
  const raw =
    0.36 * output +
    0.24 * speed +
    0.1 * average +
    0.2 * consistency(rows, 'goodBat') +
    0.1 * mean(rows, 'batValue')
  return confidence(raw * mean(rows, 'attack'), balls, 20, prior)
}
function bowling(rows, prior) {
  const balls = sum(rows, 'bowled')
  if (!balls) return null
  const economy = economyScore((6 * sum(rows, 'conceded')) / balls)
  const wickets = wicketsScore((6 * sum(rows, 'qualityWickets')) / balls)
  const raw =
    0.4 * economy +
    0.3 * wickets +
    0.2 * consistency(rows, 'goodBowl') +
    0.1 * mean(rows, 'bowlValue')
  return confidence(raw * mean(rows, 'opposition'), balls, 48, prior)
}
function form(rows, fn, prior) {
  const full = fn(rows, prior)
  if (full == null || rows.length <= 5) return full
  const recent = fn(rows.slice(-5), prior)
  return recent == null ? full : mix(full, recent, 0.2)
}
const bonus = (f) => curve(f, [0, 2.49, 2.5, 3, 3.5, 4, 4.5], [0, 0, 0.05, 0.1, 0.15, 0.22, 0.3])
const difficulty = (q) => Math.max(0.9, Math.min(1.1, q))
export function calculateV2(
  index,
  state,
  players,
  book,
  s = defaults,
  profiles = {},
  previous = [],
) {
  // Retain the historical component diagnostics for archived reviews.
  const result = legacy(index, state, players, book, s, profiles, previous)
  const logs = new Map(result.ratings.map((p) => [p.id, []]))
  const games = result.included.map((hash) => index.matches.get(hash))
  if (games.every((g) => g.row.playedOn))
    games.sort((a, b) => a.row.playedOn.localeCompare(b.row.playedOn))
  for (const game of games) {
    const hash = game.row.hash,
      linked = state.games.get(hash)
    for (const [id, line] of matchLines(game, linked, 0)) {
      const t = countLine(line)
      const sides = new Set(line.batting.map((b) => b.side))
      const teamRuns = [...sides].reduce((n, i) => n + game.row.match.innings[i].runs, 0)
      const milestone = Math.max(0, ...line.batting.map((b) => b.runs))
      logs.get(id)?.push({
        ...t,
        hash,
        share: teamRuns ? t.runs / teamRuns : 0,
        goodBat:
          milestone >= 50
            ? 5
            : milestone >= 40
              ? 4.8
              : milestone >= 20
                ? 4.3
                : t.runs >= 12
                  ? 3
                  : t.outs
                    ? 0
                    : 1.5,
        goodBowl: t.bowled ? economyScore((6 * t.conceded) / t.bowled) : 0,
        qualityWickets: t.wickets,
        attack: 1,
        opposition: 1,
        batValue: 2.5,
        bowlValue: 2.5,
      })
    }
  }
  // Fixed first pass avoids circular opponent ratings.
  const reference = result.ratings.map((p) => {
    const rows = logs.get(p.id)
    return {
      ...p,
      bat: scale(batting(rows.filter((r) => r.innings))),
      bowl: p.pureBatter ? null : scale(bowling(rows.filter((r) => r.bowled))),
    }
  })
  const scores = scoreMatches(index, state, result, reference, {
    ...s,
    q_min: 0.9,
    q_max: 1.1,
    quality_slope: 0.1,
    win_factor: 1.05,
  })
  const credits = new Map()
  for (const e of scores.events.filter((e) => e.event === 'wicket')) {
    const key = e.hash + '/' + e.playerId
    credits.set(
      key,
      (credits.get(key) || 0) + wicketWeight(e.batRating == null ? null : e.batRating / 20) - 1,
    )
  }
  const rated = reference.map((p) => {
    const rows = logs.get(p.id),
      profile = profiles[p.id] || {}
    const gamesByHash = new Map(scores.history.get(p.id)?.map((e) => [e.hash, e]))
    for (const r of rows) {
      const e = gamesByHash.get(r.hash)
      if (!e) continue
      r.attack = difficulty(e.oppBowlQuality)
      r.opposition = difficulty(e.oppBatQuality)
      r.qualityWickets = Math.max(0, r.wickets + (credits.get(r.hash + '/' + p.id) || 0))
      r.batValue = clamp(2.5 + (e.batImpact * e.resultFactor) / 8 + Math.max(0, r.share - 0.25) * 3)
      r.bowlValue = clamp(2.5 + (e.bowlImpact * e.resultFactor) / 6)
    }
    const bats = rows.filter((r) => r.innings),
      bowls = rows.filter((r) => r.bowled || r.wickets || r.conceded)
    const qualified = eligible(p.id, rows.length)
    const factor = experience(rows.length)
    const adjust = (score) => (qualified && score != null ? score * factor : null)
    const rawBat = form(bats, batting, profile.bat)
    const rawBowl = p.pureBatter ? null : form(bowls, bowling, profile.bowl)
    const bat = adjust(rawBat),
      bowl = adjust(rawBowl)
    const contributions = p.counts.catches + p.counts.runOuts + p.counts.stumpings
    const observed = confidence(
      curve(contributions / (rows.length || 1), [0, 0.05, 0.12, 0.2, 0.35, 0.5, 0.75]),
      rows.length,
      8,
    )
    const field = adjust(clamp(0.6 * observed + 0.4 * (profile.field ?? 2.5), 4.5))
    const ar =
      bat != null && bowl != null && bats.length >= 5 && p.counts.bowled >= 30
        ? adjust(allRounder(rawBat, rawBowl))
        : null
    const skill = bat == null && bowl == null ? null : Math.max(bat ?? 0, bowl ?? 0, ar ?? 0)
    const fieldBonus = bonus(field ?? 0)
    const computed = skill == null ? null : scale(skill + fieldBonus)
    const overall = computed == null ? null : (scale(profile.overall) ?? computed)
    const premium = ar != null && skill > ar ? (0.1 * Math.min(bat, bowl)) / 5 : 0
    const standard = priceLakh(overall, s, profile.priceLakh)
    const basePriceLakh =
      profile.priceLakh != null
        ? standard
        : Math.min(s.max_lakh, Math.round((standard * (1 + premium)) / s.step_lakh) * s.step_lakh)
    const summary = scores.summary.get(p.id)
    const impact = scale(2.5 + (summary?.average || 0) / 8)
    const disciplines = { bat: scale(bat), bowl: scale(bowl), field: scale(field) }
    return {
      ...p,
      ...summary,
      ...disciplines,
      engine: 'V2',
      ar: scale(ar),
      fieldBonus,
      premium,
      impact,
      skill: scale(skill),
      computed,
      overall,
      basePriceLakh,
      counts: { ...p.counts, matches: rows.length },
      qualified,
      provisional: qualified && rows.length < minimumMatches,
      unrated: Object.keys(disciplines).filter((k) => disciplines[k] == null),
      coverage:
        bat != null
          ? bowl != null
            ? 'Complete'
            : 'Bat only'
          : bowl != null
            ? 'Bowl only'
            : 'Unproven',
    }
  })
  const ratings = rankPlayers(rated, 0)
  return { ...result, ...scores, ratings, health: health(ratings, s) }
}
