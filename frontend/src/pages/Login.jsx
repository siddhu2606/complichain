import { useEffect, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { CalendarClock, ClipboardCheck, Fingerprint, LogIn } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { api, IS_MOCK } from '../services/api.js';
import { ROLES } from '../services/status.js';
import { DEMO_PASSWORD } from '../services/seed.js';
import { Brand } from '../components/Layout.jsx';
import { Button, Field, Notice } from '../components/ui.jsx';

const PILLARS = [
  [CalendarClock, 'Proactive tracking', 'Expiries and renewals surface weeks before they become a problem.'],
  [ClipboardCheck, 'Automated workflows', 'Upload, review, approve or reject, with every decision recorded.'],
  [Fingerprint, 'Verifiable evidence', 'Each file carries a SHA-256 fingerprint you can check at any time.'],
];

export default function Login() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [accounts, setAccounts] = useState([]);

  useEffect(() => {
    if (IS_MOCK) api.demoAccounts().then(setAccounts).catch(() => {});
  }, []);

  if (user) return <Navigate to={(location.state && location.state.from) || '/'} replace />;

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await login(email, password);
      navigate((location.state && location.state.from) || '/', { replace: true });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <div className="login">
      <div className="login-side">
        <Brand />
        <div>
          <h1>
            Every certificate, <em>current and provable.</em>
          </h1>
          <p className="lead">One place for the licences, certifications, audits and regulatory approvals your departments depend on.</p>
          <div className="pillars">
            {PILLARS.map(([Icon, title, text]) => (
              <div className="pillar" key={title}>
                <span className="dot">
                  <Icon size={16} />
                </span>
                <div>
                  <strong>{title}</strong>
                  <span>{text}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
        <span className="muted small">Manufacturing · Pharma · BFSI · IT services</span>
      </div>

      <div className="login-form">
        <form onSubmit={submit} noValidate>
          <div>
            <h2>Sign in</h2>
            <p className="muted">Use your work email to continue.</p>
          </div>
          {error && <Notice tone="bad">{error}</Notice>}
          <Field label="Email" htmlFor="email">
            <input id="email" className="input" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.com" required />
          </Field>
          <Field label="Password" htmlFor="password">
            <input id="password" className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </Field>
          <Button type="submit" variant="primary" icon={LogIn} busy={busy} disabled={!email || !password}>
            Sign in
          </Button>

          {IS_MOCK && accounts.length > 0 && (
            <>
              <p className="muted small" style={{ marginTop: 6 }}>
                Demo accounts. Pick one to fill the form (password <span className="mono">{DEMO_PASSWORD}</span>):
              </p>
              <div className="accounts">
                {accounts.map((a) => (
                  <button
                    type="button"
                    key={a.id}
                    onClick={() => {
                      setEmail(a.email);
                      setPassword(DEMO_PASSWORD);
                      setError('');
                    }}
                  >
                    <span className="avatar">
                      {a.name
                        .split(' ')
                        .map((p) => p[0])
                        .join('')}
                    </span>
                    <div>
                      <strong>{a.name}</strong>
                      <span>
                        {ROLES[a.role]} · {a.departmentName}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </>
          )}
        </form>
      </div>
    </div>
  );
}
