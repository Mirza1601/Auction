import { CaptainSetup } from '../../ratings/Published.jsx'
import { useState, useEffect, lazy, Suspense } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase, isSupabaseConfigured } from '../../lib/supabase'
import { useAuctionState } from '../../hooks/useAuctionState'
import AdminAuctionNexus from '../../components/AdminAuctionNexus'

const UploadReview = lazy(() => import('../../ratings/UploadReview'))

export default function AdminDashboardPage() {
  const navigate = useNavigate()
  const [user, setUser] = useState(null)

  useEffect(() => {
    // Mock builds run the local browser test without connecting to Supabase.
    if (!isSupabaseConfigured && import.meta.env.MODE === 'mock') {
      setUser({ email: 'Local test' })
      return
    }
    let active = true
    let version = 0
    const deny = () => {
      if (!active) return
      setUser(null)
      navigate('/admin/login', { replace: true })
    }
    if (!isSupabaseConfigured) return deny()
    const verify = async () => {
      const request = ++version
      try {
        const { data, error } = await supabase.auth.getUser()
        if (!active || request !== version) return
        if (error || data.user?.app_metadata?.ratings_admin !== true) return deny()
        setUser(data.user)
      } catch {
        if (request === version) deny()
      }
    }
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'INITIAL_SESSION') return
      version++
      if (!session || session.user.app_metadata?.ratings_admin !== true) return deny()
      // Fetch the account from Auth outside the callback's session lock.
      setTimeout(() => {
        if (active) verify()
      }, 0)
    })
    verify()
    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [navigate])

  async function handleLogout() {
    setUser(null)
    try {
      if (isSupabaseConfigured) await supabase.auth.signOut({ scope: 'local' })
    } finally {
      navigate('/admin/login', { replace: true })
    }
  }

  if (!user) return <p role="status">Verifying admin access…</p>
  return <Dashboard user={user} handleLogout={handleLogout} />
}

function Dashboard({ user, handleLogout }) {
  const [picking, setPicking] = useState(false)
  const [reviewing, setReviewing] = useState(false)
  const { state, setState, loading, error } = useAuctionState(true)

  if (loading) {
    return (
      <div
        style={{
          minHeight: '100vh',
          background: '#080010',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: '#8B5CF6',
          fontFamily: "'Rajdhani', sans-serif",
          fontSize: 16,
        }}
      >
        Loading auction state...
      </div>
    )
  }

  return (
    <div className="dashboard"
      style={{
        minHeight: '100vh',
        background: '#080010',
        color: '#E5E7EB',
        fontFamily: "'Rajdhani', sans-serif",
      }}
    >
      {/* Admin indicator bar */}
      <div className="admin-header"
        style={{
          background: 'rgba(139,92,246,0.15)',
          borderBottom: '1px solid rgba(139,92,246,0.3)',
          padding: '4px 20px',
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          flexWrap: 'wrap',
          fontSize: 11,
          letterSpacing: '0.08em',
        }}
      >
        <div
          style={{
            width: 6,
            height: 6,
            borderRadius: '50%',
            background: '#8B5CF6',
            boxShadow: '0 0 8px #8B5CF6',
            animation: 'pulse 2s infinite',
          }}
        />
        <span style={{ color: '#A78BFA', fontWeight: 700 }}>ADMIN MODE</span>
        <span style={{ color: '#4B5563' }}>|</span>
        <span style={{ color: '#6B7280' }}>{user?.email}</span>
        {error && (
          <>
            <span style={{ color: '#4B5563' }}>|</span>
            <span style={{ color: '#F87171' }}>⚠ {error}</span>
          </>
        )}
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center' }}>
          {!reviewing && !picking && (
            <button
              style={{
                color: '#e9d5ff',
                background: '#36195a',
                border: '1px solid #8051c6',
                borderRadius: 5,
                cursor: 'pointer',
              }}
              onClick={() => setPicking(true)}
            >
              Captain Setup
            </button>
          )}
          {!reviewing && !picking && (
            <button
              onClick={() => setReviewing(true)}
              style={{
                color: '#e9d5ff',
                background: '#36195a',
                border: '1px solid #8051c6',
                borderRadius: 5,
                padding: '4px 10px',
                cursor: 'pointer',
              }}
            >
              Scoresheets
            </button>
          )}
          <a
            href="/"
            target="_blank"
            rel="noreferrer"
            style={{
              color: '#6B7280',
              fontSize: 11,
              textDecoration: 'none',
              padding: '2px 8px',
              border: '1px solid rgba(107,114,128,0.3)',
              borderRadius: 4,
            }}
          >
            View Audience →
          </a>
          <button
            onClick={handleLogout}
            style={{
              background: 'rgba(239,68,68,0.15)',
              border: '1px solid rgba(239,68,68,0.3)',
              color: '#F87171',
              borderRadius: 4,
              padding: '2px 10px',
              cursor: 'pointer',
              fontSize: 11,
              fontFamily: "'Rajdhani', sans-serif",
              fontWeight: 700,
            }}
          >
            LOGOUT
          </button>
        </div>
      </div>

      {picking ? (
        <CaptainSetup state={state} setState={setState} close={() => setPicking(false)} />
      ) : reviewing ? (
        <Suspense fallback={<p>Loading scoresheets…</p>}>
          <UploadReview
            auction={state}
            updateAuction={setState}
            pool={state.playerPool}
            close={() => setReviewing(false)}
          />
        </Suspense>
      ) : (
        <AdminAuctionNexus state={state} setState={setState} />
      )}

      <style>{`
        @keyframes pulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.4; }
        }
      `}</style>
    </div>
  )
}
