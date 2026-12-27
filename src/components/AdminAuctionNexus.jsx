import { LiveLot, Slots, TeamPicker, useCompact } from './LiveLot'
import ConfirmSheet from './ConfirmSheet'
import { PlayerCard, Strength } from '../ratings/Published.jsx'
import { PurseSetup } from '../ratings/PurseSetup.jsx'
import { AuctionReport } from '../ratings/AuctionReport.jsx'
import { balance } from '../ratings/market.js'
/**
 * AdminAuctionNexus.jsx
 *
 * Wraps the existing AuctionNexus app logic for admin use.
 * Adds: Auction Status control bar (Start / Pause / Resume / End / Reset)
 * All existing AuctionNexus views and functionality are preserved exactly.
 */

import { useState, useEffect, useCallback, useRef } from 'react'
import PlayerMasterLibrary from './PlayerMasterLibrary'
import { loadBook } from '../ratings/identities'

// ─── Re-export all shared constants / helpers from original ──────────────────

const ROLES = ['Batter', 'Bowler', 'All Rounder', 'Wicket Keeper']
const ROLE_COLORS = {
  Batter: '#bcbbaa',
  Bowler: '#c2cd9e',
  'All Rounder': '#d8cfbc',
  'Wicket Keeper': '#d8cfbc',
}
const ROLE_SHORT = {
  Batter: 'BAT',
  Bowler: 'BWL',
  'All Rounder': 'AR',
  'Wicket Keeper': 'WK',
}
const BID_INCREMENTS = [0.5, 1, 2, 5, 10]

function activate(event) {
  if (event.currentTarget === event.target && ['Enter',' '].includes(event.key)) {
    event.preventDefault()
    event.currentTarget.click()
  }
}
function genId() {
  return Math.random().toString(36).slice(2, 10)
}
function formatCr(val) {
  return `₹${Number(val).toFixed(1)} Cr`
}

const AVATAR_BG = ['#3e4034','#484538','#35362e','#484538']

