import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { incidentApi, postMortemApi } from '../api/endpoints';
import { usePolling } from '../hooks/usePolling';
import { useNow } from '../hooks/useNow';
import AiTriageCard from '../components/AiTriageCard';
import AlertsTable from '../components/AlertsTable';
import Timeline from '../components/Timeline';
import ResolveDialog from '../components/ResolveDialog';
import { ErrorBanner, LoadingPage, SeverityBadge, StatusBadge } from '../components/ui';
import { formatDateTime, formatMinutes, minutesSince } from '../utils/format';

function Stat({ label, children }) {
  return (
    <div className="stat">
      <span>{label}</span>
      <strong>{children}</strong>
    </div>
  );
}

export default function IncidentPage() {
  const { number } = useParams();
  const navigate = useNavigate();
  const now = useNow(15000);
  const [details, setDetails] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [busy, setBusy] = useState(null);
  const [resolving, setResolving] = useState(false);

  const load = useCallback(async () => {
    try {
      setDetails(await incidentApi.get(number));
      setLoadError(null);
    } catch (err) {
      setLoadError(err);
    }
  }, [number]);

  useEffect(() => {
    setDetails(null);
    load();
  }, [load]);

  const incident = details?.incident;
  const live = incident && (incident.active || incident.ai?.status === 'pending');
  usePolling(load, 4000, Boolean(live));

  /** Runs an action, shows its error, and refreshes the page data. */
  async function act(name, fn) {
    setBusy(name);
    setActionError(null);
    try {
      await fn();
      await load();
    } catch (err) {
      setActionError(err);
    } finally {
      setBusy(null);
    }
  }

  if (loadError?.status === 404) {
    return (
      <div className="card card-body">
        <h1>Incident #{number} not found</h1>
        <p className="muted" style={{ marginTop: 8 }}>
          <Link to="/">Back to the queue</Link>
        </p>
      </div>
    );
  }
  if (!details) return loadError ? <ErrorBanner error={loadError} onRetry={load} /> : <LoadingPage />;

  const { alerts, firingCount, postMortem } = details;
  const resolved = incident.status === 'resolved';
  const durationMin = resolved
    ? (new Date(incident.resolvedAt) - new Date(incident.triggeredAt)) / 60000
    : minutesSince(incident.triggeredAt, now);

  async function generatePostMortem() {
    setBusy('postmortem');
    setActionError(null);
    try {
      await postMortemApi.generate(incident.number);
      navigate(`/incidents/${incident.number}/postmortem`);
    } catch (err) {
      setActionError(err);
      setBusy(null);
    }
  }

  return (
    <>
      <p className="small" style={{ marginBottom: 10 }}>
        <Link to="/">← Incident queue</Link>
      </p>

      <div className="detail-header">
        <div className="detail-title">
          <div className="row-wrap">
            <span className="incident-key">{incident.key}</span>
            <SeverityBadge severity={incident.severity} />
            <StatusBadge status={incident.status} />
            {incident.services.map((s) => (
              <span key={s} className="chip">
                {s}
              </span>
            ))}
          </div>
          <h1>{incident.title}</h1>
          <div className="stat-row">
            <Stat label="Started">{formatDateTime(incident.triggeredAt)}</Stat>
            <Stat label={resolved ? 'Resolved in' : 'Ongoing for'}>{formatMinutes(durationMin)}</Stat>
            <Stat label="Acknowledged">
              {incident.acknowledgedAt ? `after ${formatMinutes((new Date(incident.acknowledgedAt) - new Date(incident.triggeredAt)) / 60000)}` : 'Not yet'}
            </Stat>
            <Stat label="Firing">
              {firingCount} / {incident.alertCount} alerts
            </Stat>
          </div>
        </div>

        <div className="detail-actions">
          {incident.status === 'open' && (
            <button type="button" className="btn btn-primary" disabled={Boolean(busy)} onClick={() => act('ack', () => incidentApi.acknowledge(incident.number))}>
              {busy === 'ack' ? 'Acknowledging…' : 'Acknowledge'}
            </button>
          )}
          {!resolved && (
            <button type="button" className="btn btn-success" disabled={Boolean(busy)} onClick={() => setResolving(true)}>
              Resolve
            </button>
          )}
          {resolved && (
            <>
              {postMortem ? (
                <Link className="btn btn-primary" to={`/incidents/${incident.number}/postmortem`}>
                  {postMortem.status === 'published' ? 'View post-mortem' : 'Edit post-mortem draft'}
                </Link>
              ) : (
                <button type="button" className="btn btn-accent" disabled={Boolean(busy)} onClick={generatePostMortem}>
                  {busy === 'postmortem' ? 'Writing draft…' : 'Generate post-mortem'}
                </button>
              )}
              <button type="button" className="btn" disabled={Boolean(busy)} onClick={() => act('reopen', () => incidentApi.reopen(incident.number))}>
                Reopen
              </button>
            </>
          )}
        </div>
      </div>

      <div className="stack" style={{ marginBottom: 16 }}>
        <ErrorBanner error={actionError} />
        {!resolved && firingCount === 0 && (
          <div className="banner banner-ok row">
            <span>All alerts have cleared. If the service is healthy, resolve the incident.</span>
            <button type="button" className="btn btn-sm btn-success" style={{ marginLeft: 'auto' }} onClick={() => setResolving(true)}>
              Resolve now
            </button>
          </div>
        )}
        {resolved && incident.resolutionNote && (
          <div className="banner banner-info">
            <strong>Resolution:</strong> {incident.resolutionNote}
          </div>
        )}
      </div>

      <div className="grid-main-side">
        <div className="stack">
          <AiTriageCard
            ai={incident.ai}
            onRerun={() => act('triage', () => incidentApi.triage(incident.number))}
            onFeedback={(helpful) => act('feedback', () => incidentApi.feedback(incident.number, helpful))}
          />
          <AlertsTable alerts={alerts} />
        </div>
        <Timeline entries={incident.timeline} onAddNote={async (message) => {
          await incidentApi.addNote(incident.number, message);
          await load();
        }} />
      </div>

      {resolving && (
        <ResolveDialog
          incidentKey={incident.key}
          allAlertsCleared={firingCount === 0}
          onClose={() => setResolving(false)}
          onConfirm={async (note) => {
            await incidentApi.resolve(incident.number, note);
            setResolving(false);
            await load();
          }}
        />
      )}
    </>
  );
}
