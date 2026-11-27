import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth.tsx'

export default function Layout() {
  const { user, loading, logout } = useAuth()
  const navigate = useNavigate()

  const onLogout = async () => {
    await logout()
    navigate('/')
  }

  return (
    <div className="app">
      <header className="topbar">
        <Link to="/" className="brand" aria-label="mirriFeed home">
          <span aria-hidden="true">🐾</span> mirri<strong>Feed</strong>
        </Link>
        <nav className="topnav">
          {user ? (
            <>
              <span className="muted hide-sm">@{user.username}</span>
              <button type="button" className="btn btn-ghost" onClick={onLogout}>
                Log out
              </button>
            </>
          ) : (
            <>
              <NavLink to="/login" className="btn btn-ghost">
                Log in
              </NavLink>
              <NavLink to="/register" className="btn">
                Sign up
              </NavLink>
            </>
          )}
        </nav>
      </header>

      <main className="content">
        {/* Wait for the session check so pages load once with the right viewer. */}
        {loading ? <p className="center muted">Loading…</p> : <Outlet />}
      </main>

      {user && (
        <nav className="tabbar" aria-label="Main">
          <NavLink to="/" end>
            <span aria-hidden="true">🏠</span>
            <span>Feed</span>
          </NavLink>
          <NavLink to="/new">
            <span aria-hidden="true">📸</span>
            <span>Post</span>
          </NavLink>
          <NavLink to="/cats" end>
            <span aria-hidden="true">🐈</span>
            <span>My cats</span>
          </NavLink>
        </nav>
      )}
    </div>
  )
}