function PlayerAvatar({ player, size = 64 }) {
  const color = AVATAR_BG[player.name.charCodeAt(0) % AVATAR_BG.length]
  const initials = player.name.split(' ').map(w => w[0]).slice(0,2).join('').toUpperCase()
  if (player.image) {
    return (
      <div style={{ width: size, height: size, borderRadius: '50%', border: '2px solid var(--line)', flexShrink: 0, overflow: 'hidden', background: 'var(--panel)' }}>
        <img loading="lazy" decoding="async" src={player.image} alt={player.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
      </div>
    )
  }
  return (
    <div style={{
      width: size, height: size, borderRadius: '50%',
      background: color,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      fontSize: size * 0.32, fontWeight: 600, color: 'var(--ink)',
      border: '2px solid var(--line)', flexShrink: 0,
      fontFamily: 'var(--body)', letterSpacing: '0.02em'
    }}>
      {initials}
    </div>
  )
}

function RoleBadge({ role, small }) {
  const color = ROLE_COLORS[role] || '#d8cfbc'
  return (
    <span style={{
      background: `${color}22`, border: `1px solid ${color}55`,
      color, borderRadius: 4, padding: small ? '1px 5px' : '2px 8px',
      fontSize: small ? 10 : 11, fontWeight: 600, letterSpacing: '0.02em',
      fontFamily: 'var(--body)', whiteSpace: 'nowrap'
    }}>
      {small ? ROLE_SHORT[role] : role?.toUpperCase()}
    </span>
  )
}

function GlassCard({ children, style, className, onClick }) {
  return (
    <div onClick={onClick} className={className} style={{
      background: 'var(--panel)', border: '1px solid var(--edge)',
      borderRadius: 12,
      ...style
    }}>
      {children}
    </div>
  )
}

function SectionTitle({ children }) {
  return (
    <div style={{
      fontSize: 12, fontWeight: 600, letterSpacing: '0.02em',
      color: 'var(--accent)', textTransform: 'uppercase', marginBottom: 8,
      fontFamily: 'var(--body)'
    }}>{children}</div>
  )
}

function Btn({ children, onClick, variant = 'primary', small, disabled, style, title }) {
  const base = {
    border: 'none', cursor: disabled ? 'not-allowed' : 'pointer',
    borderRadius: 6, fontFamily: 'var(--body)',
    fontWeight: 600, letterSpacing: '0.02em',
    padding: small ? '4px 10px' : '8px 16px',
    fontSize: small ? 13 : 14, minHeight: small ? 34 : 42,
    transition: 'background-color .18s, transform .18s', opacity: disabled ? 0.4 : 1,
    ...style
  }
  const variants = {
    primary: { background: 'var(--accent)', color: 'var(--bg)' },
    secondary: { background: 'var(--panel)', color: '#e6dfd0', border: '1px solid var(--edge)' },
    danger: { background: 'rgba(239,68,68,0.15)', color: '#efac9b', border: '1px solid rgba(239,68,68,0.3)' },
    success: { background: 'rgba(181,194,143,0.15)', color: '#c2cd9e', border: '1px solid rgba(181,194,143,0.3)' },
    accent: { background: 'rgba(216,207,188,0.12)', color: '#bcbbaa', border: '1px solid rgba(216,207,188,0.3)' },
    ghost: { background: 'transparent', color: 'var(--muted)', border: '1px solid rgba(160,155,139,0.3)' },
    teamA: { background: '#565449', color: 'var(--ink)' },
    teamB: { background: '#3e4034', color: 'var(--ink)' },
  }
  return (
    <button aria-label={title} data-variant={variant} disabled={disabled} onClick={onClick} title={title} style={{ ...base, ...variants[variant] }}>
      {children}
    </button>
  )
}

function Input({ value, onChange, placeholder,label, type = 'text', style }) {
  return (
    <input aria-label={label||placeholder} inputMode={type==="number"?"decimal":undefined} type={type} value={value} onChange={onChange} placeholder={placeholder}
      style={{
        background: 'rgba(255,255,255,0.04)', border: '1px solid var(--edge)',
        borderRadius: 6, color: '#e6dfd0', padding: '7px 11px', fontSize: 13,
        fontFamily: 'var(--body)', outline: 'none', width: '100%',
        ...style
      }}
    />
  )
}

// ─── Auction Status Control Bar (new component) ──────────────────────────────

function AuctionStatusBar({ state, setState, notify }) {
  const status = state.auctionStatus || 'upcoming'

  async function setStatus(newStatus) {
    if (!await setState(s => ({ ...s, auctionStatus: newStatus }))) return
    const labels = { live: '🔴 Auction is now LIVE!', paused: '⏸ Auction Paused', completed: '✓ Auction Ended', upcoming: 'Reset to Upcoming' }
    notify(labels[newStatus] || newStatus, newStatus === 'live' ? 'success' : 'info')
  }

  async function fullReset() {
    if (!window.confirm('⚠️ FULL RESET — This will erase EVERYTHING including all players, teams, and history. This will also update for all viewers. Are you sure?')) return
    if (!await setState({
      view: 'setup',
      auctionStatus: 'upcoming',
      teamA: { teamName: 'Team A', captain: 'Captain A', purse: 100, players: [] },
      teamB: { teamName: 'Team B', captain: 'Captain B', purse: 100, players: [] },
      playerPool: [],
      activePlayerId: null,
      currentBid: 0,
      currentBidder: null,
      auctionHistory: [],
      trades: [],
      bidLog: [],
      lastSale: null,
      setupDone: false,
    }, {type:'new'})) return
    notify('Full reset complete', 'info')
  }

  const statusConfig = {
    upcoming: { color: '#bdb9ae', label: 'UPCOMING' },
    live: { color: '#c2cd9e', label: '● LIVE', glow: true },
    paused: { color: '#d8cfbc', label: '⏸ PAUSED' },
    completed: { color: '#d8cfbc', label: '✓ COMPLETED' },
  }
  const sc = statusConfig[status] || statusConfig.upcoming

  return (
    <div className="auction-status" style={{
      background: 'var(--bg)', borderBottom: '1px solid var(--edge)',
      padding: '8px 20px', display: 'flex', alignItems: 'center', gap: 12, flexShrink: 0
    }}>
      <div style={{ fontSize: 12, color: 'var(--muted)', letterSpacing: '0.02em', fontFamily: 'var(--body)' }}>AUCTION STATUS</div>
      <div style={{
        display: 'inline-flex', alignItems: 'center',
        background: `${sc.color}22`, border: `1px solid ${sc.color}44`,
        borderRadius: 20, padding: '3px 12px',
        color: sc.color, fontSize: 12, fontWeight: 600, fontFamily: 'var(--body)',
        letterSpacing: '0.02em',

      }}>
        {sc.label}
      </div>
      <div style={{ display: 'flex', gap: 6 }}>
        {status === 'upcoming' && (
          <Btn onClick={() => setStatus('live')} variant="success" small>Start Auction</Btn>
        )}
        {status === 'live' && (
          <>
            <Btn onClick={() => setStatus('paused')} variant="secondary" small>Pause</Btn>
            <Btn onClick={() => setStatus('completed')} variant="ghost" small>End Auction</Btn>
          </>
        )}
        {status === 'paused' && (
          <>
            <Btn onClick={() => setStatus('live')} variant="success" small>Resume</Btn>
            <Btn onClick={() => setStatus('completed')} variant="ghost" small>End Auction</Btn>
          </>
        )}
        {status === 'completed' && !state.market && (
          <Btn onClick={() => setStatus('upcoming')} variant="secondary" small>↺ Reset Status</Btn>
        )}
      </div>
      <div style={{ marginLeft: 'auto' }}>
        <Btn onClick={fullReset} variant="danger" small style={{ borderColor: 'rgba(239,68,68,0.6)', background: 'rgba(239,68,68,0.25)' }}>
          ⚠ Full Reset
        </Btn>
      </div>
    </div>
  )
}

// ─── SetupView ───────────────────────────────────────────────────────────────

function SetupView({ state, setState }) {
  const [teamNameA, setTeamNameA] = useState(state.teamA.teamName || 'Team A')
  const [captainA, setCaptainA]   = useState(state.teamA.captain || 'Captain A')
  const [purseA, setPurseA]       = useState(state.teamA.purse)
  const [teamNameB, setTeamNameB] = useState(state.teamB.teamName || 'Team B')
  const [captainB, setCaptainB]   = useState(state.teamB.captain || 'Captain B')
  const [purseB, setPurseB]       = useState(state.teamB.purse)

  async function save() {
    await setState(s => ({
      ...s,
      teamA: { ...s.teamA, teamName: teamNameA || 'Team A', captain: captainA, purse: parseFloat(purseA) || 100 },
      teamB: { ...s.teamB, teamName: teamNameB || 'Team B', captain: captainB, purse: parseFloat(purseB) || 100 },
      setupDone: true,
      view: 'pool'
    }))
  }

  return (
    <div className="setup-form">
      <h1>Team setup</h1>
      <div className="setup-teams" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 16 }}>
        <div className="setup-team"><h2>Team A</h2>
          <div style={{ marginBottom: 12 }}>
            <div className="field-name">Team name</div>
            <Input label="Team A name" value={teamNameA} onChange={e => setTeamNameA(e.target.value)} placeholder="e.g. Mumbai Indians" />
          </div>
          <div style={{ marginBottom: 12 }}>
            <div className="field-name">Captain name</div>
            {state.market ? state.teamA.captain || 'Optional · Captain Setup' : <Input label="Team A captain" value={captainA} onChange={e => setCaptainA(e.target.value)} placeholder="e.g. Rohit Sharma" />}
          </div>
          <div>
            <div className="field-name">Purse (Cr)</div>
            {state.market ? formatCr(state.teamA.purse) : <Input type="number" label="Team A purse" value={purseA} onChange={e => setPurseA(e.target.value)} placeholder="100" />}
          </div>
        </div>

        <div className="setup-team"><h2>Team B</h2>
          <div style={{ marginBottom: 12 }}>
            <div className="field-name">Team name</div>
            <Input label="Team B name" value={teamNameB} onChange={e => setTeamNameB(e.target.value)} placeholder="e.g. Chennai Super Kings" />
          </div>
          <div style={{ marginBottom: 12 }}>
            <div className="field-name">Captain name</div>
            {state.market ? state.teamB.captain || 'Optional · Captain Setup' : <Input label="Team B captain" value={captainB} onChange={e => setCaptainB(e.target.value)} placeholder="e.g. MS Dhoni" />}
          </div>
          <div>
            <div className="field-name">Purse (Cr)</div>
            {state.market ? formatCr(state.teamB.purse) : <Input type="number" label="Team B purse" value={purseB} onChange={e => setPurseB(e.target.value)} placeholder="100" />}
          </div>
        </div>
      </div>

      {state.market && <PurseSetup state={state} setState={setState} />}

      <GlassCard style={{ padding: 20 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>Fill in team details above, then continue to add players.</div>
          <Btn onClick={save} variant="primary">Continue to Player Pool →</Btn>
        </div>
      </GlassCard>
    </div>
  )
}

// ─── PlayerPoolView ──────────────────────────────────────────────────────────

function PlayerPoolView({ state, setState }) {
  const [profiles] = useState(() => {
    try { return loadBook().created } catch { return [] }
  })
  const candidates = profiles.filter(p => !state.playerPool.some(a => a.masterPlayerId === p.id))
  const [search, setSearch] = useState('')
  const [roleFilter, setRoleFilter] = useState('All')
  const [editing, setEditing] = useState(null)
  const [showForm, setShowForm] = useState(false)
  const [form, setForm] = useState({ name: '', role: 'Batter', basePrice: 1, image: '' })
  const imageInputRef = useRef(null)

  const filtered = state.playerPool.filter(p =>
    !p.isCaptain && (roleFilter === 'All' || p.role === roleFilter) &&
    (p.name.toLowerCase().includes(search.toLowerCase()))
  )

  function openAdd() {
    setForm({ name: '', role: 'Batter', basePrice: 1, image: '' })
    setEditing(null)
    setShowForm(true)
  }

  function openEdit(p) {
    setForm({ name: p.name, role: p.role, basePrice: p.basePrice, image: p.image || '' })
    setEditing(p.id)
    setShowForm(true)
  }

  function handleImageUpload(e) {
    const file = e.target.files[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = ev => setForm(f => ({ ...f, image: ev.target.result }))
    reader.readAsDataURL(file)
  }

  async function savePlayer() {
    if (!form.name.trim()) return
    if (form.fromScoresheet && (state.auctionStatus === 'live' || !state.market && !(Number(form.basePrice) > 0))) {
      window.alert('Enter a positive base price before the auction starts.')
      return
    }
    if (editing) {
      await setState(s => ({ ...s, playerPool: s.playerPool.map(p => p.id === editing ? { ...p, ...form, basePrice: parseFloat(form.basePrice) } : p) }))
    } else {
      await setState(s => ({ ...s, playerPool: [...s.playerPool, { id: genId(), ...form, basePrice: parseFloat(form.basePrice) || 1, status: 'available' }] }))
    }
    setShowForm(false)
  }

  async function deletePlayer(id) {
    await setState(s => ({ ...s, playerPool: s.playerPool.filter(p => p.id !== id) }))
  }

  async function importPool() {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.json'
    input.onchange = e => {
      const file = e.target.files[0]
      if (!file) return
      const reader = new FileReader()
      reader.onload = async ev => {
        try {
          const data = JSON.parse(ev.target.result)
          if (Array.isArray(data)) {
            await setState(s => ({ ...s, playerPool: data.map(p => ({ ...p, id: p.id || genId(), status: p.status || 'available' })) }))
          }
        } catch {}
      }
      reader.readAsText(file)
    }
    input.click()
  }

  const byRole = ROLES.reduce((acc, r) => {
    acc[r] = state.playerPool.filter(p => !p.isCaptain && p.role === r).length
    return acc
  }, {})

  return (
    <div className="player-pool" style={{ padding: '24px 28px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 24 }}>
        <div>
          <h2 style={{ margin: 0, color: 'var(--ink)', fontSize: 22, fontFamily: 'var(--body)', fontWeight: 600 }}>Player Pool</h2>
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>{state.playerPool.filter(p=>!p.isCaptain).length} players total</div>
        </div>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Btn onClick={importPool} variant="ghost" small>Import JSON</Btn>
          <Btn onClick={openAdd} variant="primary" small>+ Add Player</Btn>
          {state.playerPool.length > 0 && (
            <Btn onClick={() => setState(s => ({ ...s, view: 'auction' }))} variant="success" small>{state.market ? 'Open Auction →' : 'Start Auction →'}</Btn>
          )}
        </div>
      </div>

      <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
        <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search players..." style={{ width: 200 }} />
        {['All', ...ROLES].map(r => (
          <button key={r} onClick={() => setRoleFilter(r)} style={{
            background: roleFilter === r ? 'var(--edge)' : 'rgba(255,255,255,0.04)',
            border: `1px solid ${roleFilter === r ? 'var(--line)' : 'var(--edge)'}`,
            color: roleFilter === r ? '#e6dfd0' : '#bdb9ae', borderRadius: 6,
            padding: '5px 12px', cursor: 'pointer', fontSize: 12,
            fontFamily: 'var(--body)', fontWeight: 600
          }}>
            {r} {r !== 'All' ? `(${byRole[r] || 0})` : `(${state.playerPool.length})`}
          </button>
        ))}
      </div>

      {!!candidates.length && <GlassCard style={{ padding: 14, marginBottom: 16 }}>
        <SectionTitle>From scoresheet · Review for auction</SectionTitle>
        {candidates.map(p => <Btn key={p.id} small variant="ghost" disabled={state.auctionStatus === 'live'} onClick={() => {
          setForm({ name: p.name, role: 'All Rounder', basePrice: '', image: '', masterPlayerId: p.id, fromScoresheet: true })
          setEditing(null)
          setShowForm(true)
        }}>{p.name} · Review</Btn>)}
      </GlassCard>}

      {showForm && (
        <GlassCard style={{ padding: 20, marginBottom: 16 }}>
          <SectionTitle>{editing ? 'Edit Player' : 'Add Player'}</SectionTitle>
          <div className="pool-inputs" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 120px', gap: 10, alignItems: 'end' }}>
            <div>
              <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 4 }}>Name</div>
              <Input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} placeholder="Player name" />
            </div>
            <div>
              <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 4 }}>Role</div>
              <select aria-label="Role" value={form.role} onChange={e => setForm(f => ({ ...f, role: e.target.value }))} style={{
                background: 'rgba(255,255,255,0.04)', border: '1px solid var(--edge)',
                borderRadius: 6, color: '#e6dfd0', padding: '7px 11px', fontSize: 13, width: '100%',
                fontFamily: 'var(--body)'
              }}>
                {ROLES.map(r => <option key={r} value={r}>{r}</option>)}
              </select>
            </div>
            <div>
              <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 4 }}>Base Price (Cr)</div>
              {state.market ? 'Published price' : <Input type="number" label="Base price in crore" value={form.basePrice} onChange={e => setForm(f => ({ ...f, basePrice: e.target.value }))} />}
            </div>
          </div>

          <div style={{ marginTop: 12 }}>
            <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 6 }}>Player Photo (optional)</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              {form.image ? (
                <img src={form.image} alt="preview" style={{ width: 56, height: 56, borderRadius: 8, objectFit: 'cover', border: '1px solid var(--line)' }} />
              ) : (
                <div style={{ width: 56, height: 56, borderRadius: 8, background: 'var(--panel)', border: '1px dashed var(--line)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20 }}>Photo</div>
              )}
              <div style={{ display: 'flex', gap: 8 }}>
                <input ref={imageInputRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={handleImageUpload} />
                <Btn onClick={() => imageInputRef.current?.click()} variant="secondary" small>Upload Photo</Btn>
                {form.image && <Btn onClick={() => setForm(f => ({ ...f, image: '' }))} variant="danger" small>Remove</Btn>}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
            <Btn onClick={savePlayer} variant="primary" small>Save</Btn>
            <Btn onClick={() => setShowForm(false)} variant="ghost" small>Cancel</Btn>
          </div>
        </GlassCard>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px,1fr))', gap: 10 }}>
        {filtered.map(p => (
          <GlassCard key={p.id} style={{ padding: 14, display: 'flex', alignItems: 'center', gap: 12 }}>
            <PlayerAvatar player={p} size={44} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ color: '#e6dfd0', fontWeight: 600, fontSize: 14, fontFamily: 'var(--body)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.name}</div>
              <PlayerCard state={state} player={p} compact />
              <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 3 }}>
                {p.fromScoresheet && <span style={{ color: '#e6dfd0', fontSize: 12 }}>From scoresheet</span>}
                <RoleBadge role={p.role} small />
                <span style={{ fontSize: 12, color: 'var(--accent)' }}>{formatCr(p.basePrice)}</span>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 4 }}>
              <Btn title={"Edit "+p.name} onClick={() => openEdit(p)} variant="ghost" small>Edit</Btn>
              <Btn title={"Delete "+p.name} onClick={() => deletePlayer(p.id)} variant="danger" small>✕</Btn>
            </div>
          </GlassCard>
        ))}
        {filtered.length === 0 && (
          <div style={{ gridColumn: '1/-1', textAlign: 'center', color: 'var(--muted)', padding: 40, fontSize: 14 }}>
            {state.playerPool.length === 0 ? 'No players yet. Add players to start.' : 'No players match your search.'}
          </div>
        )}
      </div>
    </div>
  )
}

