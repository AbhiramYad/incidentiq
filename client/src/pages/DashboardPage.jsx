import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { dashboardApi } from '../api/endpoints';
import { usePolling } from '../hooks/usePolling';
import IncidentsPerDayChart from '../components/IncidentsPerDayChart';
import { ErrorBanner, LoadingPage } from '../components/ui';
import { formatMinutes, toDateInput } from '../utils/format';

const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone;

function Tile({ label, value, sub }) {
  return (
    <div className="card tile">
      <div className="tile-label">{label}</div>
      <div className="tile-value">{value}</div>
      {sub && <div className="tile-sub">{sub}</div>}
    </div>
  );
}

function NoisyAlerts({ alerts }) {
  const max = Math.max(1, ...alerts.map((a) => a.fired));
  return (
    <section className="card" aria-labelledby="noisy-title">
      <div className="card-header">
        <h2 id="noisy-title">Noisiest alerts</h2>
        <span className="hint">notifications sent</span>
      </div>
      <div className="card-body stack" style={{ gap: 10 }}>
        {alerts.length === 0 && <p className="muted">No alerts in this period.</p>}
        {alerts.map((a) => (
          <div key={`${a.alertname}-${a.service}`}>
            <div className="row small">
              <strong>{a.alertname}</strong>
              <span className="chip">{a.service}</span>
            </div>
            <div className="row" style={{ marginTop: 3 }}>
              <div style={{ flex: 1, background: '#eef0f4', borderRadius: 4, height: 10 }}>
                <div style={{ width: `${(a.fired / max) * 100}%`, background: '#2c3a5c', height: '100%', borderRadius: 4 }} />
              </div>
              <span className="small" style={{ minWidth: 34, textAlign: 'right', fontWeight: 600 }}>
                {a.fired}
              </span>
            </div>
          </div>
        ))}
        <p className="small faint">Alerts that fire this often are candidates for threshold tuning.</p>
      </div>
    </section>
  );
}

export default function DashboardPage() {
  const [days, setDays] = useState(7);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    try {
      setData(await dashboardApi.get({ days, tz: TZ }));
      setError(null);
    } catch (err) {
      setError(err);
    }
  }, [days]);

  useEffect(() => {
    load();
  }, [load]);
  usePolling(load, 15000);

  if (!data) return error ? <ErrorBanner error={error} onRetry={load} /> : <LoadingPage />;

  const { noise, ai, actionItems } = data;
  const today = new Date().toISOString().slice(0, 10);

  return (
    <>
      <div className="page-header">
        <div>
          <h1>Dashboard</h1>
          <p>How the team is responding, and how much noise IncidentIQ removes.</p>
        </div>
        <div className="tabs" role="tablist" aria-label="Time range">
          {[7, 14, 30].map((d) => (
            <button key={d} type="button" role="tab" aria-selected={days === d} className={days === d ? 'active' : ''} onClick={() => setDays(d)}>
              {d} days
            </button>
          ))}
        </div>
      </div>

      <ErrorBanner error={error} onRetry={load} />

      <div className="tiles">
        <Tile
          label="Active incidents"
          value={data.activeIncidents}
          sub={`${data.activeBySeverity.critical} critical · ${data.byStatus.open} unacknowledged`}
        />
        <Tile label="Time to acknowledge" value={formatMinutes(data.mttaMinutes)} sub="average (MTTA), last 30 days" />
        <Tile label="Time to resolve" value={formatMinutes(data.mttrMinutes)} sub="average (MTTR), last 30 days" />
        <Tile
          label="Noise reduction"
          value={noise.reductionPercent === null ? '—' : `${noise.reductionPercent}%`}
          sub={`${noise.notifications} notifications → ${noise.incidents} incidents`}
        />
      </div>

      <div className="dash-grid">
        <div className="stack">
          <IncidentsPerDayChart data={data.perDay} />
          <section className="card" aria-labelledby="items-title">
            <div className="card-header">
              <h2 id="items-title">Open action items</h2>
              <span className="hint">{actionItems.open} open</span>
            </div>
            <div className="card-body">
              {actionItems.items.length === 0 ? (
                <p className="muted">Nothing open. Action items come from post-mortems.</p>
              ) : (
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Action</th>
                        <th>Owner</th>
                        <th>Due</th>
                        <th>Incident</th>
                      </tr>
                    </thead>
                    <tbody>
                      {actionItems.items.map((item) => {
                        const due = toDateInput(item.dueDate);
                        const overdue = due && due < today;
                        return (
                          <tr key={item._id}>
                            <td>{item.title}</td>
                            <td className="muted">{item.owner ?? '—'}</td>
                            <td className={`nowrap ${overdue ? 'firing' : 'muted'}`}>{due ? `${due}${overdue ? ' (overdue)' : ''}` : '—'}</td>
                            <td>
                              <Link to={`/incidents/${item.incidentNumber}/postmortem`}>INC-{String(item.incidentNumber).padStart(3, '0')}</Link>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        </div>

        <div className="stack">
          <NoisyAlerts alerts={data.noisyAlerts} />
          <section className="card" aria-labelledby="ai-stats-title">
            <div className="card-header">
              <h2 id="ai-stats-title">AI triage (30 days)</h2>
            </div>
            <div className="card-body">
              <div className="facts">
                <div>
                  <span>Triaged</span>
                  <strong>{ai.triaged}</strong>
                </div>
                <div>
                  <span>By AI / rules</span>
                  <strong>
                    {ai.byAi} / {ai.byRules}
                  </strong>
                </div>
                <div>
                  <span>Avg AI time</span>
                  <strong>{ai.avgLatencyMs ? `${(ai.avgLatencyMs / 1000).toFixed(1)}s` : '—'}</strong>
                </div>
                <div>
                  <span>Rated helpful</span>
                  <strong>{ai.helpfulPercent === null ? '—' : `${ai.helpfulPercent}%`}</strong>
                </div>
              </div>
              <p className="small faint" style={{ marginTop: 10 }}>
                {ai.ratings} rating{ai.ratings === 1 ? '' : 's'} from engineers. Rule-based results are used when AI is off or fails.
              </p>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
