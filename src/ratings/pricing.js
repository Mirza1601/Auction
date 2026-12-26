export const pricingDefaults = {
  min_lakh: 50,
  max_lakh: 500,
  step_lakh: 50,
  rating_lo: 2,
  rating_hi: 4.8,
  silver: 2.5,
  gold: 3.5,
  special: 4.5,
}
export const cr = (lakh) => (lakh / 100).toFixed(1) + ' cr'
export function validatePricing(s) {
  const {
    min_lakh: min,
    max_lakh: max,
    step_lakh: step,
    rating_lo: lo,
    rating_hi: hi,
    silver,
    gold,
    special,
  } = s
  if (
    ![min, max, step].every((v) => Number.isSafeInteger(v) && v > 0 && v <= 2147483647) ||
    step % 10 ||
    min % step ||
    max % step ||
    max < min
  )
    throw Error(
      'Use positive whole lakh amounts. Choose a step in tens of lakh that divides both price limits.',
    )
  if (!(
    lo >= 0 &&
    lo < hi &&
    hi <= 5 &&
    silver >= 0 &&
    silver < gold &&
    gold < special &&
    special <= 5
  ))
    throw Error('Rating bounds and card thresholds must increase within 0–5.')
}
export function priceLakh(overall, s = pricingDefaults, override = null) {
  if (override != null) {
    if (
      !Number.isSafeInteger(override) ||
      override < 0 ||
      override > 2147483647 ||
      override % pricingDefaults.step_lakh
    )
      throw Error('Price overrides must be multiples of ' + pricingDefaults.step_lakh + ' lakh.')
    return override
  }
  if (overall == null) return s.min_lakh
  const fraction = Math.max(
    0,
    Math.min(1, (overall / 20 - s.rating_lo) / (s.rating_hi - s.rating_lo)),
  )
  return (
    s.min_lakh +
    Math.round(fraction * ((s.max_lakh - s.min_lakh) / s.step_lakh) + 1e-10) * s.step_lakh
  )
}
export const profileId = (p) => p.masterPlayerId || p.id
export function cardFor(publication, id) {
  if (publication?.status !== 'published') return null
  return (
    publication.cards.find((c) => c.id === id) ?? {
      id,
      overall: null,
      basePriceLakh: publication.settings.min_lakh,
      unrated: ['bat', 'bowl', 'field'],
      parts: {},
      tier: 'bronze',
    }
  )
}
export function tags(p) {
  return [
    p.overall == null && 'Unrated',
    p.provisional && 'Provisional',
    p.pureBatter && 'Pure batter',
    p.manual && 'Manual',
    p.priceOverride && 'Override',
  ]
    .filter(Boolean)
    .join(' · ')
}
export function publicSnapshot(run, prior) {
  if (run?.status !== 'draft' || !run.included.length) throw Error('Load a committed draft first.')
  const s = run.settings
  validatePricing(s)
  const settings = Object.fromEntries(Object.keys(pricingDefaults).map((key) => [key, s[key]]))
  let changedRatings = 0,
    changedPrices = 0
  const cards = run.ratings.map((p) => {
    const old = prior?.cards.find((c) => c.id === p.id)
    const basePriceLakh =
      p.engine === 'V2' ? p.basePriceLakh : priceLakh(p.overall, s, run.profiles[p.id]?.priceLakh)
    const r = p.overall / 20
    const tier =
      r >= s.special ? 'special' : r >= s.gold ? 'gold' : r >= s.silver ? 'silver' : 'bronze'
    const { id, name, overall, bat, bowl, field, manual, provisional, unrated } = p
    if (
      !old ||
      !!old.pureBatter !== !!p.pureBatter ||
      ['overall', 'bat', 'bowl', 'field', 'ar'].some((k) => old[k] !== p[k])
    )
      changedRatings++
    if (old?.basePriceLakh !== basePriceLakh) changedPrices++
    return {
      id,
      name,
      overall,
      ...(p.engine === 'V2' ? { ar: p.ar, engine: 'V2' } : {}),
      prevOverall: old?.overall ?? null,
      ...(p.pureBatter && { pureBatter: true }),
      bat,
      bowl,
      field,
      manual,
      provisional,
      unrated: [...unrated],
      tier,
      basePriceLakh,
      priceOverride: run.profiles[id]?.priceLakh != null,
      parts:
        p.engine === 'V2'
          ? {}
          : Object.fromEntries(Object.entries(p.parts).map(([k, v]) => [k, v.score])),
    }
  })
  const removed = prior?.cards.filter((p) => !cards.some((c) => c.id === p.id)).length ?? 0
  return {
    publication: {
      id: run.id,
      status: 'published',
      publishedAt: new Date().toISOString(),
      settings,
      cards,
    },
    changedRatings: changedRatings + removed,
    changedPrices: changedPrices + removed,
  }
}
