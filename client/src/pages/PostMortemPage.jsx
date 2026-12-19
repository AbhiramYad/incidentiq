import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { postMortemApi } from '../api/endpoints';
import { ErrorBanner, FieldError, LoadingPage, SeverityBadge } from '../components/ui';
import { formatDateTime, formatMinutes, toDateInput } from '../utils/format';
import { validateActionItem } from '../utils/validation';

const toLines = (list) => (list ?? []).join('\n');
const fromLines = (text) =>
  text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

function toForm(pm) {
  return {
    summary: pm.summary ?? '',
    impact: pm.impact ?? '',
    rootCause: pm.rootCause ?? '',
    whatWentWell: toLines(pm.whatWentWell),
    whatWentWrong: toLines(pm.whatWentWrong),
  };
}

function Section({ id, label, hint, value, onChange, error, rows = 4, readOnly }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {hint && <span className="small faint">{hint}</span>}
      <textarea
        id={id}
        className={`textarea ${error ? 'invalid' : ''}`}
        rows={rows}
        value={value}
        onChange={onChange}
        readOnly={readOnly}
        aria-describedby={error ? `${id}-error` : undefined}
      />
      <FieldError id={`${id}-error`} message={error} />
    </div>
  );
}

function ActionItems({ number, items, onChange, readOnly }) {
  const [draft, setDraft] = useState({ title: '', owner: '', dueDate: '' });
  const [errors, setErrors] = useState({});
  const [error, setError] = useState(null);

  async function run(fn) {
    setError(null);
    try {
      onChange(await fn());
    } catch (err) {
      setError(err);
    }
  }

  async function add(e) {
    e.preventDefault();
    const found = validateActionItem(draft);
    setErrors(found);
    if (Object.keys(found).length) return;
    try {
      onChange(await postMortemApi.addItem(number, { title: draft.title.trim(), owner: draft.owner.trim(), dueDate: draft.dueDate }));
      setDraft({ title: '', owner: '', dueDate: '' });
    } catch (err) {
      setErrors(err.fieldErrors ?? {});
      setError(err);
    }
  }

  const open = items.filter((i) => !i.done).length;

  return (
    <section className="card" aria-labelledby="items-title">
      <div className="card-header">
        <h2 id="items-title">Action items</h2>
        <span className="hint">
          {open} open · {items.length - open} done
        </span>
      </div>
      <div className="card-body">
        <ErrorBanner error={error} />
        {items.length === 0 && <p className="muted">No action items yet.</p>}
        {items.map((item) => (
          <div key={item._id} className={`action-item ${item.done ? 'done' : ''}`}>
            <input
              type="checkbox"
              aria-label={`Mark "${item.title}" as ${item.done ? 'not done' : 'done'}`}
              checked={item.done}
              onChange={() => run(() => postMortemApi.updateItem(number, item._id, { done: !item.done }))}
            />
            <div>
              <div className="ai-title">{item.title}</div>
              <div className="small muted">
                {item.owner ? `Owner: ${item.owner}` : 'No owner'}
                {item.dueDate && ` · due ${toDateInput(item.dueDate)}`}
                {item.done && item.doneAt && ` · done ${formatDateTime(item.doneAt)}`}
              </div>
            </div>
            {!readOnly && (
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                aria-label={`Delete "${item.title}"`}
                onClick={() => run(() => postMortemApi.removeItem(number, item._id))}
              >
                Delete
              </button>
            )}
          </div>
        ))}

        <form className="add-item" onSubmit={add} noValidate>
          <div className="field">
            <input
              className={`input ${errors.title ? 'invalid' : ''}`}
              placeholder="New action item"
              aria-label="Action item title"
              value={draft.title}
              maxLength={200}
              onChange={(e) => setDraft({ ...draft, title: e.target.value })}
            />
            <FieldError message={errors.title} />
          </div>
          <input
            className="input"
            placeholder="Owner"
            aria-label="Owner"
            value={draft.owner}
            maxLength={60}
            onChange={(e) => setDraft({ ...draft, owner: e.target.value })}
          />
          <div className="field">
            <input
              className={`input ${errors.dueDate ? 'invalid' : ''}`}
              type="date"
              aria-label="Due date"
              value={draft.dueDate}
              onChange={(e) => setDraft({ ...draft, dueDate: e.target.value })}
            />
            <FieldError message={errors.dueDate} />
          </div>
          <button type="submit" className="btn">
            Add
          </button>
        </form>
      </div>
    </section>
  );
}