// ─── SquadList ───────────────────────────────────────────────────────────────

function SquadList({ state, players, playerPool }) {
  if (!players.length) return <div style={{ color: 'var(--muted)', fontSize: 12, textAlign: 'center', padding: '12px 0' }}>No players yet</div>
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {players.map(pid => {
        const p = playerPool.find(x => x.id === pid)
        if (!p) return null
        return (
          <div key={pid} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '5px 8px', background: 'rgba(255,255,255,0.03)', borderRadius: 6 }}>
            <PlayerAvatar player={p} size={26} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 12, color: '#e6dfd0', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontFamily: 'var(--body)' }}>{p.name}</div>
              <PlayerCard state={state} player={p} compact />
            </div>
            {!state.market&&<RoleBadge role={p.role} small />}
            <div style={{ fontSize: 12, color: 'var(--accent)', whiteSpace: 'nowrap' }}>{formatCr(p.soldPrice || p.basePrice)}</div>
          </div>
        )
      })}
    </div>
  )
}

// ─── DraftBoardView ──────────────────────────────────────────────────────────

function DraftBoardView({ state, selectPlayer, setActiveTab }) {
  const [search, setSearch] = useState('')

  const grouped = ROLES.reduce((acc, role) => {
    acc[role] = state.playerPool.filter(p =>
      !p.isCaptain && p.role === role && p.name.toLowerCase().includes(search.toLowerCase())
    )
    return acc
  }, {})

  const statusStyle = {
    available: { border: 'var(--edge)', glow: '' },
    sold: { border: 'rgba(181,194,143,0.4)', glow: 'rgba(181,194,143,0.08)' },
    unsold: { border: 'rgba(160,155,139,0.3)', glow: '' },
  }

  return (
    <div className="board" style={{ height: '100%', overflow: 'auto', padding: '20px 24px' }}>
      <div style={{ display: 'flex', gap: 12, marginBottom: 20, alignItems: 'center' }}>
        <h2 style={{ margin: 0, color: 'var(--ink)', fontFamily: 'var(--body)', fontWeight: 600, fontSize: 20 }}>Draft Board</h2>
        <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search..." style={{ width: 200 }} />
        <div style={{ display: 'flex', gap: 12, marginLeft: 'auto', fontSize: 12 }}>
          {[{ color: 'var(--accent)', label: 'Available' }, { color: '#c2cd9e', label: 'Sold' }, { color: 'var(--muted)', label: 'Unsold' }].map(l => (
            <div key={l.label} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <div style={{ width: 8, height: 8, borderRadius: 2, background: l.color }} />
              <span style={{ color: 'var(--muted)' }}>{l.label}</span>
            </div>
          ))}
        </div>
      </div>
      {ROLES.map(role => (
        <div key={role} style={{ marginBottom: 24 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
            <div style={{ fontSize: 12, fontWeight: 600, color: ROLE_COLORS[role], letterSpacing: '0.02em', fontFamily: 'var(--body)' }}>{role.toUpperCase()}S</div>
            <div style={{ height: 1, flex: 1, background: `linear-gradient(to right, ${ROLE_COLORS[role]}44, transparent)` }} />
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>{grouped[role]?.length || 0}</div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px,1fr))', gap: 8 }}>
            {grouped[role]?.map(p => {
              const st = statusStyle[p.status] || statusStyle.available
              const soldTeam = p.soldTo
              return (
                <div key={p.id} role="button" aria-label={"Select "+p.name} aria-disabled={p.status==="sold"} tabIndex={p.status==="sold"?-1:0} onKeyDown={activate} onClick={() => { if (p.status !== 'sold') { selectPlayer(p.id); setActiveTab('auction') } }} style={{
                  background: p.status === 'sold' ? 'rgba(181,194,143,0.05)' : 'var(--panel)',
                  border: `1px solid ${st.border}`,
                  borderRadius: 8, padding: 12, cursor: p.status === 'sold' ? 'default' : 'pointer',
                  opacity: p.status === 'unsold' ? 0.5 : 1,
                  transition: 'all 0.15s', position: 'relative', overflow: 'hidden'
                }}>
                  {p.status === 'sold' && <div style={{ position: 'absolute', top: 0, right: 0, background: '#c2cd9e', color: '#000', fontSize: 12, fontWeight: 600, padding: '2px 6px', borderRadius: '0 0 0 6px' }}>SOLD</div>}
                  {p.status === 'unsold' && <div style={{ position: 'absolute', top: 0, right: 0, background: '#bdb9ae', color: '#000', fontSize: 12, fontWeight: 600, padding: '2px 6px', borderRadius: '0 0 0 6px' }}>UNSOLD</div>}
                  {p.id === state.activePlayerId && <div style={{ position: 'absolute', top: 0, right: 0, background: 'var(--accent)', color: 'var(--bg)', fontSize: 12, fontWeight: 600, padding: '2px 6px', borderRadius: '0 0 0 6px' }}>LIVE</div>}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <PlayerAvatar player={p} size={32} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 13, color: '#e6dfd0', fontWeight: 600, fontFamily: 'var(--body)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.name}</div>
              <PlayerCard state={state} player={p} compact />
                      <div style={{ fontSize: 12, color: 'var(--accent)' }}>{formatCr(p.soldPrice || p.basePrice)}</div>
                    </div>
                  </div>
                  {p.status === 'sold' && (
                    <div style={{ marginTop: 6, fontSize: 12, color: '#c2cd9e' }}>
                      → {soldTeam === 'A' ? (state.teamA.teamName || state.teamA.captain) : (state.teamB.teamName || state.teamB.captain)}
                    </div>
                  )}
                </div>
              )
            })}
            {(!grouped[role] || grouped[role].length === 0) && (
              <div style={{ color: 'var(--muted)', fontSize: 12, padding: '8px 0' }}>No players</div>
            )}
          </div>
        </div>
      ))}
    </div>
  )
}

// ─── TradeView ───────────────────────────────────────────────────────────────

