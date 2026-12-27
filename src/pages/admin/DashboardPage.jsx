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
          background: 'var(--bg)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: 'var(--accent)',
          fontFamily: 'var(--body)',
          fontSize: 16,
        }}
      >
        Loading auction state...
      </div>
    )
  }

  return (
    <div className="dashboard">
      <div className="admin-header">
        <img src="/nexus.svg" width="24" height="22" alt="Auction Nexus" />
        <strong>Admin</strong>
        <span>{user?.email}</span>
        {error && (
          <>
            <span style={{ color: 'var(--muted)' }}>|</span>
            <span style={{ color: '#efac9b' }}>⚠ {error}</span>
          </>
        )}
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center' }}>
          {!reviewing && !picking && (
            <button onClick={() => setPicking(true)}>Captain Setup</button>
          )}
          {!reviewing && !picking && (
            <button onClick={() => setReviewing(true)}>Scoresheets</button>
          )}
          <a href="/" target="_blank" rel="noreferrer">
            View Audience →
          </a>
          <button onClick={handleLogout}>Logout</button>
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
    </div>
  )
}
