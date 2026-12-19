import { useState } from 'react';
import { Spinner } from './ui';
import { formatDateTime } from '../utils/format';

/**
 * Shows the AI (or rule-based) triage. Always labelled as a suggestion,
 * and the engineer can re-run it and rate whether it helped.
 */
export default function AiTriageCard({ ai, onRerun, onFeedback }) {
  const [busy, setBusy] = useState(false);

  async function rerun() {
    setBusy(true);
    try {
      await onRerun();
    } finally {
      setBusy(false);
    }
  }

  const pending = !ai || ai.status === 'pending' || busy;

  return (
    <section className="card ai-card" aria-labelledby="ai-title">
      <div className="card-header">
        <h2 id="ai-title">AI triage</h2>
        {ai?.status === 'ready' && !busy && (
          <span className={`badge ${ai.source === 'ai' ? 'tag-ai' : 'tag-rules'}`}>{ai.source === 'ai' ? 'AI suggestion' : 'Rule-based'}</span>
        )}
        <button type="button" className="btn btn-sm btn-ghost" style={{ marginLeft: 'auto' }} onClick={rerun} disabled={busy}>
          {ai?.status === 'ready' ? 'Re-run' : 'Run now'}
        </button>
      </div>
      <div className="card-body">
        {pending ? (
          <div className="pulse">
            <Spinner label={busy ? 'Analysing the incident…' : 'Waiting for related alerts, then analysing…'} />
          </div>
        ) : (
          <>
            {ai.stale && (
              <div className="banner banner-warn" style={{ marginBottom: 12 }}>
                New alerts arrived after this analysis. Re-run for an updated view.
              </div>
            )}
            <div className="ai-section">
              <h3>Summary</h3>
              <p>{ai.summary}</p>
            </div>
            <div className="ai-section">
              <h3>Likely cause{ai.confidence && <span className="faint"> · {ai.confidence} confidence</span>}</h3>
              <p>{ai.likelyCause}</p>
            </div>
            <div className="ai-section">
              <h3>First steps</h3>
              <ol className="ai-steps">
                {ai.firstSteps?.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
            </div>
            {ai.error && (
              <p className="small muted" style={{ marginTop: 10 }}>
                AI was unavailable, so rules were used: {ai.error}
              </p>
            )}
            <div className="ai-footer">
              <span>
                {ai.source === 'ai' ? `${ai.model} · ${(ai.latencyMs / 1000).toFixed(1)}s` : 'Keyword rules'} · {formatDateTime(ai.generatedAt)}
              </span>
              <span className="spacer" />
              <span>Was this helpful?</span>
              <button
                type="button"
                className={`btn btn-sm ${ai.feedback === 'helpful' ? 'btn-success' : ''}`}
                aria-pressed={ai.feedback === 'helpful'}
                onClick={() => onFeedback(true)}
              >
                Yes
              </button>
              <button
                type="button"
                className={`btn btn-sm ${ai.feedback === 'not_helpful' ? 'btn-primary' : ''}`}
                aria-pressed={ai.feedback === 'not_helpful'}
                onClick={() => onFeedback(false)}
              >
                No
              </button>
            </div>
            <p className="small faint" style={{ marginTop: 8 }}>
              Suggestions can be wrong. Verify before acting.
            </p>
          </>
        )}
      </div>
    </section>
  );
}