function TradeView({ state, setState, tradeTeamA, setTradeTeamA, tradeTeamB, setTradeTeamB, tradeCash, setTradeCash, tradeCashDir, setTradeCashDir, confirmTrade, tradeTab, setTradeTab, notify }) {
  function toggleTradePlayer(team, pid) {
    if (team === 'A') {
      setTradeTeamA(prev => prev.includes(pid) ? prev.filter(x => x !== pid) : [...prev, pid])
    } else {
      setTradeTeamB(prev => prev.includes(pid) ? prev.filter(x => x !== pid) : [...prev, pid])
    }
  }

  function getPlayerObj(id) {
    return state.playerPool.find(p => p.id === id)
  }

  return (
    <div className="trade" style={{ height: '100%', overflow: 'auto', padding: '20px 24px' }}>
      <div style={{ display: 'flex', gap: 8, marginBottom: 20 }}>
        {['new', 'history'].map(t => (
          <button key={t} aria-pressed={tradeTab===t} onClick={() => setTradeTab(t)} style={{
            background: tradeTab === t ? 'var(--edge)' : 'transparent',
            border: `1px solid ${tradeTab === t ? 'var(--line)' : 'transparent'}`,
            color: tradeTab === t ? '#e6dfd0' : '#bdb9ae',
            borderRadius: 6, padding: '5px 14px', cursor: 'pointer', fontSize: 12,
            fontFamily: 'var(--body)', fontWeight: 600
          }}>{t === 'new' ? 'New Trade' : 'Trade History'}</button>
        ))}
      </div>

      {tradeTab === 'new' && (
        <div>
          <div className="trade-grid" style={{ display: 'grid', gridTemplateColumns: '1fr auto 1fr', gap: 20, marginBottom: 20 }}>
            <GlassCard style={{ padding: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 12 }}>
                <div style={{ width: 8, height: 8, borderRadius: '50%', background: '#d8cfbc' }} />
                <div style={{ fontFamily: 'var(--body)', fontWeight: 600, color: '#d8cfbc', fontSize: 14 }}>{state.teamA.teamName || state.teamA.captain}</div>
                <div style={{ fontSize: 12, color: 'var(--muted)' }}>gives away</div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {state.teamA.players.map(pid => {
                  const p = getPlayerObj(pid)
                  if (!p || p.isCaptain) return null
                  const selected = tradeTeamA.includes(pid)
                  return (
                    <div key={pid} role="button" tabIndex={0} onKeyDown={activate} aria-pressed={tradeTeamA.includes(pid)||tradeTeamB.includes(pid)} onClick={() => toggleTradePlayer('A', pid)} style={{
                      display: 'flex', alignItems: 'center', gap: 8, padding: '6px 10px',
                      background: selected ? 'rgba(216,207,188,0.2)' : 'rgba(255,255,255,0.03)',
                      border: `1px solid ${selected ? 'rgba(216,207,188,0.5)' : 'rgba(255,255,255,0.06)'}`,
                      borderRadius: 6, cursor: 'pointer'
                    }}>
                      <PlayerAvatar player={p} size={28} />
                      <div>
                        <div style={{ fontSize: 12, color: '#e6dfd0', fontWeight: 600, fontFamily: 'var(--body)' }}>{p.name}</div>
              <PlayerCard state={state} player={p} compact />
                        <div style={{ fontSize: 12, color: 'var(--accent)' }}>{formatCr(p.soldPrice || p.basePrice)}</div>
                      </div>
                      {selected && <div style={{ marginLeft: 'auto', color: 'var(--accent)', fontSize: 14 }}>✓</div>}
                    </div>
                  )
                })}
                {state.teamA.players.length === 0 && <div style={{ color: 'var(--muted)', fontSize: 12 }}>No players</div>}
              </div>
            </GlassCard>

            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12 }}>
              <div style={{ fontSize: 24, color: 'var(--accent)' }}>⇄</div>
              <div style={{ textAlign: 'center' }}>
                <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 6 }}>CASH ADJUSTMENT</div>
                <Input type="number" label="Trade cash in crore" value={tradeCash} onChange={e => setTradeCash(e.target.value)} placeholder="0" style={{ width: 80, textAlign: 'center' }} />
                <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 4, marginBottom: 6 }}>Cr transfer direction:</div>
                <div style={{ display: 'flex', gap: 4, justifyContent: 'center' }}>
                  <button onClick={() => setTradeCashDir('AtoB')} style={{ background: tradeCashDir === 'AtoB' ? 'rgba(216,207,188,0.3)' : 'transparent', border: '1px solid rgba(216,207,188,0.3)', borderRadius: 4, color: '#d8cfbc', cursor: 'pointer', padding: '2px 6px', fontSize: 12 }}>A→B</button>
                  <button onClick={() => setTradeCashDir('BtoA')} style={{ background: tradeCashDir === 'BtoA' ? 'rgba(188,187,170,0.3)' : 'transparent', border: '1px solid rgba(188,187,170,0.3)', borderRadius: 4, color: '#deddd3', cursor: 'pointer', padding: '2px 6px', fontSize: 12 }}>B→A</button>
                </div>
              </div>
            </div>

            <GlassCard style={{ padding: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 12 }}>
                <div style={{ width: 8, height: 8, borderRadius: '50%', background: '#bcbbaa' }} />
                <div style={{ fontFamily: 'var(--body)', fontWeight: 600, color: '#deddd3', fontSize: 14 }}>{state.teamB.teamName || state.teamB.captain}</div>
                <div style={{ fontSize: 12, color: 'var(--muted)' }}>gives away</div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {state.teamB.players.map(pid => {
                  const p = getPlayerObj(pid)
                  if (!p || p.isCaptain) return null
                  const selected = tradeTeamB.includes(pid)
                  return (
                    <div key={pid} role="button" tabIndex={0} onKeyDown={activate} aria-pressed={tradeTeamA.includes(pid)||tradeTeamB.includes(pid)} onClick={() => toggleTradePlayer('B', pid)} style={{
                      display: 'flex', alignItems: 'center', gap: 8, padding: '6px 10px',
                      background: selected ? 'rgba(188,187,170,0.2)' : 'rgba(255,255,255,0.03)',
                      border: `1px solid ${selected ? 'rgba(188,187,170,0.5)' : 'rgba(255,255,255,0.06)'}`,
                      borderRadius: 6, cursor: 'pointer'
                    }}>
                      <PlayerAvatar player={p} size={28} />
                      <div>
                        <div style={{ fontSize: 12, color: '#e6dfd0', fontWeight: 600, fontFamily: 'var(--body)' }}>{p.name}</div>
              <PlayerCard state={state} player={p} compact />
                        <div style={{ fontSize: 12, color: 'var(--accent)' }}>{formatCr(p.soldPrice || p.basePrice)}</div>
                      </div>
                      {selected && <div style={{ marginLeft: 'auto', color: '#bcbbaa', fontSize: 14 }}>✓</div>}
                    </div>
                  )
                })}
                {state.teamB.players.length === 0 && <div style={{ color: 'var(--muted)', fontSize: 12 }}>No players</div>}
              </div>
            </GlassCard>
          </div>

          {(tradeTeamA.length > 0 || tradeTeamB.length > 0) && (
            <GlassCard style={{ padding: 16, marginBottom: 16, border: '1px solid var(--line)' }}>
              <SectionTitle>Trade Preview</SectionTitle>
              <div style={{ fontSize: 13, color: '#e6dfd0', lineHeight: 1.7 }}>
                <span style={{ color: '#d8cfbc', fontWeight: 600 }}>{state.teamA.teamName || state.teamA.captain}</span> gives:{' '}
                {tradeTeamA.length ? tradeTeamA.map(id => getPlayerObj(id)?.name).join(', ') : 'nothing'}
                {parseFloat(tradeCash) > 0 && tradeCashDir === 'AtoB' && ` + ${formatCr(tradeCash)}`}
              </div>
              <div style={{ fontSize: 13, color: '#e6dfd0', lineHeight: 1.7 }}>
                <span style={{ color: '#deddd3', fontWeight: 600 }}>{state.teamB.teamName || state.teamB.captain}</span> gives:{' '}
                {tradeTeamB.length ? tradeTeamB.map(id => getPlayerObj(id)?.name).join(', ') : 'nothing'}
                {parseFloat(tradeCash) > 0 && tradeCashDir === 'BtoA' && ` + ${formatCr(tradeCash)}`}
              </div>
              <div style={{ marginTop: 12, display: 'flex', gap: 8 }}>
                <Btn onClick={confirmTrade} variant="success">Confirm Trade ✓</Btn>
                <Btn onClick={() => { setTradeTeamA([]); setTradeTeamB([]); setTradeCash(0) }} variant="ghost">Cancel</Btn>
              </div>
            </GlassCard>
          )}
        </div>
      )}

      {tradeTab === 'history' && (
        <div>
          {state.trades.length === 0 && <div style={{ color: 'var(--muted)', fontSize: 14, textAlign: 'center', padding: 40 }}>No trades yet</div>}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {state.trades.map(t => (
              <GlassCard key={t.id} style={{ padding: 14 }}>
                <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 4 }}>{new Date(t.ts).toLocaleString()}</div>
                    <div style={{ fontSize: 13, color: '#e6dfd0' }}>
                      <span style={{ color: '#d8cfbc', fontWeight: 600 }}>{state.teamA.teamName || state.teamA.captain}</span> gave: {t.teamAPlayers?.join(', ') || 'nothing'}
                      {t.cashAmount > 0 && t.cashDir === 'AtoB' && ` + ${formatCr(t.cashAmount)}`}
                    </div>
                    <div style={{ fontSize: 13, color: '#e6dfd0' }}>
                      <span style={{ color: '#deddd3', fontWeight: 600 }}>{state.teamB.teamName || state.teamB.captain}</span> gave: {t.teamBPlayers?.join(', ') || 'nothing'}
                      {t.cashAmount > 0 && t.cashDir === 'BtoA' && ` + ${formatCr(t.cashAmount)}`}
                    </div>
                  </div>
                </div>
              </GlassCard>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

// ─── AuctionMainView ─────────────────────────────────────────────────────────

function AuctionMainView({ state, setState, activePlayer, bid, undoBid, sellPlayer, markUnsold, undoLastSale, nextPlayer, resetCurrentAuction, selectPlayer, customBid, setCustomBid, customBidFn, bidIncrement, setBidIncrement, editPurse, movePlayer, available, sold, unsold, totalA, totalB }) {
  const [editingPurse, setEditingPurse] = useState(null)
  const [purseVal, setPurseVal] = useState('')
  const [editingTeam, setEditingTeam] = useState(null)
  const [teamNameVal, setTeamNameVal] = useState('')

  const compact = useCompact()
  const [side, setSide] = useState("A")
  function startEditPurse(team) {
    setEditingPurse(team)
    setPurseVal(team === 'A' ? state.teamA.purse : state.teamB.purse)
  }
  async function savePurse() {
    editPurse(editingPurse, purseVal)
    setEditingPurse(null)
  }
  function startEditTeam(team) {
    setEditingTeam(team)
    setTeamNameVal(team === 'A' ? (state.teamA.teamName || state.teamA.captain) : (state.teamB.teamName || state.teamB.captain))
  }
  async function saveTeamName() {
    const key = editingTeam === 'A' ? 'teamA' : 'teamB'
    await setState(s => ({ ...s, [key]: { ...s[key], teamName: teamNameVal || s[key].teamName } }))
    setEditingTeam(null)
  }

  const bidderColor = state.currentBidder === 'A' ? '#d8cfbc' : state.currentBidder === 'B' ? '#bcbbaa' : '#d8cfbc'

  return (
    <div className="auction-grid" data-side={side} style={{ display: 'grid', gridTemplateColumns: '260px 1fr 260px', gridTemplateRows: '1fr auto', height: '100%', gap: 0 }}>
      {compact && <TeamPicker state={state} side={side} onChange={setSide}/>}
      {/* Left Panel - Team A */}
      <div className="auction-team team-A" style={{ background: 'var(--bg)', borderRight: '1px solid var(--edge)', padding: 16, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ background: 'var(--panel)', border: '1px solid rgba(216,207,188,0.3)', borderRadius: 10, padding: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
            <div style={{ width: 8, height: 8, borderRadius: '50%', background: '#d8cfbc' }} />
            {editingTeam === 'A' ? (
              <div style={{ display: 'flex', gap: 4, flex: 1 }}>
                <input aria-label="Team name" value={teamNameVal} onChange={e => setTeamNameVal(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') saveTeamName(); if (e.key === 'Escape') setEditingTeam(null) }} autoFocus style={{ flex: 1, background: 'transparent', border: '1px solid #d8cfbc', borderRadius: 4, color: 'var(--ink)', padding: '2px 6px', fontSize: 14, fontFamily: 'var(--body)', fontWeight: 600 }} />
                <button aria-label="Save team name" onClick={saveTeamName} style={{ background: '#d8cfbc', border: 'none', borderRadius: 4, color: 'var(--ink)', cursor: 'pointer', padding: '2px 8px', fontSize: 12 }}>✓</button>
              </div>
            ) : (
              <div role="button" tabIndex={0} onKeyDown={activate} onClick={() => startEditTeam('A')} title="Click to rename" style={{ flex: 1, cursor: 'pointer' }}>
                <div style={{ fontFamily: 'var(--body)', fontWeight: 600, fontSize: 15, color: '#d8cfbc', lineHeight: 1 }}>{state.teamA.teamName || state.teamA.captain} ✎</div>
                <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 1 }}>Capt: {state.teamA.captain}</div>
              </div>
            )}
            <div style={{ fontSize: 12, color: 'var(--muted)', marginLeft: 2 }}>TEAM A</div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 10 }}>
            <div style={{ background: 'rgba(0,0,0,0.3)', borderRadius: 6, padding: '8px 10px' }}>
              <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 2 }}>PURSE</div>
              {editingPurse === 'A' ? (
                <div style={{ display: 'flex', gap: 4 }}>
                  <input inputMode="decimal" aria-label="Purse in crore" value={purseVal} onChange={e => setPurseVal(e.target.value)} style={{ width: 60, background: 'transparent', border: '1px solid #d8cfbc', borderRadius: 4, color: 'var(--ink)', padding: '2px 4px', fontSize: 13 }} autoFocus />
                  <button aria-label="Save purse" onClick={savePurse} style={{ background: '#d8cfbc', border: 'none', borderRadius: 4, color: 'var(--ink)', cursor: 'pointer', padding: '2px 6px', fontSize: 12 }}>✓</button>
                </div>
              ) : (
                <div style={{ fontSize: 16, fontWeight: 600, color: 'var(--ink)', cursor: 'pointer', fontFamily: 'var(--body)' }} role={state.market?undefined:'button'} tabIndex={state.market?undefined:0} onKeyDown={activate} onClick={() => !state.market && startEditPurse('A')}>{formatCr(state.teamA.purse)}</div>
              )}
            </div>
            <div style={{ background: 'rgba(0,0,0,0.3)', borderRadius: 6, padding: '8px 10px' }}>
              <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 2 }}>SPENT</div>
              <div style={{ fontSize: 16, fontWeight: 600, color: '#d8cfbc', fontFamily: 'var(--body)' }}>{formatCr(totalA)}</div>
            </div>
          </div>
          <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 6 }}>{state.teamA.players.length} PLAYERS ACQUIRED</div>
        </div>
        <div style={{ flex: 1 }}>
          {compact && <Slots state={state} side="A"/>}<SectionTitle>Squad</SectionTitle>
          <Strength state={state} side="A"/>
          <SquadList state={state} players={state.teamA.players} playerPool={state.playerPool} />
        </div>
      </div>

      {/* Center Panel */}
      <div className="auction-center" style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <div style={{ flex: 1, overflow: 'auto', padding: '16px 20px' }}>
          {compact ? <LiveLot state={state} player={activePlayer}>
            <Btn onClick={nextPlayer}>Quick Pick Next Player [N]</Btn>
          </LiveLot> :
          <GlassCard style={{ padding: 0, marginBottom: 16, position: 'relative', overflow: 'hidden' }}>
            {activePlayer ? (
              <div className="admin-lot">
                <div className="admin-person">
                {activePlayer.image ? (
                  <div style={{ width: 76, height: 76, borderRadius: 12, overflow: 'hidden', border: '1px solid var(--line)', background: 'var(--panel)', flexShrink: 0 }}>
                    <img src={activePlayer.image} alt={activePlayer.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  </div>
                ) : (
                  <PlayerAvatar player={activePlayer} size={76} />
                )}
                  <div>
                    <small>Now auctioning</small>
                    <h2>{activePlayer.name}</h2>
                  </div>
                  <RoleBadge role={activePlayer.role} />
                </div>
                <PlayerCard state={state} player={activePlayer}/>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8, width: '100%' }}>
                  <div style={{ background: 'rgba(0,0,0,0.35)', borderRadius: 8, padding: '10px 0', textAlign: 'center' }}>
                    <div style={{ fontSize: 12, color: 'var(--muted)', letterSpacing: '0.02em', marginBottom: 4 }}>BASE PRICE</div>
                    <div style={{ fontSize: 17, fontWeight: 600, color: '#e6dfd0', fontFamily: 'var(--body)' }}>{formatCr(activePlayer.basePrice)}</div>
                  </div>
                  <div style={{ background: 'rgba(0,0,0,0.35)', borderRadius: 8, padding: '10px 0', textAlign: 'center', border: `1px solid ${bidderColor}44` }}>
                    <div style={{ fontSize: 12, color: 'var(--muted)', letterSpacing: '0.02em', marginBottom: 4 }}>CURRENT BID</div>
                    <div style={{ fontSize: 22, fontWeight: 600, fontFamily: 'var(--body)', color: bidderColor }}>{formatCr(state.currentBid)}</div>
                  </div>
                  <div style={{ background: 'rgba(0,0,0,0.35)', borderRadius: 8, padding: '10px 0', textAlign: 'center' }}>
                    <div style={{ fontSize: 12, color: 'var(--muted)', letterSpacing: '0.02em', marginBottom: 4 }}>HIGHEST BIDDER</div>
                    <div style={{ fontSize: 14, fontWeight: 600, color: bidderColor, fontFamily: 'var(--body)', padding: '0 4px' }}>
                      {state.currentBidder ? (state.currentBidder === 'A' ? (state.teamA.teamName || state.teamA.captain) : (state.teamB.teamName || state.teamB.captain)) : '—'}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div style={{ textAlign: 'center', padding: '20px 0', color: 'var(--muted)' }}>
                <img src="/nexus.svg" width="40" height="36" alt=""/>
                <div style={{ fontSize: 15, fontFamily: 'var(--body)' }}>Select a player to begin auction</div>
                <div style={{ fontSize: 12, marginTop: 4 }}>Click a player from the draft board or use quick pick below</div>
                <div style={{ marginTop: 12 }}><Btn onClick={nextPlayer} variant="primary" small>Quick Pick Next Player [N]</Btn></div>
              </div>
            )}
          </GlassCard>}

          {/* Bid Controls */}
          <GlassCard className="auction-actions" style={{ padding: 18, marginBottom: 12 }}>
            <SectionTitle>Auction Controls</SectionTitle>
            <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
              {['A', 'B'].map((side) => {
                const nextBidLakh = state.market
                  ? (state.currentBidLakh ?? 0) + Math.round(bidIncrement * 100)
                  : Math.round(((state.currentBid || 0) + bidIncrement) * 100)
                const nextBidCr = nextBidLakh / 100
                const remLakh = state.market
                  ? balance(state.market, side)
                  : Math.round((side === 'A' ? state.teamA.purse : state.teamB.purse) * 100)
                const short = Boolean(activePlayer) && nextBidLakh > remLakh
                const t = side === 'A' ? state.teamA : state.teamB
                return (
                  <Btn
                    key={side}
                    onClick={() => bid(side)}
                    variant={side === 'A' ? 'teamA' : 'teamB'}
                    disabled={!activePlayer || short}
                    title={short ? 'Not enough purse' : undefined}
                    style={{ flex: 1, minWidth: 100 }}
                  >
                    {t.teamName || t.captain} [{side}]
                    <br />
                    <span style={{ fontSize: 12, opacity: 0.85 }}>
                      {short ? 'Not enough purse' : formatCr(nextBidCr)}
                    </span>
                  </Btn>
                )
              })}
            </div>
            <div style={{ marginBottom: 10 }}>
              <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 6 }}>BID INCREMENT</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {(state.market ? [1,2,4,10,20].map(n=>n * state.market.publication.settings.step_lakh / 100) : BID_INCREMENTS).map(inc => (
                  <button aria-pressed={inc===bidIncrement} key={inc} onClick={() => setBidIncrement(inc)} style={{
                    background: bidIncrement === inc ? 'var(--line)' : 'rgba(255,255,255,0.04)',
                    border: `1px solid ${bidIncrement === inc ? 'var(--line)' : 'var(--edge)'}`,
                    color: bidIncrement === inc ? '#e6dfd0' : '#bdb9ae',
                    borderRadius: 6, padding: '4px 10px', cursor: 'pointer', fontSize: 12,
                    fontFamily: 'var(--body)', fontWeight: 600
                  }}>+{inc}Cr</button>
                ))}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 6, marginBottom: 12 }}>
              {compact && <span>Custom bid (Cr)</span>}
              <Input value={customBid} onChange={e => setCustomBid(e.target.value)} placeholder="Custom bid (Cr)" type="number" style={{ flex: 1 }} />
              <Btn title="Custom bid for team A" onClick={() => customBidFn('A')} variant="accent" small>A</Btn>
              <Btn title="Custom bid for team B" onClick={() => customBidFn('B')} variant="accent" small>B</Btn>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <Btn onClick={sellPlayer} variant="success" disabled={!activePlayer || !state.currentBidder}>Sell [S]</Btn>
              <Btn onClick={markUnsold} variant="ghost" disabled={!activePlayer}>Unsold</Btn>
              <Btn onClick={undoBid} variant="secondary" disabled={!state.bidLog.length}>Undo Bid [U]</Btn>
              <Btn onClick={undoLastSale} variant="danger" disabled={!state.lastSale}>Undo Sale</Btn>
              <Btn onClick={nextPlayer} variant="accent">Next [N]</Btn>
              <Btn onClick={resetCurrentAuction} variant="ghost">Reset</Btn>
            </div>
          </GlassCard>

          {/* Bid Log */}
          {state.bidLog.length > 0 && (
            <GlassCard style={{ padding: 14, marginBottom: 12 }}>
              <SectionTitle>Bid Log</SectionTitle>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 120, overflow: 'auto' }}>
                {[...state.bidLog].reverse().map((b, i) => (
                  <div key={i} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, padding: '3px 0', borderBottom: '1px solid rgba(255,255,255,0.04)' }}>
                    <span style={{ color: b.team === 'A' ? '#d8cfbc' : '#deddd3', fontFamily: 'var(--body)', fontWeight: 600 }}>
                      {b.team === 'A' ? (state.teamA.teamName || state.teamA.captain) : (state.teamB.teamName || state.teamB.captain)}
                    </span>
                    <span style={{ color: 'var(--accent)', fontWeight: 600, fontFamily: 'var(--body)' }}>{formatCr(b.amount)}</span>
                  </div>
                ))}
              </div>
            </GlassCard>
          )}

          {/* Quick Stats */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 8 }}>
            {[
              { label: 'Available', val: available.length, color: 'var(--accent)' },
              { label: 'Sold', val: sold.length, color: '#c2cd9e' },
              { label: 'Unsold', val: unsold.length, color: 'var(--muted)' },
            ].map(s => (
              <GlassCard key={s.label} style={{ padding: '10px 14px', textAlign: 'center' }}>
                <div style={{ fontSize: 22, fontWeight: 600, color: s.color, fontFamily: 'var(--body)' }}>{s.val}</div>
                <div style={{ fontSize: 12, color: 'var(--muted)', letterSpacing: '0.02em' }}>{s.label.toUpperCase()}</div>
              </GlassCard>
            ))}
          </div>
        </div>

        {/* Bottom History Bar */}
        <div style={{ background: 'var(--bg)', borderTop: '1px solid var(--edge)', padding: '10px 20px', maxHeight: 160, overflow: 'auto' }}>
          <SectionTitle>Auction History</SectionTitle>
          {state.auctionHistory.length === 0 && <div style={{ color: 'var(--muted)', fontSize: 12 }}>No transactions yet</div>}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {state.auctionHistory.slice(0, 20).map(h => (
              <div key={h.id} style={{ display: 'flex', gap: 10, fontSize: 12, alignItems: 'center' }}>
                <span style={{ color: 'var(--muted)', fontSize: 12, minWidth: 50 }}>{new Date(h.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                <span style={{ color: '#e6dfd0', fontFamily: 'var(--body)', fontWeight: 600 }}>{h.playerName}</span>
                {h.unsold ? (
                  <span style={{ color: 'var(--muted)', fontSize: 12 }}>UNSOLD</span>
                ) : (
                  <>
                    <span style={{ color: 'var(--muted)' }}>→</span>
                    <span style={{ color: h.team === 'A' ? '#d8cfbc' : '#deddd3', fontWeight: 600 }}>{h.team === 'A' ? (state.teamA.teamName || state.teamA.captain) : (state.teamB.teamName || state.teamB.captain)}</span>
                    <span style={{ color: 'var(--accent)', fontFamily: 'var(--body)', fontWeight: 600 }}>{formatCr(h.amount)}</span>
                  </>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Right Panel - Team B */}
      <div className="auction-team team-B" style={{ background: 'var(--bg)', borderLeft: '1px solid var(--edge)', padding: 16, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ background: 'var(--panel)', border: '1px solid rgba(188,187,170,0.3)', borderRadius: 10, padding: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
            <div style={{ width: 8, height: 8, borderRadius: '50%', background: '#bcbbaa' }} />
            {editingTeam === 'B' ? (
              <div style={{ display: 'flex', gap: 4, flex: 1 }}>
                <input aria-label="Team name" value={teamNameVal} onChange={e => setTeamNameVal(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') saveTeamName(); if (e.key === 'Escape') setEditingTeam(null) }} autoFocus style={{ flex: 1, background: 'transparent', border: '1px solid #bcbbaa', borderRadius: 4, color: 'var(--ink)', padding: '2px 6px', fontSize: 14, fontFamily: 'var(--body)', fontWeight: 600 }} />
                <button aria-label="Save team name" onClick={saveTeamName} style={{ background: '#bcbbaa', border: 'none', borderRadius: 4, color: 'var(--ink)', cursor: 'pointer', padding: '2px 8px', fontSize: 12 }}>✓</button>
              </div>
            ) : (
              <div role="button" tabIndex={0} onKeyDown={activate} onClick={() => startEditTeam('B')} title="Click to rename" style={{ flex: 1, cursor: 'pointer' }}>
                <div style={{ fontFamily: 'var(--body)', fontWeight: 600, fontSize: 15, color: '#deddd3', lineHeight: 1 }}>{state.teamB.teamName || state.teamB.captain} ✎</div>
                <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 1 }}>Capt: {state.teamB.captain}</div>
              </div>
            )}
            <div style={{ fontSize: 12, color: 'var(--muted)', marginLeft: 2 }}>TEAM B</div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 10 }}>
            <div style={{ background: 'rgba(0,0,0,0.3)', borderRadius: 6, padding: '8px 10px' }}>
              <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 2 }}>PURSE</div>
              {editingPurse === 'B' ? (
                <div style={{ display: 'flex', gap: 4 }}>
                  <input inputMode="decimal" aria-label="Purse in crore" value={purseVal} onChange={e => setPurseVal(e.target.value)} style={{ width: 60, background: 'transparent', border: '1px solid #bcbbaa', borderRadius: 4, color: 'var(--ink)', padding: '2px 4px', fontSize: 13 }} autoFocus />
                  <button aria-label="Save purse" onClick={savePurse} style={{ background: '#bcbbaa', border: 'none', borderRadius: 4, color: 'var(--ink)', cursor: 'pointer', padding: '2px 6px', fontSize: 12 }}>✓</button>
                </div>
              ) : (
                <div style={{ fontSize: 16, fontWeight: 600, color: 'var(--ink)', cursor: 'pointer', fontFamily: 'var(--body)' }} role={state.market?undefined:'button'} tabIndex={state.market?undefined:0} onKeyDown={activate} onClick={() => !state.market && startEditPurse('B')}>{formatCr(state.teamB.purse)}</div>
              )}
            </div>
            <div style={{ background: 'rgba(0,0,0,0.3)', borderRadius: 6, padding: '8px 10px' }}>
              <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 2 }}>SPENT</div>
              <div style={{ fontSize: 16, fontWeight: 600, color: '#deddd3', fontFamily: 'var(--body)' }}>{formatCr(totalB)}</div>
            </div>
          </div>
          <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 6 }}>{state.teamB.players.length} PLAYERS ACQUIRED</div>
        </div>
        <div style={{ flex: 1 }}>
          {compact && <Slots state={state} side="B"/>}<SectionTitle>Squad</SectionTitle>
          <Strength state={state} side="B"/>
          <SquadList state={state} players={state.teamB.players} playerPool={state.playerPool} />
        </div>
      </div>
    </div>
  )
}

