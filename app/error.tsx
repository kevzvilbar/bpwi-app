'use client';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="x-a67910">
      <div
        role="alert"
        className="card x-2772fd"
      >
        <h2 className="x-578521">Unable to load this page</h2>
        <p className="u-607090a">
          We couldn&apos;t load the latest schedule data right now. Please check your connection and try again.
        </p>
        {error.message && (
          <details className="u-94a5240">
            <summary className="x-8410c9">Technical details</summary>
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
