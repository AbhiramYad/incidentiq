import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router';
import Layout from './components/Layout';
import ProtectedRoute from './components/ProtectedRoute';
import AuthPage from './pages/AuthPage';
import QueuePage from './pages/QueuePage';
import IncidentPage from './pages/IncidentPage';
import PostMortemPage from './pages/PostMortemPage';
import NotFoundPage from './pages/NotFoundPage';
import { LoadingPage } from './components/ui';

// The dashboard pulls in the charting library; load it only when visited.
const DashboardPage = lazy(() => import('./pages/DashboardPage'));

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<AuthPage mode="login" />} />
      <Route path="/register" element={<AuthPage mode="register" />} />
      <Route element={<ProtectedRoute />}>
        <Route element={<Layout />}>
          <Route index element={<QueuePage />} />
          <Route path="incidents/:number" element={<IncidentPage />} />
          <Route path="incidents/:number/postmortem" element={<PostMortemPage />} />
          <Route
            path="dashboard"
            element={
              <Suspense fallback={<LoadingPage />}>
                <DashboardPage />
              </Suspense>
            }
          />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Route>
    </Routes>
  );
}
