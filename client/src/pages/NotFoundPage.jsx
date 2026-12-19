import { Link } from 'react-router';

export default function NotFoundPage() {
  return (
    <div className="card card-body">
      <h1>Page not found</h1>
      <p className="muted" style={{ marginTop: 8 }}>
        <Link to="/">Go to the incident queue</Link>
      </p>
    </div>
  );
}
