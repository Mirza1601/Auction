import { useLayoutEffect } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'

const icons = {
  admin: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1" />
    </>
  ),
  next: <path d="M4 12h16m-7-7 7 7-7 7" />,
  down: <path d="M12 4v16m-7-7 7 7 7-7" />,
  back: <path d="M20 12H4m7 7-7-7 7-7" />,
  history: <path d="M3 4v6h6M3.5 10a9 9 0 1 1 1.6 7.6M12 7v5l3.5 2" />,
  total: (
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2 20v-1.5A4.5 4.5 0 0 1 6.5 14h5a4.5 4.5 0 0 1 4.5 4.5V20M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14a5 5 0 0 1 4 5v1" />
    </>
  ),
  available: (
    <>
      <circle cx="8" cy="8" r="3.5" />
      <path d="M1.5 20v-1.5a4.5 4.5 0 0 1 4.5-4.5h4a4.5 4.5 0 0 1 4.5 4.5V20M15 10l2.5 2.5L22 8" />
    </>
  ),
  sold: <path d="m3 16 4.5 4.5m-3-6L9 19l8-8 3 3 2-2L12 2l-2 2 3 3-8.5 8.5M2 22h11M14 6l4 4" />,
  unsold: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m9 9 6 6m0-6-6 6" />
    </>
  ),
  chevron: <path d="m9 6 6 6-6 6" />,
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="7" />
      <path d="m16 16 5 5" />
    </>
  ),
  refresh: <path d="M20 4v6h-6m-10 10v-6h6m10-4a8.2 8.2 0 0 0-15-3m-1 7a8.2 8.2 0 0 0 15 3" />,
  download: <path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4" />,
}

export function Icon({ name, size = 18 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {icons[name]}
    </svg>
  )
}

export function Brand() {
  return (
    <Link className="brand" to="/">
      <img width="32" height="28" src="/nexus.svg" alt="" />
      Auction Nexus
    </Link>
  )
}

export default function SiteHeader({ children, showStats = true, audience = false }) {
  const { pathname } = useLocation()
  // Leave hash links and on-page filters alone, including during a live bid.
  useLayoutEffect(() => {
    if (!window.location.hash) window.scrollTo(0, 0)
  }, [pathname])

  return (
    <header className="site-header">
      <a className="skip" href="#content">
        Skip to content
      </a>
      <div className="wrap site-bar">
        <Brand />
        <nav aria-label="Audience navigation">
          <NavLink to="/" end>
            Auction
          </NavLink>
          {showStats && (
            <>
              <NavLink to="/players">Players</NavLink>
              <NavLink to="/matches">Match days</NavLink>
              <NavLink to="/leaderboard" aria-label={audience ? 'Rating Leaderboard' : 'Ratings'}>
                Ratings
              </NavLink>
              <NavLink to="/stats" aria-label="Lifetime Stats">
                Stats
              </NavLink>
            </>
          )}
        </nav>
        <div className="site-tools">
          {children}
          <Link to="/admin/login" className="admin-link">
            <Icon name="admin" size={16} />
            Admin
          </Link>
        </div>
      </div>
    </header>
  )
}
