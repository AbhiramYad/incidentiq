import { useEffect, useState } from 'react';
import { simulatorApi } from '../api/endpoints';
import { ErrorBanner } from './ui';

/**
 * Stand-in for Grafana/Datadog during demos: fires a realistic burst of alerts
 * through the same ingestion pipeline the real webhook uses.
 */
export default function SimulatorPanel({ onFired }) {
  const [scenarios, setScenarios] = useState([]);
  const [selected, setSelected] = useState('');
  const [busy, setBusy] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    simulatorApi
      .scenarios()
      .then((list) => {
        setScenarios(list);
        setSelected(list[0]?.key ?? '');
      })
      .catch(setError);
  }, []);

  const scenario = scenarios.find((s) => s.key === selected);

  async function run(kind) {
    setBusy(kind);
    setError(null);
    try {
      const data = kind === 'fire' ? await simulatorApi.fire(selected) : await simulatorApi.recover(selected);
      setResult({ kind, data });
      onFired?.();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="card" aria-labelledby="sim-title">
      <div className="card-header">
        <h2 id="sim-title">Simulate an outage</h2>
        <span className="hint">demo only</span>
      </div>
      <div className="card-body stack" style={{ gap: 10 }}>
        <p className="muted small">Pretends to be a monitoring tool (Grafana, Datadog…) and sends alerts to the webhook.</p>
        <div className="field">
          <label htmlFor="scenario">Scenario</label>
          <select id="scenario" className="select" value={selected} onChange={(e) => setSelected(e.target.value)}>
            {scenarios.map((s) => (
              <option key={s.key} value={s.key}>
                {s.name}
              </option>
            ))}
          </select>
          {scenario && <span className="small muted">{scenario.description}</span>}
        </div>
        <div className="row">
          <button type="button" className="btn btn-accent" disabled={!selected || busy} onClick={() => run('fire')}>
            {busy === 'fire' ? 'Firing…' : `Fire ${scenario?.notifications ?? ''} alerts`}
          </button>
          <button type="button" className="btn" disabled={!selected || busy} onClick={() => run('recover')}>
            {busy === 'recover' ? 'Sending…' : 'Recover'}
          </button>
        </div>
        <ErrorBanner error={error} />
        {result?.kind === 'fire' && (
          <div className="sim-result" aria-live="polite">
            <strong>{result.data.name}</strong>
            <div className="funnel">
              <div>
                <strong>{result.data.notifications}</strong>
                <span>notifications</span>
              </div>
              <div>
                <strong>{result.data.uniqueAlerts}</strong>
                <span>unique alerts</span>
              </div>
              <div>
                <strong>1</strong>
                <span>incident</span>
              </div>
            </div>
            {result.data.spreadOverMs > 0 && (
              <p className="small muted" style={{ marginTop: 8 }}>
                Alerts keep arriving over the next {Math.round(result.data.spreadOverMs / 1000)}s; watch the queue update.
              </p>
            )}
          </div>
        )}
        {result?.kind === 'recover' && (
          <div className="banner banner-ok" aria-live="polite">
            Monitoring reports recovery: {result.data.summary.resolved} alert(s) cleared. Resolve the incident to close it.
          </div>
        )}
      </div>
    </section>
  );
}
