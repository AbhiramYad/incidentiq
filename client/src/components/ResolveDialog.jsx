import { useEffect, useRef, useState } from 'react';
import { validateResolution } from '../utils/validation';
import { FieldError } from './ui';

export default function ResolveDialog({ incidentKey, allAlertsCleared, onConfirm, onClose }) {
  const [note, setNote] = useState('');
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const textareaRef = useRef(null);

  useEffect(() => {
    textareaRef.current?.focus();
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function submit(e) {
    e.preventDefault();
    const problem = validateResolution(note);
    if (problem) {
      setError(problem);
      return;
    }
    setSaving(true);
    try {
      await onConfirm(note.trim());
    } catch (err) {
      setError(err.fieldErrors?.resolutionNote ?? err.message);
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="card modal card-body" role="dialog" aria-modal="true" aria-labelledby="resolve-title" onSubmit={submit}>
        <h2 id="resolve-title">Resolve {incidentKey}</h2>
        {!allAlertsCleared && (
          <div className="banner banner-warn" style={{ marginTop: 12 }}>
            Some alerts are still firing. Resolving will close them too.
          </div>
        )}
        <div className="field" style={{ marginTop: 12 }}>
          <label htmlFor="resolution">How was it resolved?</label>
          <textarea
            id="resolution"
            ref={textareaRef}
            className={`textarea ${error ? 'invalid' : ''}`}
            maxLength={1000}
            placeholder="e.g. Killed the long-running report query and added a statement timeout"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            aria-describedby={error ? 'resolution-error' : 'resolution-help'}
          />
          {error ? (
            <FieldError id="resolution-error" message={error} />
          ) : (
            <span id="resolution-help" className="small faint">
              This note feeds the post-mortem.
            </span>
          )}
        </div>
        <div className="modal-actions">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-success" disabled={saving}>
            {saving ? 'Resolving…' : 'Resolve incident'}
          </button>
        </div>
      </form>
    </div>
  );
}
