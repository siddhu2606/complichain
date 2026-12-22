import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext.jsx';
import { Spinner, ToastProvider } from './components/ui.jsx';
import Layout from './components/Layout.jsx';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Documents from './pages/Documents.jsx';
import Upload from './pages/Upload.jsx';
import DocumentDetail from './pages/DocumentDetail.jsx';
import Approvals from './pages/Approvals.jsx';
import Renewals from './pages/Renewals.jsx';
import Verify from './pages/Verify.jsx';
import PublicVerify from './pages/PublicVerify.jsx';
import AuditTrail from './pages/AuditTrail.jsx';
import Reports from './pages/Reports.jsx';

function Protected() {
  const { user, ready } = useAuth();
  const location = useLocation();
  if (!ready) return <Spinner />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  return <Layout />;
}

function Gate({ children }) {
  const { ready } = useAuth();
  return ready ? children : <Spinner />;
}

export default function App() {
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '') || '/'}>
      <AuthProvider>
        <ToastProvider>
          <Routes>
            <Route
              path="/login"
              element={
                <Gate>
                  <Login />
                </Gate>
              }
            />
            <Route path="/verify" element={<PublicVerify />} />
            <Route element={<Protected />}>
              <Route index element={<Dashboard />} />
              <Route path="documents" element={<Documents />} />
              <Route path="documents/new" element={<Upload />} />
              <Route path="documents/:id" element={<DocumentDetail />} />
              <Route path="approvals" element={<Approvals />} />
              <Route path="renewals" element={<Renewals />} />
              <Route path="verify-record" element={<Verify />} />
              <Route path="audit" element={<AuditTrail />} />
              <Route path="reports" element={<Reports />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        </ToastProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
