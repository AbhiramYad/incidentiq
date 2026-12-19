import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { useAuth } from '../context/AuthContext';
import { validateLogin, validateRegister } from '../utils/validation';
import { ErrorBanner, FieldError } from '../components/ui';
import Logo from '../components/Logo';

function TextField({ id, label, error, ...props }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        className={`input ${error ? 'invalid' : ''}`}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : undefined}
        {...props}
      />
      <FieldError id={`${id}-error`} message={error} />
    </div>
  );
}

export default function AuthPage({ mode }) {
  const isRegister = mode === 'register';
  const { status, login, register } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  if (status === 'authenticated') return <Navigate to={location.state?.from ?? '/'} replace />;

  const update = (field) => (e) => {
    setForm((f) => ({ ...f, [field]: e.target.value }));
    setErrors((errs) => ({ ...errs, [field]: undefined }));
  };

  async function submit(e) {
    e.preventDefault();
    setFormError(null);
    const found = isRegister ? validateRegister(form) : validateLogin(form);
    setErrors(found);
    if (Object.keys(found).length) return;

    setSubmitting(true);
    try {
      if (isRegister) await register({ name: form.name.trim(), email: form.email.trim(), password: form.password });
      else await login({ email: form.email.trim(), password: form.password });
      navigate(location.state?.from ?? '/', { replace: true });
    } catch (err) {
      setErrors(err.fieldErrors ?? {});
      setFormError(err);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="auth-wrap">
      <div className="card auth-card">
        <div className="brand">
          <Logo /> IncidentIQ
        </div>
        <h1>{isRegister ? 'Create your account' : 'Sign in'}</h1>
        <p className="muted" style={{ marginTop: 4 }}>
          AI-assisted incident triage for on-call engineers.
        </p>
        <form onSubmit={submit} noValidate>
          <ErrorBanner error={formError} />
          {isRegister && (
            <TextField id="name" label="Name" autoComplete="name" value={form.name} onChange={update('name')} error={errors.name} />
          )}
          <TextField
            id="email"
            label="Email"
            type="email"
            autoComplete="email"
            value={form.email}
            onChange={update('email')}
            error={errors.email}
          />
          <TextField
            id="password"
            label="Password"
            type="password"
            autoComplete={isRegister ? 'new-password' : 'current-password'}
            value={form.password}
            onChange={update('password')}
            error={errors.password}
          />
          <button type="submit" className="btn btn-primary btn-block" disabled={submitting}>
            {submitting ? 'Please wait…' : isRegister ? 'Create account' : 'Sign in'}
          </button>
        </form>
        <p className="auth-foot">
          {isRegister ? (
            <>
              Already have an account? <Link to="/login">Sign in</Link>
            </>
          ) : (
            <>
              New here? <Link to="/register">Create an account</Link>
            </>
          )}
        </p>
        {!isRegister && (
          <div className="demo-hint">
            Demo data: run <code>npm run seed</code> in <code>server/</code>, then sign in as <code>demo@incidentiq.dev</code> /{' '}
            <code>DemoPass123</code>.
          </div>
        )}
      </div>
    </div>
  );
}