export default function PostMortemPage() {
  const { number } = useParams();
  const [data, setData] = useState(null);
  const [form, setForm] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [saveError, setSaveError] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  const [busy, setBusy] = useState(null);
  const [savedAt, setSavedAt] = useState(null);
  const [downloading, setDownloading] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await postMortemApi.get(number);
      setData(res);
      setForm(toForm(res.postMortem));
      setDirty(false);
    } catch (err) {
      setLoadError(err);
    }
  }, [number]);

  useEffect(() => {
    load();
  }, [load]);

  if (loadError) {
    return (
      <div className="card card-body stack">
        <ErrorBanner error={loadError} />
        <Link to={`/incidents/${number}`}>← Back to the incident</Link>
      </div>
    );
  }
  if (!data || !form) return <LoadingPage />;

  const { postMortem: pm, incident } = data;
  const published = pm.status === 'published';
  const facts = pm.facts ?? {};

  const update = (field) => (e) => {
    setForm((f) => ({ ...f, [field]: e.target.value }));
    setFieldErrors((errs) => ({ ...errs, [field]: undefined }));
    setDirty(true);
  };

  /** Downloads the last saved version as a .md file. */
  async function downloadMarkdown() {
    setDownloading(true);
    setSaveError(null);
    try {
      const { blob, filename } = await postMortemApi.exportMarkdown(number);
      const href = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = href;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(href);
    } catch (err) {
      setSaveError(err);
    } finally {
      setDownloading(false);
    }
  }

  async function save(status) {
    setBusy(status ?? 'save');
    setSaveError(null);
    try {
      const body = {
        summary: form.summary,
        impact: form.impact,
        rootCause: form.rootCause,
        whatWentWell: fromLines(form.whatWentWell),
        whatWentWrong: fromLines(form.whatWentWrong),
        ...(status && { status }),
      };
      const saved = await postMortemApi.update(number, body);
      setData((d) => ({ ...d, postMortem: saved }));
      setForm(toForm(saved));
      setDirty(false);
      setSavedAt(new Date());
      setFieldErrors({});
    } catch (err) {
      setFieldErrors(err.fieldErrors ?? {});
      setSaveError(err);
    } finally {
      setBusy(null);
    }
  }

  async function regenerate() {
    if (!window.confirm('Replace the current text with a fresh draft? Completed action items are kept.')) return;
    setBusy('regenerate');
    setSaveError(null);
    try {
      const res = await postMortemApi.generate(number, true);
      setData((d) => ({ ...d, postMortem: res.data }));
      setForm(toForm(res.data));
      setDirty(false);
    } catch (err) {
      setSaveError(err);
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <p className="small" style={{ marginBottom: 10 }}>
        <Link to={`/incidents/${number}`}>← {incident.key}</Link>
      </p>
      <div className="page-header">
        <div>
          <div className="row-wrap" style={{ marginBottom: 6 }}>
            <span className="incident-key">{incident.key}</span>
            <SeverityBadge severity={incident.severity} />
            <span className={`badge ${published ? 'st-resolved' : 'sev-info'}`}>{published ? 'Published' : 'Draft'}</span>
            <span className={`badge ${pm.generatedBy === 'ai' ? 'tag-ai' : 'tag-rules'}`}>
              {pm.generatedBy === 'ai' ? `AI draft · ${pm.model}` : 'Template draft'}
            </span>
          </div>
          <h1>Post-mortem: {incident.title}</h1>
          <p>Blameless review. {published ? `Published ${formatDateTime(pm.publishedAt)}.` : 'Review and edit the draft, then publish.'}</p>
        </div>
        <div className="row">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={downloadMarkdown}
            disabled={downloading}
            title={dirty ? 'Downloads the last saved version' : 'Download as a Markdown file'}
          >
            {downloading ? 'Preparing…' : 'Download .md'}
          </button>
          {!published && (
            <button type="button" className="btn" onClick={regenerate} disabled={Boolean(busy)}>
              {busy === 'regenerate' ? 'Regenerating…' : 'Regenerate'}
            </button>
          )}
          {!published && (
            <button type="button" className="btn" onClick={() => save()} disabled={Boolean(busy) || !dirty}>
              {busy === 'save' ? 'Saving…' : 'Save draft'}
            </button>
          )}
          {published ? (
            <button type="button" className="btn" onClick={() => save('draft')} disabled={Boolean(busy)}>
              Back to draft
            </button>
          ) : (
            <button type="button" className="btn btn-success" onClick={() => save('published')} disabled={Boolean(busy)}>
              {busy === 'published' ? 'Publishing…' : 'Publish'}
            </button>
          )}
        </div>
      </div>

      <div className="stack">
        <ErrorBanner error={saveError} />
        {dirty && <div className="banner banner-warn">You have unsaved changes.</div>}
        {savedAt && !dirty && !saveError && <div className="banner banner-ok">Saved at {savedAt.toLocaleTimeString()}.</div>}

        <section className="card card-body" aria-label="Incident facts">
          <div className="facts">
            <div>
              <span>Started</span>
              <strong>{formatDateTime(facts.startedAt)}</strong>
            </div>
            <div>
              <span>Time to acknowledge</span>
              <strong>{formatMinutes(facts.timeToAcknowledgeMin)}</strong>
            </div>
            <div>
              <span>Time to resolve</span>
              <strong>{formatMinutes(facts.timeToResolveMin)}</strong>
            </div>
            <div>
              <span>Alerts</span>
              <strong>
                {facts.alertCount} unique / {facts.eventCount} sent
              </strong>
            </div>
            <div>
              <span>Services</span>
              <strong>{facts.services?.join(', ')}</strong>
            </div>
          </div>
          <p className="small faint" style={{ marginTop: 10 }}>
            Facts are computed from the incident record, never written by the AI.
          </p>
        </section>

        <section className="card card-body stack">
          <Section id="summary" label="Summary" value={form.summary} onChange={update('summary')} error={fieldErrors.summary} readOnly={published} />
          <Section id="impact" label="Impact" rows={3} value={form.impact} onChange={update('impact')} error={fieldErrors.impact} readOnly={published} />
          <Section id="rootCause" label="Root cause" rows={3} value={form.rootCause} onChange={update('rootCause')} error={fieldErrors.rootCause} readOnly={published} />
          <div className="dash-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
            <Section
              id="whatWentWell"
              label="What went well"
              hint="One point per line"
              value={form.whatWentWell}
              onChange={update('whatWentWell')}
              error={fieldErrors.whatWentWell}
              readOnly={published}
            />
            <Section
              id="whatWentWrong"
              label="What went wrong"
              hint="One point per line"
              value={form.whatWentWrong}
              onChange={update('whatWentWrong')}
              error={fieldErrors.whatWentWrong}
              readOnly={published}
            />
          </div>
        </section>

        <ActionItems
          number={number}
          items={pm.actionItems}
          readOnly={false}
          onChange={(saved) => setData((d) => ({ ...d, postMortem: { ...d.postMortem, actionItems: saved.actionItems } }))}
        />
      </div>
    </>
  );
}
