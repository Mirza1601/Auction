import { label as dayLabel } from '../cards/date'
import { useEffect } from 'react'
import { fmtNum, fmtPct, findPublishedRating } from './lifetime'
import { stars } from '../ratings/engine'
import './stats.css'

function MiniBarChart({ title, series, valueKey, emptyLabel }) {
  if (!series || !series.length) {
    return (
      <div className="ls-chart">
        <h4>{title}</h4>
        <p className="ls-muted">{emptyLabel}</p>
      </div>
    )
  }
  const max = Math.max(1, ...series.map((d) => Number(d[valueKey]) || 0))
  return (
    <div className="ls-chart">
      <h4>{title}</h4>
      <div className="ls-bars" role="img" aria-label={title}>
        {series.map((d, i) => {
          const val = Number(d[valueKey]) || 0
          const height = Math.max(val > 0 ? 10 : 3, Math.round((val / max) * 100))
          return (
            <div className="ls-bar-col" key={i} title={`${d.label}: ${val}${d.notOut ? '*' : ''}`}>
              <span className="ls-bar-val">
                {val}
                {d.notOut ? '*' : ''}
              </span>
              <div className="ls-bar-track">
                <div
                  className={`ls-bar-fill${d.notOut ? ' not-out' : ''}`}
                  style={{ height: `${height}%` }}
                />
              </div>
              <span className="ls-bar-lbl">{d.label.replace(/^20\d\d-/, '')}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

export default function PlayerStatsDrawer({ player, auctionState, onClose }) {
  useEffect(() => {
    if (!player) return
    const onKey = (e) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [player, onClose])

  if (!player) return null

  const ratingCard = findPublishedRating(auctionState, player)
  const bat = player.batting || {}
  const bowl = player.bowling || {}
  const fld = player.fielding || {}

  return (
    <div className="ls-drawer-backdrop" onClick={onClose} role="presentation">
      <aside
        className="ls-drawer"
        role="dialog"
        aria-modal="true"
        aria-label={`${player.name} lifetime stats`}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="ls-drawer-head">
          <div>
            <h2>{player.name}</h2>
            <p className="ls-drawer-sub">
              {player.matches} {player.matches === 1 ? 'match' : 'matches'} played
              {ratingCard && ratingCard.overall != null && (
                <>
                  {' '}
                  · <strong className="ls-rating-pill">{stars(ratingCard.overall)}/5</strong>
                  {(ratingCard.tags || []).map((t) => (
                    <span className="ls-tag" key={t}>
                      {t}
                    </span>
                  ))}
                </>
              )}
            </p>
          </div>
          <button type="button" className="ls-close" onClick={onClose} aria-label="Close profile">
            ✕
          </button>
        </header>

        <div className="ls-drawer-body">
          {player.matches === 0 ? (
            <p className="ls-empty">No matches yet</p>
          ) : (
            <>
              <section className="ls-block">
                <h3>Batting {bat.lowSample && <span className="ls-low">Low sample</span>}</h3>
                <dl className="ls-grid">
                  <div>
                    <dt>Innings</dt>
                    <dd>{bat.innings}</dd>
                  </div>
                  <div>
                    <dt>Runs</dt>
                    <dd>{bat.runs}</dd>
                  </div>
                  <div>
                    <dt>Balls</dt>
                    <dd>{bat.balls}</dd>
                  </div>
                  <div>
                    <dt>4s / 6s</dt>
                    <dd>
                      {bat.fours} / {bat.sixes}
                    </dd>
                  </div>
                  <div>
                    <dt>SR</dt>
                    <dd>{fmtNum(bat.strikeRate, 2)}</dd>
                  </div>
                  <div>
                    <dt>Average</dt>
                    <dd>{fmtNum(bat.average, 2)}</dd>
                  </div>
                  <div>
                    <dt>Not outs</dt>
                    <dd>{bat.notOuts}</dd>
                  </div>
                  <div>
                    <dt>Dismissals</dt>
                    <dd>{bat.dismissals}</dd>
                  </div>
                  <div>
                    <dt>Highest</dt>
                    <dd>{bat.highestLabel || '—'}</dd>
                  </div>
                  <div>
                    <dt>Milestones</dt>
                    <dd>{bat.milestones}</dd>
                  </div>
                  <div>
                    <dt>Boundary %</dt>
                    <dd>{fmtPct(bat.boundaryPct)}</dd>
                  </div>
                </dl>
              </section>

              <section className="ls-block">
                <h3>Bowling {bowl.lowSample && <span className="ls-low">Low sample</span>}</h3>
                <dl className="ls-grid">
                  <div>
                    <dt>Matches</dt>
                    <dd>{bowl.matchesBowled}</dd>
                  </div>
                  <div>
                    <dt>Overs</dt>
                    <dd>{bowl.overs}</dd>
                  </div>
                  <div>
                    <dt>Runs</dt>
                    <dd>{bowl.runs}</dd>
                  </div>
                  <div>
                    <dt>Wickets</dt>
                    <dd>{bowl.wickets}</dd>
                  </div>
                  <div>
                    <dt>Economy</dt>
                    <dd>{fmtNum(bowl.economy, 2)}</dd>
                  </div>
                  <div>
                    <dt>Average</dt>
                    <dd>{fmtNum(bowl.average, 2)}</dd>
                  </div>
                  <div>
                    <dt>SR</dt>
                    <dd>{fmtNum(bowl.strikeRate, 1)}</dd>
                  </div>
                  <div>
                    <dt>Best</dt>
                    <dd>{bowl.bestFigures || '—'}</dd>
                  </div>
                  <div>
                    <dt>Hauls</dt>
                    <dd>{bowl.hauls}</dd>
                  </div>
                </dl>
              </section>

              <section className="ls-block">
                <h3>Fielding</h3>
                <dl className="ls-grid">
                  <div>
                    <dt>Matches</dt>
                    <dd>{fld.matches}</dd>
                  </div>
                  <div>
                    <dt>Catches</dt>
                    <dd>{fld.catches}</dd>
                  </div>
                  <div>
                    <dt>Run-outs</dt>
                    <dd>{fld.runOuts}</dd>
                  </div>
                  <div>
                    <dt>Stumpings</dt>
                    <dd>{fld.stumpings}</dd>
                  </div>
                  <div>
                    <dt>Total</dt>
                    <dd>{fld.contributions}</dd>
                  </div>
                  <div>
                    <dt>Per match</dt>
                    <dd>{fmtNum(fld.perMatch, 2)}</dd>
                  </div>
                </dl>
              </section>

              <div className="ls-charts">
                <MiniBarChart
                  title="Runs per innings"
                  series={player.runsSeries}
                  valueKey="runs"
                  emptyLabel="No batting innings yet."
                />
                <MiniBarChart
                  title="Wickets per match"
                  series={player.wicketsSeries}
                  valueKey="wickets"
                  emptyLabel="No bowling spells yet."
                />
              </div>

              <section className="ls-block">
                <h3>Match log ({player.log?.length || 0})</h3>
                <div className="ls-log">
                  {[...(player.log || [])].reverse().map((m) => (
                    <article className="ls-log-item" key={m.matchNumber}>
                      <div className="ls-log-top">
                        <b>
                          {`Match ${m.matchNumber}`}
                          {m.playedOn && ` / ${dayLabel(m.playedOn)}`}
                        </b>
                        <span>
                          {m.teamA} v/s {m.teamB}
                        </span>
                      </div>
                      {m.result && <p className="ls-log-res">{m.result}</p>}
                      <div className="ls-log-lines">
                        {m.batting.map((b, i) => (
                          <span key={`bat-${i}`}>
                            Bat:{' '}
                            <b>
                              {b.runs}
                              {b.notOut ? '*' : ''}
                            </b>{' '}
                            ({b.balls}b, {b.fours}×4, {b.sixes}×6)
                          </span>
                        ))}
                        {m.bowling.map((bw, i) => (
                          <span key={`bowl-${i}`}>
                            Bowl:{' '}
                            <b>
                              {bw.wickets}/{bw.runs}
                            </b>{' '}
                            ({bw.overs} ov)
                          </span>
                        ))}
                        {m.fielding.catches + m.fielding.runOuts + m.fielding.stumpings > 0 && (
                          <span>
                            Field:{' '}
                            {[
                              m.fielding.catches && `${m.fielding.catches}c`,
                              m.fielding.runOuts && `${m.fielding.runOuts}ro`,
                              m.fielding.stumpings && `${m.fielding.stumpings}st`,
                            ]
                              .filter(Boolean)
                              .join(', ')}
                          </span>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            </>
          )}
        </div>
      </aside>
    </div>
  )
}
