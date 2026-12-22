import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { CalendarClock, ChartColumn, ClipboardCheck, Files, Fingerprint, LayoutDashboard, LogOut, Menu, RotateCcw, ScrollText, ShieldCheck, UserPlus } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { api, IS_MOCK } from '../services/api.js';
import { can, ROLES } from '../services/status.js';
import { Button, useToast } from './ui.jsx';

export function Brand() {
  return (
    <div className="brand">
      <span className="brand-mark">
        <ShieldCheck size={20} strokeWidth={2.3} />
      </span>
      <div>
        <div className="brand-name">
          Compli<span>Chain</span>
        </div>
        <div className="brand-sub">Pharma quality &amp; compliance</div>
      </div>
    </div>
  );
}

export default function Layout() {
  const { user, logout, setUser } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [counts, setCounts] = useState({ pendingApprovals: 0, renewalsDue: 0 });

  useEffect(() => {
    setOpen(false);
    api
      .getNavCounts()
      .then(setCounts)
      .catch(() => {});
  }, [location.pathname, location.key]);

  const initials = user.name
    .split(' ')
    .map((p) => p[0])
    .slice(0, 2)
    .join('');

  const reset = async () => {
    const again = await api.resetDemoData();
    if (again) setUser(again);
    toast('Demo data reset');
    navigate('/', { replace: true, state: { reset: Date.now() } });
  };

  const signInPath = `${import.meta.env.BASE_URL.replace(/\/$/, '')}/login` || '/login';
  const openSignInTab = () => window.open(signInPath, '_blank', 'noopener,noreferrer');

  return (
    <div className="shell">
      {open && <div className="scrim" onClick={() => setOpen(false)} />}
      <aside className={`sidebar${open ? ' open' : ''}`}>
        <Brand />
        <nav className="nav" aria-label="Main">
          <div className="nav-label">Overview</div>
          <NavLink to="/" end>
            <LayoutDashboard size={17} /> Dashboard
          </NavLink>
          <NavLink to="/documents">
            <Files size={17} /> Documents
          </NavLink>

          <div className="nav-label">Workflows</div>
          <NavLink to="/approvals">
            <ClipboardCheck size={17} /> Approvals
            {counts.pendingApprovals > 0 && <span className="count">{counts.pendingApprovals}</span>}
          </NavLink>
          <NavLink to="/renewals">
            <CalendarClock size={17} /> Expiry &amp; renewals
            {counts.renewalsDue > 0 && <span className="count">{counts.renewalsDue}</span>}
          </NavLink>
          <NavLink to="/verify-record">
            <Fingerprint size={17} /> Verify a file
          </NavLink>

          <div className="nav-label">Governance</div>
          {can(user, 'viewAudit') && (
            <NavLink to="/audit">
              <ScrollText size={17} /> Audit trail
            </NavLink>
          )}
          <NavLink to="/reports">
            <ChartColumn size={17} /> Reports
          </NavLink>
        </nav>

        <div className="sidebar-foot">
          {IS_MOCK ? (
            <>
              Running on demo data stored in this browser. The MST registry is not connected.
              <Button size="sm" icon={RotateCcw} onClick={reset}>
                Reset demo data
              </Button>
            </>
          ) : (
            'Connected to the CompliChain backend.'
          )}
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <Button className="menu-btn" variant="ghost" icon={Menu} onClick={() => setOpen(true)} aria-label="Open menu" />
          <span className="spacer" />
          {IS_MOCK && (
            <span className="mode-pill" title="Demo data. Registry values are samples in mock mode.">
              <i />
              <span>Demo data · MST registry not connected</span>
            </span>
          )}
          <div className="user-chip">
            <span className="avatar">{initials}</span>
            <div className="who">
              <strong>{user.name}</strong>
              <span>
                {ROLES[user.role]} · {user.departmentName}
              </span>
            </div>
            <Button size="sm" variant="ghost" icon={UserPlus} onClick={openSignInTab} aria-label="Open a separate sign-in tab" title="Sign in as another person in a separate tab">
              New user tab
            </Button>
            <Button variant="ghost" icon={LogOut} onClick={logout} aria-label="Sign out" title="Sign out" />
          </div>
        </header>
        <main className="page">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
