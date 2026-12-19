import { useState } from 'react';

/** Shows how a real monitoring tool would connect. */
export default function WebhookInfo() {
  const [copied, setCopied] = useState(false);
  const url = `${window.location.origin.replace(':5173', ':4000')}/api/webhooks/alerts`;
  const curl = `curl -X POST ${url} \\
  -H "Content-Type: application/json" \\
  -H "X-Webhook-Secret: $WEBHOOK_SECRET" \\
  -d '{"alertname":"HighCPU","service":"payments-db","severity":"critical"}'`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(curl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard can be blocked; the text is still selectable */
    }
  }

  return (
    <section className="card" aria-labelledby="webhook-title">
      <div className="card-header">
        <h2 id="webhook-title">Connect a real tool</h2>
      </div>
      <div className="card-body stack" style={{ gap: 8 }}>
        <p className="small muted">
          Point Grafana, Prometheus Alertmanager or any tool that can send a webhook at this URL, with the shared secret in the{' '}
          <code>X-Webhook-Secret</code> header.
        </p>
        <pre className="mono small" style={{ margin: 0, padding: 10, background: '#1f2a44', color: '#e7ecf6', borderRadius: 6, overflowX: 'auto' }}>
          {curl}
        </pre>
        <button type="button" className="btn btn-sm" onClick={copy} style={{ alignSelf: 'flex-start' }}>
          {copied ? 'Copied' : 'Copy curl command'}
        </button>
      </div>
    </section>
  );
}
