import { SeverityBadge } from './ui';
import { timeAgo } from '../utils/format';

export default function AlertsTable({ alerts }) {
  return (
    <section className="card" aria-labelledby="alerts-title">
      <div className="card-header">
        <h2 id="alerts-title">Alerts</h2>
        <span className="hint">
          {alerts.length} unique · {alerts.reduce((n, a) => n + a.count, 0)} notifications
        </span>
      </div>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Alert</th>
              <th>Severity</th>
              <th>Fired</th>
              <th>Status</th>
              <th>Last seen</th>
            </tr>
          </thead>
          <tbody>
            {alerts.map((a) => (
              <tr key={a._id}>
                <td>
                  <div style={{ fontWeight: 600 }}>{a.alertname}</div>
                  <div className="small muted">
                    <span className="chip">{a.service}</span> {a.summary}
                  </div>
                </td>
                <td>
                  <SeverityBadge severity={a.severity} />
                </td>
                <td className="mono">×{a.count}</td>
                <td>
                  <span className={`status-dot ${a.status === 'firing' ? 'firing' : 'recovered'}`}>
                    {a.status === 'firing' ? 'Firing' : 'Recovered'}
                  </span>
                </td>
                <td className="small muted">{timeAgo(a.lastSeenAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
