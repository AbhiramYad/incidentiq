import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { incidentApi } from '../api/endpoints';
import { usePolling } from '../hooks/usePolling';
import { useNow } from '../hooks/useNow';
import IncidentCard from '../components/IncidentCard';
import SimulatorPanel from '../components/SimulatorPanel';
import WebhookInfo from '../components/WebhookInfo';
import { EmptyState, ErrorBanner, Spinner } from '../components/ui';

const TABS = [
  { key: 'active', label: 'Active' },
  { key: 'resolved', label: 'Resolved' },
  { key: 'all', label: 'All' },
];

export default function QueuePage() {
  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? 'active';
  const severity = params.get('severity') ?? '';
  const page = Number(params.get('page') ?? 1);
  const [search, setSearch] = useState(params.get('search') ?? '');

  const [state, setState] = useState({ data: [], meta: null, loading: true, error: null });
  const now = useNow(15000);

  const setParam = (key, value) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== 'page') next.delete('page');
    setParams(next, { replace: true });
  };

  // Debounce typing into the search box.
  useEffect(() => {
    const id = setTimeout(() => {
      if ((params.get('search') ?? '') !== search.trim()) setParam('search', search.trim());
    }, 300);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const load = useCallback(async () => {
    try {
      const res = await incidentApi.list({ status, severity, search: params.get('search') ?? '', page, limit: 20 });
      setState({ data: res.data, meta: res.meta, loading: false, error: null });
    } catch (error) {
      setState((s) => ({ ...s, loading: false, error }));
    }
  }, [status, severity, page, params]);

  useEffect(() => {
    setState((s) => ({ ...s, loading: true }));
    load();
  }, [load]);

  // Live queue: refresh every 4s while visible.
  usePolling(load, 4000);

  const { data, meta, loading, error } = state;

  return (
    <>
      <div className="page-header">
        <div>
          <h1>Incident queue</h1>
          <p>Alerts from monitoring are de-duplicated and grouped into incidents, most severe first.</p>
        </div>
        {loading && <Spinner />}
      </div>

      <div className="grid-main-side">
        <div>
          <div className="toolbar">
            <div className="tabs" role="tablist" aria-label="Incident status">
              {TABS.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  role="tab"
                  aria-selected={status === t.key}
                  className={status === t.key ? 'active' : ''}
                  onClick={() => setParam('status', t.key === 'active' ? '' : t.key)}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <select className="select" aria-label="Severity" value={severity} onChange={(e) => setParam('severity', e.target.value)}>
              <option value="">All severities</option>
              <option value="critical">Critical</option>
              <option value="warning">Warning</option>
              <option value="info">Info</option>
            </select>
            <input
              className="input search"
              type="search"
              placeholder="Search title, service or INC-12"
              aria-label="Search incidents"
              value={search}
              maxLength={100}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <ErrorBanner error={error} onRetry={load} />

          {!loading && !error && data.length === 0 && (
            <div className="card">
              {status === 'active' && !severity && !params.get('search') ? (
                <EmptyState title="All quiet. No active incidents.">
                  <p>Use “Simulate an outage” to see how IncidentIQ handles an alert storm.</p>
                </EmptyState>
              ) : (
                <EmptyState title="No incidents match these filters" />
              )}
            </div>
          )}

          <div className="incident-list">
            {data.map((incident) => (
              <IncidentCard key={incident._id} incident={incident} now={now} />
            ))}
          </div>

          {meta && meta.totalPages > 1 && (
            <div className="row" style={{ justifyContent: 'center', marginTop: 16 }}>
              <button type="button" className="btn btn-sm" disabled={page <= 1} onClick={() => setParam('page', String(page - 1))}>
                Previous
              </button>
              <span className="small muted">
                Page {meta.page} of {meta.totalPages}
              </span>
              <button
                type="button"
                className="btn btn-sm"
                disabled={page >= meta.totalPages}
                onClick={() => setParam('page', String(page + 1))}
              >
                Next
              </button>
            </div>
          )}
        </div>

        <aside className="stack">
          <SimulatorPanel onFired={load} />
          <WebhookInfo />
        </aside>
      </div>
    </>
  );
}
