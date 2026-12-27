import React, { useMemo, useState } from 'react'
import { cr } from './pricing.js'
import {
  computePurse,
  purseDefaults,
  pursePresets,
  maxCaptainPrice,
  validateManualPurse,
} from './purse.js'

export function PurseSetup({ state, setState }) {
  const m = state.market
  const locked = Boolean(m?.locked || m?.purseLocked || state.auctionStatus !== 'upcoming')
  const savedSettings = m?.purseSettings || purseDefaults

  const [teams, setTeams] = useState(m?.purseSnapshot?.T ?? 2)
  const [squadSize, setSquadSize] = useState(m?.purseSnapshot?.S ?? m?.squadSize ?? 8)
  const [roundCr, setRoundCr] = useState(savedSettings.purse_round_cr)
  const [minCr, setMinCr] = useState(savedSettings.purse_min_cr)
  const [maxCr, setMaxCr] = useState(savedSettings.purse_max_cr)
  const [selectedPreset, setSelectedPreset] = useState(() => {
    const savedM = m?.purseSnapshot?.m ?? savedSettings.competitiveness_m
    return pursePresets.find((p) => p.m === savedM)?.key ?? 'loose'
  })
  const [customM, setCustomM] = useState(m?.purseSnapshot?.m ?? savedSettings.competitiveness_m)
  const [manualInput, setManualInput] = useState('')
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  const highestCap = useMemo(() => maxCaptainPrice(m?.captains), [m?.captains])

  const presetResults = useMemo(() => {
    if (!m?.publication) return []
    return pursePresets.map((p) => {
      try {
        const calc = computePurse({
          pool: state.playerPool,
          publication: m.publication,
          teams,
          squadSize,
          settings: {
            competitiveness_m: p.m,
            purse_round_cr: roundCr,
            purse_min_cr: minCr,
            purse_max_cr: maxCr,
          },
        })
        return { ...p, calc, error: null }
      } catch (e) {
        return { ...p, calc: null, error: e.message }
      }
    })
  }, [m?.publication, state.playerPool, teams, squadSize, roundCr, minCr, maxCr])

  const activeCalc = useMemo(() => {
    if (!m?.publication) return null
    try {
      return computePurse({
        pool: state.playerPool,
        publication: m.publication,
        teams,
        squadSize,
        settings: {
          competitiveness_m: customM,
          purse_round_cr: roundCr,
          purse_min_cr: minCr,
          purse_max_cr: maxCr,
        },
      })
    } catch {
      return null
    }
  }, [m?.publication, state.playerPool, teams, squadSize, customM, roundCr, minCr, maxCr])

  if (!m) {
    return (
      <section className="purse-setup" style={{ padding: 16, borderRadius: 12, border: '1px solid rgba(255,255,255,0.1)', marginBottom: 16 }}>
        <h3 style={{ margin: '0 0 6px' }}>Purse Setup</h3>
        <p style={{ margin: 0, opacity: 0.75, fontSize: 13 }}>
          Publish ratings first to compute the auction purse from the pinned rating run.
        </p>
      </section>
    )
  }

  async function applyFormula(lock = false) {
    setErr('')
    setMsg('')
    setBusy(true)
    try {
      const ok = await setState((s) => s, {
        type: 'purse',
        mode: 'formula',
        teams: Number(teams),
        squadSize: Number(squadSize),
        settings: {
          competitiveness_m: Number(customM),
          purse_round_cr: Number(roundCr),
          purse_min_cr: Number(minCr),
          purse_max_cr: Number(maxCr),
        },
        lock,
      })
      if (ok) setMsg(lock ? 'Purse applied and locked.' : 'Purse updated from formula.')
    } catch (e) {
      setErr(e.message)
    } finally {
      setBusy(false)
    }
  }

  async function applyManual() {
    setErr('')
    setMsg('')
    try {
      const lakh = Math.round(Number(manualInput) * 100)
      validateManualPurse(lakh, m.captains)
      setBusy(true)
      const ok = await setState((s) => s, {
        type: 'purse',
        mode: 'manual',
        purseLakh: lakh,
        teams: Number(teams),
        squadSize: Number(squadSize),
      })
      if (ok) {
        setMsg(`Manual purse set to ${cr(lakh)}.`)
        setManualInput('')
      }
    } catch (e) {
      setErr(e.message)
    } finally {
      setBusy(false)
    }
  }

  async function lockOnly() {
    setErr('')
    setMsg('')
    setBusy(true)
    try {
      const ok = await setState((s) => s, {
        type: 'purse',
        mode: m.purseSource === 'manual' ? 'manual' : 'formula',
        purseLakh: m.purseLakh,
        teams: Number(teams),
        squadSize: Number(squadSize),
        settings: {
          competitiveness_m: Number(customM),
          purse_round_cr: Number(roundCr),
          purse_min_cr: Number(minCr),
          purse_max_cr: Number(maxCr),
        },
        lock: true,
      })
      if (ok) setMsg('Purse locked for this auction.')
    } catch (e) {
      setErr(e.message)
    } finally {
      setBusy(false)
    }
  }

  const cardStyle = {
    background: 'var(--panel)',
    border: '1px solid var(--edge)',
    borderRadius: 12,
    padding: 18,
    marginBottom: 16,
    color: 'var(--ink)',
  }

  const inputStyle = {
    width: '100%',
    padding: '7px 10px',
    borderRadius: 8,
    border: '1px solid rgba(255,255,255,0.16)',
    background: 'rgba(0,0,0,0.35)',
    color: 'var(--ink)',
    fontSize: 13,
  }

  return (
    <section className="purse-setup" style={cardStyle} aria-label="Adaptive purse setup">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
        <div>
          <h3 style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>
            Adaptive Purse{' '}
            <span style={{ fontSize: 12, padding: '2px 8px', borderRadius: 6, background: m.purseSource === 'manual' ? '#565449' : m.purseSource === 'formula' ? '#3e4034' : '#565449', color: 'var(--ink)', marginLeft: 6, textTransform: 'uppercase' }}>
              {m.purseSource || 'legacy'}
            </span>
            {locked && (
              <span style={{ fontSize: 12, padding: '2px 8px', borderRadius: 6, background: '#991B1B', color: 'var(--ink)', marginLeft: 6 }}>
                LOCKED
              </span>
            )}
          </h3>
          <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>
            Pinned run: <code>{m.runId?.slice(0, 8)}</code> · {m.publication?.publishedAt ? new Date(m.publication.publishedAt).toLocaleString() : 'Published'}
          </div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>CURRENT PURSE / TEAM</div>
          <div style={{ fontSize: 24, fontWeight: 600, color: 'var(--soft)' }}>{cr(m.purseLakh)}</div>
        </div>
      </div>

      {/* Inputs & stats */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: 10, marginBottom: 12 }}>
        <label style={{ fontSize: 12, color: 'var(--muted)' }}>
          Teams (T)
          <input disabled={locked} type="number" min="1" step="1" value={teams} onChange={(e) => setTeams(e.target.value)} style={inputStyle} />
        </label>
        <label style={{ fontSize: 12, color: 'var(--muted)' }}>
          Squad size (S)
          <input disabled={locked} type="number" min="1" step="1" value={squadSize} onChange={(e) => setSquadSize(e.target.value)} style={inputStyle} />
        </label>
        <label style={{ fontSize: 12, color: 'var(--muted)' }}>
          Round step (cr)
          <input disabled={locked} type="number" min="0.5" step="0.5" value={roundCr} onChange={(e) => setRoundCr(e.target.value)} style={inputStyle} />
        </label>
        <label style={{ fontSize: 12, color: 'var(--muted)' }}>
          Min purse (cr)
          <input disabled={locked} type="number" min="1" step="1" value={minCr} onChange={(e) => setMinCr(e.target.value)} style={inputStyle} />
        </label>
        <label style={{ fontSize: 12, color: 'var(--muted)' }}>
          Max purse (cr)
          <input disabled={locked} type="number" min="1" step="1" value={maxCr} onChange={(e) => setMaxCr(e.target.value)} style={inputStyle} />
        </label>
      </div>

      {activeCalc && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 120px), 1fr))', gap: 8, marginBottom: 12, padding: 10, borderRadius: 8, background: 'rgba(0,0,0,0.28)', fontSize: 12 }}>
          <div><span style={{ color: 'var(--muted)' }}>N (slots used):</span> <b>{activeCalc.N}</b></div>
          <div><span style={{ color: 'var(--muted)' }}>Pool size:</span> <b>{activeCalc.poolCount}</b></div>
          <div><span style={{ color: 'var(--muted)' }}>V (top N base):</span> <b>{cr(activeCalc.vLakh)}</b></div>
          <div><span style={{ color: 'var(--muted)' }}>Avg base / slot:</span> <b>{cr(activeCalc.avgBaseLakh)}</b></div>
        </div>
      )}

      {activeCalc?.poolShort && (
        <div role="alert" style={{ padding: '8px 12px', borderRadius: 8, background: 'rgba(216,207,188,0.18)', border: '1px solid rgba(216,207,188,0.5)', color: '#d8cfbc', fontSize: 12, marginBottom: 12 }}>
          ⚠️ {activeCalc.warning}
        </div>
      )}

      {/* Four Presets */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 120px), 1fr))', gap: 8, marginBottom: 12 }}>
        {presetResults.map((p) => {
          const active = selectedPreset === p.key && Number(customM) === p.m
          return (
            <button
              key={p.key}
              type="button"
              disabled={locked}
              aria-pressed={active}
              onClick={() => {
                setSelectedPreset(p.key)
                setCustomM(p.m)
              }}
              style={{
                padding: '10px 12px',
                borderRadius: 10,
                border: active ? '2px solid var(--accent)' : '1px solid rgba(255,255,255,0.14)',
                background: active ? 'var(--raised)' : 'rgba(0,0,0,0.25)',
                color: 'var(--ink)',
                cursor: locked ? 'not-allowed' : 'pointer',
                textAlign: 'left',
              }}
            >
              <div style={{ fontWeight: 600, fontSize: 13 }}>{p.label}</div>
              <div style={{ fontSize: 12, color: 'var(--soft)' }}>m {p.m.toFixed(1)}</div>
              <div style={{ fontSize: 18, fontWeight: 600, marginTop: 4 }}>
                {p.calc ? cr(p.calc.purseLakh) : '—'}
              </div>
            </button>
          )
        })}
      </div>

      {/* Preview Card */}
      {activeCalc && (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', padding: 12, borderRadius: 10, background: 'var(--raised)', border: '1px solid var(--line)', marginBottom: 12 }}>
          <div>
            <div style={{ fontSize: 12, color: 'var(--soft)' }}>PREVIEW PURSE PER TEAM</div>
            <div style={{ fontSize: 22, fontWeight: 600 }}>{cr(activeCalc.purseLakh)}</div>
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>
              raw {activeCalc.rawCr.toFixed(2)} cr → rounded to {roundCr} cr
            </div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: 12, color: 'var(--soft)' }}>EXPECTED AVG PREMIUM OVER BASE</div>
            <div style={{ fontSize: 22, fontWeight: 600 }}>{activeCalc.m.toFixed(2)}×</div>
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>equal to m</div>
          </div>
        </div>
      )}

      {/* Actions */}
      {!locked && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }}>
          <button type="button" disabled={busy || !activeCalc} onClick={() => applyFormula(false)} style={{ padding: '8px 14px', borderRadius: 8, background: 'var(--accent)', color: 'var(--bg)', border: 'none', fontWeight: 600, cursor: 'pointer' }}>
            Apply Formula Purse
          </button>
          <button type="button" disabled={busy || !activeCalc} onClick={lockOnly} style={{ padding: '8px 14px', borderRadius: 8, background: 'var(--raised)', color: 'var(--ink)', border: '1px solid rgba(255,255,255,0.2)', fontWeight: 600, cursor: 'pointer' }}>
            Lock Purse
          </button>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginLeft: 'auto' }}>
            <input
              type="number"
              step="0.5"
              min="0.5"
              aria-label="Manual purse override in crore"
              placeholder="Manual (cr, 0.5 step)"
              value={manualInput}
              onChange={(e) => setManualInput(e.target.value)}
              style={{ ...inputStyle, width: 170 }}
            />
            <button type="button" disabled={busy || !manualInput} onClick={applyManual} style={{ padding: '8px 12px', borderRadius: 8, background: '#565449', color: 'var(--ink)', border: 'none', fontWeight: 600, cursor: 'pointer' }}>
              Override
            </button>
          </div>
        </div>
      )}

      {highestCap > 0 && (
        <div style={{ fontSize: 12, color: 'var(--muted)' }}>
          Highest captain price set: <b>{cr(highestCap)}</b> (purse cannot be lower).
        </div>
      )}
      {err && <div role="alert" style={{ color: '#FCA5A5', fontSize: 12, marginTop: 6 }}>{err}</div>}
      {msg && <div style={{ color: '#c2cd9e', fontSize: 12, marginTop: 6 }}>{msg}</div>}
    </section>
  )
}
