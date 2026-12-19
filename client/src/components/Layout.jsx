import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router';
import { useAuth } from '../context/AuthContext';
import { systemApi } from '../api/endpoints';
import Logo from './Logo';

function AiStatusPill() {
  const [ai, setAi] = useState(null);
  useEffect(() => {
    systemApi
      .health()
      .then((h) => setAi(h.ai))
      .catch(() => setAi({ enabled: false }));
  }, []);
  if (!ai) return null;
  return ai.enabled ? (
    // The model that actually answers can be any in the fallback chain, so the
    // pill names the provider; each triage card shows the model it really used.
    <span className="pill pill-ai-on" title={`Tries in order: ${ai.models.join(' → ')}`}>
      <span className="dot" /> AI on · OpenRouter
    </span>
  ) : (
    <span className="pill pill-ai-off" title="Set OPENROUTER_API_KEY on the server to enable AI">
      <span className="dot" /> AI off · rules mode
    </span>
  );
}

export default function Layout() {
  const { user, logout } = useAuth();
  return (
    <>
      <header className="topbar">
        <Link to="/" className="brand">
          <Logo /> <span className="brand-name">IncidentIQ</span>
        </Link>
        <nav className="nav">
          <NavLink to="/" end>
            Incidents
          </NavLink>
          <NavLink to="/dashboard">Dashboard</NavLink>
        </nav>
        <div className="topbar-right">
          <AiStatusPill />
          <span className="user-name">{user?.name}</span>
          <button type="button" className="btn btn-sm" onClick={logout}>
            Log out
          </button>
        </div>
      </header>
      <main className="page">
        <Outlet />
      </main>
    </>
  );
}
