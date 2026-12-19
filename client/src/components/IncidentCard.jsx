import { Link } from 'react-router';
import { SeverityBadge, StatusBadge } from './ui';
import { formatMinutes, minutesSince, timeAgo } from '../utils/format';

export default function IncidentCard({ incident, now }) {
  const resolved = incident.status === 'resolved';
  const duration = resolved
    ? `lasted ${formatMinutes((new Date(incident.resolvedAt) - new Date(incident.triggeredAt)) / 60000)}`
    : `ongoing ${formatMinutes(minutesSince(incident.triggeredAt, now))}`;

  return (
    <Link
      to={`/incidents/${incident.number}`}
      className={`card incident-card sev-bar-${incident.severity} ${resolved ? 'is-resolved' : ''}`}
      aria-label={`${incident.key}: ${incident.title}, ${incident.severity}, ${incident.status}`}
    >
      <div className="stack" style={{ gap: 6 }}>
        <div className="row-wrap">
          <span className="incident-key">{incident.key}</span>
          <SeverityBadge severity={incident.severity} />
          {incident.reopenCount > 0 && <span className="badge sev-warning">Reopened ×{incident.reopenCount}</span>}
        </div>
        <div className="incident-title">{incident.title}</div>
        <div className="incident-meta">
          {incident.services.map((s) => (
            <span key={s} className="chip">
              {s}
            </span>
          ))}
          <span>
            {incident.alertCount} alert{incident.alertCount === 1 ? '' : 's'} · {incident.eventCount} notifications
          </span>
          {!resolved && <span className={incident.firingCount ? 'firing' : 'recovered'}>{incident.firingCount} firing</span>}
        </div>
      </div>
      <div className="incident-side">
        <StatusBadge status={incident.status} />
        <span className="small muted">{timeAgo(incident.triggeredAt, now)}</span>
        <span className="small faint">{duration}</span>
      </div>
      {incident.ai?.status === 'ready' && <p className="incident-summary">{incident.ai.summary}</p>}
      {incident.ai?.status === 'pending' && !resolved && <p className="incident-summary faint pulse">AI is analysing…</p>}
    </Link>
  );
}
