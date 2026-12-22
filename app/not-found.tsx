import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="x-96e5e7">
      <div className="card x-afa877">
        <div className="x-d4fd71">
          404 · Page not found
        </div>
        <h1 className="page-title x-4ef9d2">
          We couldn&apos;t find that page
        </h1>
        <p className="u-5498348">
          The link may have moved or been mistyped. Jump back to the monthly roster or open your daily tasks.
        </p>
        <div className="u-2860d41">
          <Link href="/" className="btn btn-primary x-bc605c">
            Back to Schedule
          </Link>
          <Link href="/field" className="btn x-bc605c">
            Open Tasks
          </Link>
        </div>
      </div>
    </div>
  );
}
