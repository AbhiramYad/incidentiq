import { useState } from 'react';
import { formatTime, formatDateTime } from '../utils/format';
import { FieldError } from './ui';

export default function Timeline({ entries, onAddNote }) {
  const [note, setNote] = useState('');
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  async function submit(e) {
    e.preventDefault();
    if (!note.trim()) {
      setError('Write something first');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onAddNote(note.trim());
      setNote('');
    } catch (err) {
      setError(err.fieldErrors?.message ?? err.message);
    } finally {
      setSaving(false);
    }
  }

  const newestFirst = [...entries].reverse();

  return (
    <section className="card" aria-labelledby="timeline-title">
      <div className="card-header">
        <h2 id="timeline-title">Timeline</h2>
        <span className="hint">{entries.length} events</span>
      </div>
      <div className="card-body">
        <form onSubmit={submit} className="stack" style={{ gap: 8, marginBottom: 16 }}>
          <label htmlFor="note" className="small" style={{ fontWeight: 600 }}>
            Add a note
          </label>
          <textarea
            id="note"
            className={`textarea ${error ? 'invalid' : ''}`}
            rows={2}
            maxLength={1000}
            placeholder="What did you check or change?"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            aria-describedby={error ? 'note-error' : undefined}
          />
          <FieldError id="note-error" message={error} />
          <button type="submit" className="btn btn-sm" disabled={saving} style={{ alignSelf: 'flex-end' }}>
            {saving ? 'Saving…' : 'Add note'}
          </button>
        </form>
        <ol className="timeline">
          {newestFirst.map((entry) => (
            <li key={entry._id} className={`tl-${entry.type}`}>
              <div className="tl-time" title={formatDateTime(entry.at)}>
                {formatTime(entry.at)}
                {entry.byName && ` · ${entry.byName}`}
              </div>
              <div className="tl-msg">{entry.message}</div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
