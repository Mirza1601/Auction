import { compareValues, findStatsPlayer } from './lifetime.js'

// The published cards already carry the engine's impact tie-break in their order.
export function publishedStandings(stats, discipline = 'overall') {
  const publication = stats.publication
  if (!stats.settings?.lifetime_stats_public || publication?.status !== 'published') return []
  let rank = 0
  return (publication.cards || [])
    .filter((card) => Number.isFinite(card[discipline]))
    .sort((a, b) => (discipline === 'overall' ? 0 : b[discipline] - a[discipline]))
    .map((card) => {
      const player = findStatsPlayer(stats, card)
      return {
        id: card.id,
        playerId: player?.id,
        name: player?.name || card.name,
        rank: ++rank,
        matches: player?.matches ?? null,
        rating: card[discipline] / 20,
        tags:
          card.tags ??
          [card.tier, card.provisional && 'Provisional', card.pureBatter && 'Pure batter'].filter(
            Boolean,
          ),
      }
    })
}

export function visibleStandings(standings, search, tag, { key, dir }) {
  const q = search.trim().toLowerCase()
  return standings
    .filter((p) => (!tag || p.tags.includes(tag)) && p.name.toLowerCase().includes(q))
    .sort((a, b) => compareValues(a[key], b[key], dir) || a.rank - b.rank)
}