// ─── Main AuctionView (admin) ─────────────────────────────────────────────────

function AuctionView({ state, setState }) {
  const [confirmation, setConfirmation] = useState(null)
  const [bidIncrement, setBidIncrement] = useState(state.market ? state.market.publication.settings.step_lakh / 100 : 1)
  const [customBid, setCustomBid] = useState('')
  const [activeTab, setActiveTab] = useState('auction')
  const [notification, setNotification] = useState(null)
  const [tradeTab, setTradeTab] = useState('new')
  const [tradeTeamA, setTradeTeamA] = useState([])
  const [tradeTeamB, setTradeTeamB] = useState([])
  const [tradeCash, setTradeCash] = useState(0)
  const [tradeCashDir, setTradeCashDir] = useState('AtoB')
  const notifTimeout = useRef(null)

  const activePlayer = state.playerPool.find(p => p.id === state.activePlayerId)

  function notify(msg, type = 'info') {
    if (notifTimeout.current) clearTimeout(notifTimeout.current)
    setNotification({ msg, type })
    notifTimeout.current = setTimeout(() => setNotification(null), 2800)
  }

  async function selectPlayer(id) {
    const p = state.playerPool.find(x => x.id === id)
    if (!p || p.isCaptain || p.status === 'sold') return
    await setState(s => ({ ...s, activePlayerId: id, currentBid: p.basePrice, currentBidder: null, bidLog: [] }))
  }

  async function bid(team) {
    if (!activePlayer) return notify('No player selected', 'error')
    if (activePlayer.status === 'sold') return notify('Player already sold', 'error')
    const bidAmt = state.market ? (state.currentBidLakh + Math.round(bidIncrement*100))/100 : state.currentBid + bidIncrement
    const purse = team === 'A' ? state.teamA.purse : state.teamB.purse
    if (bidAmt > purse) return notify(`${team === 'A' ? state.teamA.captain : state.teamB.captain} cannot afford this bid!`, 'error')
    if (!await setState(s => ({
      ...s,
      currentBid: bidAmt,
      currentBidder: team,
      bidLog: [...s.bidLog, { team, amount: bidAmt, ts: Date.now() }]
    }))) return
    notify(`Team ${team} bids ${formatCr(bidAmt)}`, team === 'A' ? 'teamA' : 'teamB')
  }

  async function customBidFn(team) {
    const amt = parseFloat(customBid)
    if (isNaN(amt) || amt <= 0) return notify('Invalid bid amount', 'error')
    if (!activePlayer) return notify('No player selected', 'error')
    const purse = team === 'A' ? state.teamA.purse : state.teamB.purse
    if (amt > purse) return notify(`Cannot afford ${formatCr(amt)}!`, 'error')
    if (amt < state.currentBid) return notify('Bid must be higher than current bid', 'error')
    if (!await setState(s => ({
      ...s,
      currentBid: amt,
      currentBidder: team,
      bidLog: [...s.bidLog, { team, amount: amt, ts: Date.now() }]
    }))) return
    setCustomBid('')
    notify(`Team ${team} custom bids ${formatCr(amt)}`, team === 'A' ? 'teamA' : 'teamB')
  }

  async function undoBid() {
    if (!state.bidLog.length) return notify('Nothing to undo', 'error')
    const newLog = [...state.bidLog]
    newLog.pop()
    const prev = newLog[newLog.length - 1]
    if (!await setState(s => ({
      ...s,
      bidLog: newLog,
      currentBid: prev ? prev.amount : activePlayer.basePrice,
      currentBidder: prev ? prev.team : null,
    }))) return
    notify('Last bid undone', 'info')
  }

  async function sellPlayer() {
    if (!activePlayer) return notify('No player selected', 'error')
    if (!state.currentBidder) return notify('No bidder set', 'error')
    const team = state.currentBidder
    const purseKey = team === 'A' ? 'teamA' : 'teamB'
    const teamObj = state[purseKey]
    if (state.currentBid > teamObj.purse) return notify('Insufficient purse!', 'error')

    const saleRecord = {
      id: genId(),
      playerId: activePlayer.id,
      playerName: activePlayer.name,
      team,
      amount: state.currentBid,
      ts: Date.now(),
    }

    if (!await setState(s => ({
      ...s,
      playerPool: s.playerPool.map(p => p.id === activePlayer.id ? { ...p, status: 'sold', soldTo: team, soldPrice: s.currentBid } : p),
      [purseKey]: { ...teamObj, purse: teamObj.purse - s.currentBid, players: [...teamObj.players, activePlayer.id] },
      auctionHistory: [saleRecord, ...s.auctionHistory],
      lastSale: saleRecord,
      activePlayerId: null,
      currentBid: 0,
      currentBidder: null,
      bidLog: [],
    }))) return
    notify(`${activePlayer.name} SOLD to Team ${team} for ${formatCr(state.currentBid)}! 🔨`, 'success')
  }

  async function markUnsold() {
    if (!activePlayer) return notify('No player selected', 'error')
    if (!await setState(s => ({
      ...s,
      playerPool: s.playerPool.map(p => p.id === activePlayer.id ? { ...p, status: 'unsold' } : p),
      auctionHistory: [{ id: genId(), playerId: activePlayer.id, playerName: activePlayer.name, team: null, amount: 0, ts: Date.now(), unsold: true }, ...s.auctionHistory],
      activePlayerId: null, currentBid: 0, currentBidder: null, bidLog: [],
    }))) return
    notify(`${activePlayer.name} marked unsold`, 'info')
  }

  async function undoLastSale() {
    if (!state.lastSale) return notify('No sale to undo', 'error')
    const { playerId, team, amount } = state.lastSale
    const purseKey = team === 'A' ? 'teamA' : 'teamB'
    if (!await setState(s => ({
      ...s,
      playerPool: s.playerPool.map(p => p.id === playerId ? { ...p, status: 'available', soldTo: null, soldPrice: null } : p),
      [purseKey]: {
        ...s[purseKey],
        purse: s[purseKey].purse + amount,
        players: s[purseKey].players.filter(id => id !== playerId),
      },
      auctionHistory: s.auctionHistory.filter(x => x.id !== s.lastSale?.id),
      lastSale: null,
    }))) return
    notify('Last sale undone', 'info')
  }

  async function nextPlayer() {
    const available = state.playerPool.filter(p => p.status === 'available')
    if (!available.length) return notify('No more available players', 'info')
    const idx = Math.floor(Math.random() * available.length)
    await selectPlayer(available[idx].id)
  }

  async function resetCurrentAuction() {
    await setState(s => ({ ...s, activePlayerId: null, currentBid: 0, currentBidder: null, bidLog: [] }))
  }

  function editPurse(team, val) {
    const key = team === 'A' ? 'teamA' : 'teamB'
    setState(s => ({ ...s, [key]: { ...s[key], purse: parseFloat(val) || 0 } }))
  }

  function movePlayer(playerId, fromTeam, toTeam) {
    const fromKey = fromTeam === 'A' ? 'teamA' : 'teamB'
    const toKey = toTeam === 'A' ? 'teamA' : 'teamB'
    setState(s => ({
      ...s,
      [fromKey]: { ...s[fromKey], players: s[fromKey].players.filter(id => id !== playerId) },
      [toKey]: { ...s[toKey], players: [...s[toKey].players, playerId] },
    }))
  }

  async function confirmTrade() {
    if (state.playerPool.some(p=>p.isCaptain && [...tradeTeamA,...tradeTeamB].includes(p.id))) return notify('Captains cannot be traded','error')
    if (!tradeTeamA.length && !tradeTeamB.length) return notify('Select players to trade', 'error')
    const cashAmt = parseFloat(tradeCash) || 0

    let newTeamA = { ...state.teamA, players: [...state.teamA.players] }
    let newTeamB = { ...state.teamB, players: [...state.teamB.players] }

    tradeTeamA.forEach(pid => {
      newTeamA.players = newTeamA.players.filter(id => id !== pid)
      newTeamB.players = [...newTeamB.players, pid]
    })
    tradeTeamB.forEach(pid => {
      newTeamB.players = newTeamB.players.filter(id => id !== pid)
      newTeamA.players = [...newTeamA.players, pid]
    })

    if (cashAmt > 0) {
      if (tradeCashDir === 'AtoB') { newTeamA.purse -= cashAmt; newTeamB.purse += cashAmt }
      else { newTeamB.purse -= cashAmt; newTeamA.purse += cashAmt }
    }

    const tradeRecord = {
      id: genId(), ts: Date.now(),
      teamAPlayers: tradeTeamA.map(id => state.playerPool.find(p => p.id === id)?.name),
      teamBPlayers: tradeTeamB.map(id => state.playerPool.find(p => p.id === id)?.name),
      cashAmount: cashAmt, cashDir: tradeCashDir,
    }

    if (!await setState(s => ({
      ...s,
      teamA: newTeamA, teamB: newTeamB,
      ...(s.market && [...tradeTeamA,...tradeTeamB].includes(s.lastSale?.playerId) ? {lastSale:null} : {}),
      trades: [tradeRecord, ...s.trades],
    }))) return

    setTradeTeamA([]); setTradeTeamB([]); setTradeCash(0)
    notify('Trade completed! ✅', 'success')
  }

  async function exportData() {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url; a.download = 'auction-nexus-backup.json'
    a.click(); URL.revokeObjectURL(url)
  }

  async function importData() {
    const input = document.createElement('input')
    input.type = 'file'; input.accept = '.json'
    input.onchange = e => {
      const file = e.target.files[0]; if (!file) return
      const reader = new FileReader()
      reader.onload = async ev => {
        try {
          const data = JSON.parse(ev.target.result)
          if (state.market || data.market) return notify('Cannot replace a pinned auction from a backup.', 'error')
          await setState(s => ({ ...s, ...data }))
          notify('Data imported!', 'success')
        } catch { notify('Invalid file', 'error') }
      }
      reader.readAsText(file)
    }
    input.click()
  }

  async function newMatch() {
    if (!window.confirm('Start a new match? This will reset squads and purses but keep the player pool.')) return
    if (!await setState(s => ({
      ...s,
      teamA: { ...s.teamA, purse: 100, players: [] },
      teamB: { ...s.teamB, purse: 100, players: [] },
      playerPool: s.playerPool.map(p => ({ ...p, status: 'available', soldTo: null, soldPrice: null })),
      activePlayerId: null, currentBid: 0, currentBidder: null,
      auctionHistory: [], bidLog: [], trades: [], lastSale: null,
    }), {type:'new'})) return
    notify('New match started! 🏏', 'success')
  }

  useEffect(() => {
    function onKey(e) {
      if (confirmation) return
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') return
      if (e.key === 'a' || e.key === 'A') bid('A')
      if (e.key === 'b' || e.key === 'B') bid('B')
      if (e.key === 's' || e.key === 'S') requestSell()
      if (e.key === 'u' || e.key === 'U') requestUndo()
      if (e.key === 'n' || e.key === 'N') nextPlayer()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  function ask(title, detail, action) {
    if (!matchMedia('(max-width: 599px)').matches) return action()
    setConfirmation({ title, detail, action, original: state })
  }
  const requestSell = () => ask('Sell player', activePlayer?.name+' to Team '+state.currentBidder+' for '+formatCr(state.currentBid), sellPlayer)
  const requestUndo = () => ask('Undo bid', activePlayer?.name+' · '+formatCr(state.currentBid), undoBid)
  function tradeSummary() {
    const names = ids => ids.map(id=>state.playerPool.find(p=>p.id===id)?.name).join(', ') || 'None'
    return 'A gives '+names(tradeTeamA)+' · B gives '+names(tradeTeamB)+(Number(tradeCash)>0?' · '+formatCr(tradeCash)+' '+(tradeCashDir==='AtoB'?'A to B':'B to A'):'')
  }
  const available = state.playerPool.filter(p => p.status === 'available')
  const sold = state.playerPool.filter(p => p.status === 'sold')
  const unsold = state.playerPool.filter(p => p.status === 'unsold')
  const totalA = state.teamA.players.reduce((acc, id) => { const p = state.playerPool.find(x => x.id === id); return acc + (p?.soldPrice || 0) }, 0)
  const totalB = state.teamB.players.reduce((acc, id) => { const p = state.playerPool.find(x => x.id === id); return acc + (p?.soldPrice || 0) }, 0)

  return (
    <div className="auction-workspace" style={{ height: 'calc(100dvh - 112px)', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      {notification && (
        <div style={{
          position: 'fixed', top: 56, left: '50%', transform: 'translateX(-50%)',
          zIndex: 9999, padding: '10px 24px', borderRadius: 8, fontFamily: 'var(--body)',
          fontWeight: 600, fontSize: 14, letterSpacing: '0.02em',
          background: 'var(--raised)', border: '1px solid var(--line)',
          color: notification.type === 'error' ? 'var(--negative)' : 'var(--ink)',
          boxShadow: '0 4px 20px rgba(0,0,0,0.5)',
          animation: 'fadeIn 0.2s ease', pointerEvents: 'none'
        }}>
          {notification.msg}
        </div>
      )}

      {confirmation && <ConfirmSheet {...confirmation} close={()=>setConfirmation(null)} current={state}/>}
      {/* Top Bar */}
      <div className="auction-nav" style={{ background: 'var(--bg)', borderBottom: '1px solid var(--edge)', padding: '8px 20px', display: 'flex', alignItems: 'center', gap: 16, flexShrink: 0 }}>
        <div style={{ fontFamily: 'var(--body)', fontWeight: 600, fontSize: 20, color: 'var(--ink)', letterSpacing: '0.02em' }}>
          AUCTION <span style={{ color: 'var(--accent)' }}>NEXUS</span>
        </div>
        <div style={{ display: 'flex', gap: 4, marginLeft: 16 }}>
          {[
            { key: 'auction', label: 'Auction' },
            { key: 'board', label: 'Draft Board' },
            { key: 'trade', label: 'Trade Center' },
            { key: 'report', label: 'Report' },
            { key: 'library', label: 'Master Library' }
          ].map(t => (
            <button aria-pressed={activeTab===t.key} key={t.key} onClick={() => setActiveTab(t.key)} style={{
              background: activeTab === t.key ? 'var(--edge)' : 'transparent',
              border: `1px solid ${activeTab === t.key ? 'var(--line)' : 'transparent'}`,
              color: activeTab === t.key ? '#e6dfd0' : '#bdb9ae',
              borderRadius: 6, padding: '4px 12px', cursor: 'pointer', fontSize: 12,
              fontFamily: 'var(--body)', fontWeight: 600
            }}>{t.label}</button>
          ))}
        </div>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
          <Btn onClick={() => setState(s => ({ ...s, view: 'pool' }))} variant="ghost" small>Edit Pool</Btn>
          <Btn onClick={exportData} variant="ghost" small>Export</Btn>
          <Btn onClick={importData} variant="ghost" small>Import</Btn>
          <Btn onClick={newMatch} variant="danger" small>New Match</Btn>
        </div>
      </div>

      <div style={{ flex: 1, overflow: 'hidden' }}>
        {activeTab === 'auction' && (
          <AuctionMainView
            state={state} setState={setState}
            activePlayer={activePlayer}
            bid={bid} undoBid={requestUndo} sellPlayer={requestSell} markUnsold={()=>ask("Mark unsold", activePlayer?.name, markUnsold)}
            undoLastSale={()=>ask("Undo sale", state.lastSale?.playerName, undoLastSale)} nextPlayer={nextPlayer} resetCurrentAuction={()=>ask("Reset current bid", activePlayer?.name, resetCurrentAuction)}
            selectPlayer={selectPlayer} customBid={customBid} setCustomBid={setCustomBid}
            customBidFn={customBidFn} bidIncrement={bidIncrement} setBidIncrement={setBidIncrement}
            editPurse={editPurse} movePlayer={movePlayer}
            available={available} sold={sold} unsold={unsold}
            totalA={totalA} totalB={totalB}
          />
        )}
        {activeTab === 'board' && (
          <DraftBoardView state={state} selectPlayer={selectPlayer} setActiveTab={setActiveTab} />
        )}
        {activeTab === 'trade' && (
          <TradeView
            state={state} setState={setState}
            tradeTeamA={tradeTeamA} setTradeTeamA={setTradeTeamA}
            tradeTeamB={tradeTeamB} setTradeTeamB={setTradeTeamB}
            tradeCash={tradeCash} setTradeCash={setTradeCash}
            tradeCashDir={tradeCashDir} setTradeCashDir={setTradeCashDir}
            confirmTrade={()=>ask("Confirm trade", tradeSummary(), confirmTrade)} tradeTab={tradeTab} setTradeTab={setTradeTab}
            notify={notify}
          />
        )}
        {activeTab === 'report' && (
          <div style={{ height: '100%', overflow: 'auto', padding: '0 16px' }}>
            <AuctionReport state={state} />
          </div>
        )}
        {activeTab === 'library' && (
          <PlayerMasterLibrary
            state={state} setState={setState}
            notify={notify}
          />
        )}
      </div>
    </div>
  )
}

// ─── Main Export ─────────────────────────────────────────────────────────────

export default function AdminAuctionNexus({ state, setState }) {
  const [notification, setNotification] = useState(null)
  const notifTimeout = useRef(null)

  function notify(msg, type = 'info') {
    if (notifTimeout.current) clearTimeout(notifTimeout.current)
    setNotification({ msg, type })
    notifTimeout.current = setTimeout(() => setNotification(null), 2800)
  }

  return (
    <div className="admin-app" style={{
      minHeight: 'calc(100dvh - 56px)', background: 'var(--bg)',
      color: '#e6dfd0', fontFamily: 'var(--body)',
    }}>
      <style>{`

        * { box-sizing: border-box; }
        ::-webkit-scrollbar { width: 4px; height: 4px; }
        ::-webkit-scrollbar-track { background: rgba(255,255,255,0.02); }
        ::-webkit-scrollbar-thumb { background: var(--edge); border-radius: 2px; }
        input::placeholder { color: #bdb9ae !important; }
        select option { background: var(--panel); color: #e6dfd0; }
        @keyframes fadeIn { from { opacity: 0; transform: translateX(-50%) translateY(-8px); } to { opacity: 1; transform: translateX(-50%) translateY(0); } }
        button:hover:not(:disabled) { filter: brightness(1.15); }
        button:active:not(:disabled) { transform: scale(0.97); }
      `}</style>

      <AuctionStatusBar state={state} setState={setState} notify={notify} />

      {state.view === 'setup' && <SetupView state={state} setState={setState} />}
      {state.view === 'pool' && (
        <div>
          <div style={{ background: 'var(--bg)', borderBottom: '1px solid var(--edge)', padding: '8px 20px', display: 'flex', alignItems: 'center', gap: 16 }}>
            <div style={{ fontFamily: 'var(--body)', fontWeight: 600, fontSize: 20, color: 'var(--ink)' }}>
              AUCTION <span style={{ color: 'var(--accent)' }}>NEXUS</span>
            </div>
            <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
              <Btn onClick={() => setState(s => ({ ...s, view: 'setup' }))} variant="ghost" small>← Setup</Btn>
              {state.setupDone && <Btn onClick={() => setState(s => ({ ...s, view: 'auction' }))} variant="success" small>Go to Auction →</Btn>}
            </div>
          </div>
          <PlayerPoolView state={state} setState={setState} />
        </div>
      )}
      {state.view === 'auction' && <AuctionView state={state} setState={setState} />}
    </div>
  )
}

