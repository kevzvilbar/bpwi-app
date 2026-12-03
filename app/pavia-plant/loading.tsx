export default function PaviaPlantLoading() {
  return (
    <div style={{ maxWidth: 1440, margin: '0 auto', padding: '12px 16px 40px', display: 'grid', gap: 12 }} aria-busy="true" aria-live="polite" aria-label="Loading Pavia Plant Cockpit">
      <div className="card" style={{ padding: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div style={{ display: 'grid', gap: 6 }}>
          <div className="skeleton" style={{ width: 280, height: 22 }} />
          <div className="skeleton" style={{ width: 340, height: 14 }} />
        </div>
        <div className="skeleton" style={{ width: 150, height: 34 }} />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 10 }}>
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="card" style={{ padding: 14 }}>
            <div className="skeleton" style={{ width: '65%', height: 14, marginBottom: 8 }} />
            <div className="skeleton" style={{ width: '50%', height: 24 }} />
          </div>
        ))}
      </div>

      <div className="card" style={{ padding: 14, display: 'grid', gap: 10 }}>
        <div className="skeleton" style={{ width: 240, height: 18 }} />
        <div className="skeleton" style={{ width: '100%', height: 180 }} />
      </div>
    </div>
  );
}
