'use client';

import { useEffect, useState } from 'react';
import { tankBalances, tankLabel } from '@/lib/field-registers-api';
import { formatManila } from '@/lib/date';

export default function TankLevels({ units, onUse }: {
  units: { id: string; control_no: string }[];
  onUse?: (value: string, unit: 'L' | '%') => void;
}) {
  const [records,setRecords] = useState<Awaited<ReturnType<typeof tankBalances>>>();
  const [error,setError] = useState('');
  const [refresh,setRefresh] = useState(0);
  useEffect(() => {
    let active = true;
    void tankBalances().then(data => {
      if (active) { setRecords(data); setError(''); }
    }).catch(e => { if (active) setError(e.message); });
    return () => { active=false; };
  },[refresh]);

  return <div className="field-subpanel stack-xs">
    <div className="row-between-wrap">
      <strong>Onboard fuel</strong>
      <button className="btn btn-sm" type="button" onClick={() => setRefresh(x => x+1)}>Refresh</button>
    </div>
    {error ? <small role="alert">{error}</small> : !records ? <small>Checking levels…</small> : units.map(g => {
      const tank = records.find(t => t.genset_id === g.id);
      const usable = tank && tank.closing != null && tank.unit && (tank.unit==='L' || !tank.additions_l);
      return <div key={g.id} className="row-between-wrap">
        <span>{g.control_no} <b>{tank ? tankLabel(tank) : 'No measurement'}</b>
          {tank?.measured_at && <small> · Last measured {formatManila(tank.measured_at)}</small>}
        </span>
        {onUse && usable && <button type="button" className="btn btn-sm"
          onClick={() => onUse(String(Number((Number(tank.closing)+tank.additions_l).toFixed(3))),tank.unit!)}>
          Use as initial
        </button>}
      </div>;
    })}
    <small>Refills move fuel into the tank. Record each refill separately. Confirm the gauge before using a previous balance.</small>
  </div>;
}
