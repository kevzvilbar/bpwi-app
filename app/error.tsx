'use client';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div style={{ padding: 24, maxWidth: 520, margin: '40px auto' }}>
      <div
        role="alert"
        className="card"
        style={{
          border: '1px solid var(--danger)',
          padding: 20,
          display: 'grid',
          gap: 10,
        }}
      >
        <h2 style={{ margin: 0, fontSize: 17, color: 'var(--danger)' }}>Unable to load this page</h2>
        <p className="u-607090a">
          We couldn&apos;t load the latest schedule data right now. Please check your connection and try again.
        </p>
        {error.message && (
          <details className="u-94a5240">
            <summary style={{ cursor: 'pointer' }}>Technical details</summary>
            <div className="u-margin-top-4px">{error.message}</div>
          </details>
        )}
        <div className="u-180d237">
          <button className="btn btn-primary" onClick={reset}>
            Try again
          </button>
          <button className="btn" type="button" onClick={() => window.location.reload()}>
            Reload app
          </button>
        </div>
      </div>
    </div>
  );
}
