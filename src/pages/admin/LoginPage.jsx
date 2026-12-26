import { useState } from 'react'
import { Brand, Icon } from '../../components/SiteHeader'
import { Ball } from '../../components/AuctionRoom'
import { useNavigate } from 'react-router-dom'
import { supabase, isSupabaseConfigured } from '../../lib/supabase'

export default function AdminLoginPage() {
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)

  async function handleLogin(e) {
    e.preventDefault()
    setLoading(true)
    setError(null)
    try {
      if (!isSupabaseConfigured)
        throw Error('Admin sign-in requires a configured Supabase project.')
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      })
      if (error) throw Error('Sign-in failed. Check your email and password.')
      if (data.user?.app_metadata?.ratings_admin !== true) {
        await supabase.auth.signOut({ scope: 'local' })
        throw Error('This account does not have auction admin access.')
      }
      navigate('/admin/dashboard', { replace: true })
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="sign-in wrap">
      <header>
        <Brand />
      </header>
      <main>
        <form onSubmit={handleLogin}>
          <h1>Admin sign in</h1>
          {error && <p role="alert">{error}</p>}
          <label>
            Email
            <input
              type="email"
              aria-label="Email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Email address"
              required
              autoComplete="email"
            />
          </label>
          <label>
            Password
            <input
              type="password"
              aria-label="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              required
              autoComplete="current-password"
            />
          </label>
          <button type="submit" className="action" disabled={loading}>
            {loading ? 'Signing in…' : 'Sign in as admin'} <Icon name="next" />
          </button>
          <a href="/">
            <Icon name="back" />
            Back to audience view
          </a>
        </form>
        <Ball />
      </main>
    </div>
  )
}
