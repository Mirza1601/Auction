import React, { useMemo } from 'react'
import { cr } from './pricing.js'
import { auctionReport } from './purse.js'

export function AuctionReport({ state, historyAuctions = [] }) {
  const report = useMemo(() => auctionReport(state), [state])
  const allRows = useMemo(() => {
    const past = historyAuctions.map((a) => {
      const s = a.state_json || a
      return { ...auctionReport(s), id: a.id || s.market?.id || 'legacy', title: a.title || `Auction ${(a.id || '').slice(0, 8)}` }
    })
    const ids = new Set(past.map((r) => r.id))
    return ids.has(report.id) ? past : [report, ...past]
  }, [report, historyAuctions])

  const cardStyle = {
    background: 'var(--panel)',
    border: '1px solid var(--edge)',
    borderRadius: 12,
    padding: 18,
    marginBottom: 16,
    color: 'var(--ink)',
  }

  return (
    <section aria-label="Post-auction report" style={{ maxWidth: 960, margin: '0 auto', padding: '16px 0' }}>
      <div style={cardStyle}>
        <h2 style={{ margin: '0 0 6px', fontSize: 22, fontWeight: 600 }}>Post-Auction Report</h2>
        <p style={{ margin: '0 0 14px', fontSize: 13, color: 'var(--soft)' }}>{report.note}</p>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 10, marginBottom: 16 }}>
          <div style={{ padding: 12, borderRadius: 10, background: 'rgba(0,0,0,0.3)' }}>
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>AVG PREMIUM</div>
            <div style={{ fontSize: 22, fontWeight: 600 }}>
              {report.avgPremium != null ? `${report.avgPremium.toFixed(2)}×` : '—'}
            </div>
          </div>
          <div style={{ padding: 12, borderRadius: 10, background: 'rgba(0,0,0,0.3)' }}>
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>TARGET m USED</div>
            <div style={{ fontSize: 22, fontWeight: 600 }}>
              {report.m != null ? report.m.toFixed(2) : 'Legacy'}
            </div>
          </div>
          <div style={{ padding: 12, borderRadius: 10, background: 'rgba(0,0,0,0.3)' }}>
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>UNSOLD PLAYERS</div>
            <div style={{ fontSize: 22, fontWeight: 600 }}>{report.unsoldCount}</div>
          </div>
          <div style={{ padding: 12, borderRadius: 10, background: 'rgba(0,0,0,0.3)' }}>
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>TOTAL LEFTOVER PURSE</div>
            <div style={{ fontSize: 22, fontWeight: 600 }}>{cr(report.totalLeftLakh)}</div>
          </div>
        </div>

        <h3 style={{ margin: '0 0 8px', fontSize: 14, color: 'var(--muted)' }}>PER TEAM</h3>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr style={{ textAlign: 'left', borderBottom: '1px solid rgba(255,255,255,0.12)', color: 'var(--muted)' }}>
                <th style={{ padding: 8 }}>Team</th>
                <th style={{ padding: 8 }}>Spent</th>
                <th style={{ padding: 8 }}>Left</th>
                <th style={{ padding: 8 }}>Players Bought</th>
              </tr>
            </thead>
            <tbody>
              {report.teams.map((t) => (
                <tr key={t.side} style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
                  <td style={{ padding: 8, fontWeight: 600 }}>{t.name}</td>
                  <td style={{ padding: 8 }}>{cr(t.spentLakh)}</td>
                  <td style={{ padding: 8 }}>{cr(t.leftLakh)}</td>
                  <td style={{ padding: 8 }}>{t.playersBought}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div style={cardStyle}>
        <h3 style={{ margin: '0 0 10px', fontSize: 16, fontWeight: 600 }}>Auction History (Premium vs m)</h3>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr style={{ textAlign: 'left', borderBottom: '1px solid rgba(255,255,255,0.12)', color: 'var(--muted)' }}>
                <th style={{ padding: 8 }}>Auction</th>
                <th style={{ padding: 8 }}>Source</th>
                <th style={{ padding: 8 }}>Purse</th>
                <th style={{ padding: 8 }}>m</th>
                <th style={{ padding: 8 }}>Avg Premium</th>
                <th style={{ padding: 8 }}>Unsold</th>
                <th style={{ padding: 8 }}>Leftover</th>
              </tr>
            </thead>
            <tbody>
              {allRows.map((row) => (
                <tr key={row.id} style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
                  <td style={{ padding: 8, fontWeight: 600 }}>{row.title}</td>
                  <td style={{ padding: 8, textTransform: 'uppercase', fontSize: 11 }}>{row.purseSource}</td>
                  <td style={{ padding: 8 }}>{row.purseLakh != null ? cr(row.purseLakh) : '—'}</td>
                  <td style={{ padding: 8 }}>{row.m != null ? row.m.toFixed(2) : '—'}</td>
                  <td style={{ padding: 8 }}>{row.avgPremium != null ? `${row.avgPremium.toFixed(2)}×` : '—'}</td>
                  <td style={{ padding: 8 }}>{row.unsoldCount}</td>
                  <td style={{ padding: 8 }}>{cr(row.totalLeftLakh)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  )
}
