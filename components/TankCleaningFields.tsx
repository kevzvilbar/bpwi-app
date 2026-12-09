'use client';

import {
  computeTankDowntime,
  evaluateTankWaterQuality,
  type TankCapacityUnit,
  type TankCleaningCondition,
  type TankCleaningFormDetails,
  type TankCleaningType,
  type WaterQualityVerdict,
} from '@/lib/tank-cleaning-types';
import {
  normalizePulloutDateYMD,
  normalizePulloutTimeHHMM,
} from '@/lib/well-pullout-types';
import {
  CHLORINE_REAGENT_LOCK_HINT,
  hasReagentUsed,
  MAX_REAGENT_SACHETS_PER_LOG,
} from '@/lib/chlorine-reagent';

interface TankCleaningFieldsProps {
  value: TankCleaningFormDetails;
  onChange: (next: TankCleaningFormDetails) => void;
  activityDate?: string;
  leadOpName?: string;
}

const SECTION_STYLE: React.CSSProperties = {
  padding: 10,
  display: 'grid',
  gap: 8,
  background: 'var(--surface)',
  borderColor: 'var(--border-light)',
};

const LABEL_STYLE: React.CSSProperties = {
  display: 'grid',
  gap: 3,
  fontSize: 11.5,
  color: 'var(--text-secondary)',
};

const GRID_STYLE: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
  gap: 8,
  alignItems: 'end',
};

const CONDITIONS: readonly TankCleaningCondition[] = ['Good', 'Fair', 'Needs Repair', 'N/A'];
const TANK_TYPES: readonly Exclude<TankCleaningType, ''>[] = [
  'Ground Reservoir',
  'Overhead / Elevated Tank',
  'Cistern',
  'Clearwell / Filter Tank',
  'Pressure Tank',
  'Other',
];
const CAPACITY_UNITS: readonly TankCapacityUnit[] = ['m³', 'Gallons', 'Liters'];

function verdictBadgeStyle(v: WaterQualityVerdict): React.CSSProperties {
  if (v === 'PASS') {
    return {
      padding: '2px 7px',
      borderRadius: 999,
      fontSize: 10.5,
      fontWeight: 700,
      background: 'var(--ok-bg)',
      color: 'var(--ok-fg)',
      border: '1px solid var(--ok-border)',
    };
  }
  if (v === 'FAIL') {
    return {
      padding: '2px 7px',
      borderRadius: 999,
      fontSize: 10.5,
      fontWeight: 700,
      background: 'var(--danger-bg, rgba(220,38,38,0.12))',
      color: 'var(--danger)',
      border: '1px solid var(--danger)',
    };
  }
  return {
    padding: '2px 7px',
    borderRadius: 999,
    fontSize: 10.5,
    fontWeight: 600,
    background: 'var(--surface-muted)',
    color: 'var(--text-muted)',
    border: '1px solid var(--border-light)',
  };
}

export default function TankCleaningFields({
  value,
  onChange,
  activityDate = '',
  leadOpName = '',
}: TankCleaningFieldsProps) {
  const defaultStartYmd = normalizePulloutDateYMD(value.dateStarted, activityDate);
  const defaultEndYmd = normalizePulloutDateYMD(value.dateFinished, defaultStartYmd);
  const evalRes = evaluateTankWaterQuality(value);

  const patch = (updates: Partial<TankCleaningFormDetails>) => {
    const next: TankCleaningFormDetails = { ...value, ...updates };
      if (
        'dateStarted' in updates ||
        'timeStarted' in updates ||
        'dateFinished' in updates ||
        'timeFinished' in updates
      ) {
        next.totalDowntime = computeTankDowntime(
          next.dateStarted,
          next.timeStarted,
          next.dateFinished,
          next.timeFinished,
          activityDate,
        );
      }
    onChange(next);
  };

  const inspectionItems: ReadonlyArray<{
    title: string;
    condKey: 'condWallsFloor' | 'condRoofHatch' | 'condVentsScreen' | 'condValves' | 'condLadderGauge';
    remKey: 'remWallsFloor' | 'remRoofHatch' | 'remVentsScreen' | 'remValves' | 'remLadderGauge';
    placeholder: string;
  }> = [
    { title: 'Interior Walls & Floor', condKey: 'condWallsFloor', remKey: 'remWallsFloor', placeholder: 'e.g. Minor sediment removed; no structural cracks.' },
    { title: 'Roof, Ceiling & Manhole Hatch', condKey: 'condRoofHatch', remKey: 'remRoofHatch', placeholder: 'e.g. Gasket intact; cover lockable & watertight.' },
    { title: 'Air Vents & Overflow Screen', condKey: 'condVentsScreen', remKey: 'remVentsScreen', placeholder: 'e.g. Mesh screen intact & free of obstructions.' },
    { title: 'Inlet, Outlet & Drain Valves', condKey: 'condValves', remKey: 'remValves', placeholder: 'e.g. Valves operated smoothly; no leaks.' },
    { title: 'Access Ladder & Level Gauge', condKey: 'condLadderGauge', remKey: 'remLadderGauge', placeholder: 'e.g. Rungs secure; level indicator functional.' },
  ];

  return (
    <div style={{ display: 'grid', gap: 10 }}>
      {/* Header / Tank Metadata & Timeline */}
      <div className="card" style={{ ...SECTION_STYLE, borderColor: 'var(--accent)' }}>
        <strong style={{ fontSize: 12.5, color: 'var(--text)' }}>
          Tank Cleaning &amp; Sanitation Details
        </strong>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8, alignItems: 'end' }}>
          <label style={LABEL_STYLE}>
            Tank Type
            <select
              className="input"
              value={value.tankType}
              onChange={(e) => patch({ tankType: e.target.value as TankCleaningType })}
            >
              <option value="">-- Select Tank Type --</option>
              {TANK_TYPES.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </label>
          <div style={LABEL_STYLE}>
            <span>Tank Capacity</span>
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 86px', gap: 6, alignItems: 'end' }}>
              <input
                className="input"
                value={value.tankCapacity}
                placeholder="e.g. 100"
                onChange={(e) => patch({ tankCapacity: e.target.value })}
              />
              <select
                className="input"
                value={value.tankCapacityUnit}
                onChange={(e) => patch({ tankCapacityUnit: e.target.value as TankCapacityUnit })}
              >
                {CAPACITY_UNITS.map((u) => (
                  <option key={u} value={u}>{u}</option>
                ))}
              </select>
            </div>
          </div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 8, alignItems: 'end' }}>
          <div className="grid-2" style={{ gap: 8, alignItems: 'end' }}>
            <label style={LABEL_STYLE}>
              Date Started
              <input
                className="input"
                type="date"
                value={defaultStartYmd}
                onChange={(e) => patch({ dateStarted: e.target.value })}
              />
            </label>
            <label style={LABEL_STYLE}>
              Time Started
              <input
                className="input"
                type="time"
                value={normalizePulloutTimeHHMM(value.timeStarted)}
                onChange={(e) => patch({ timeStarted: e.target.value })}
              />
            </label>
          </div>
          <div className="grid-2" style={{ gap: 8, alignItems: 'end' }}>
            <label style={LABEL_STYLE}>
              Date Finished
              <input
                className="input"
                type="date"
                value={defaultEndYmd}
                onChange={(e) => patch({ dateFinished: e.target.value })}
              />
            </label>
            <label style={LABEL_STYLE}>
              Time Finished
              <input
                className="input"
                type="time"
                value={normalizePulloutTimeHHMM(value.timeFinished)}
                onChange={(e) => patch({ timeFinished: e.target.value })}
              />
            </label>
          </div>
        </div>
        <div style={{ ...LABEL_STYLE, maxWidth: 320 }}>
          <span>Total Downtime (auto-computed)</span>
          <div
            className="input"
            style={{
              background: 'var(--surface-muted)',
              color: 'var(--text-secondary)',
              fontSize: 12,
              display: 'flex',
              alignItems: 'center',
            }}
          >
            {value.totalDowntime ||
              computeTankDowntime(
                value.dateStarted,
                value.timeStarted,
                value.dateFinished,
                value.timeFinished,
                activityDate,
              ) ||
              'Auto-computed from start & finish'}
          </div>
        </div>
      </div>

      {/* Section 2: Scope of Work */}
      <div className="card" style={SECTION_STYLE}>
        <strong style={{ fontSize: 12, color: 'var(--text)' }}>
          2. Scope of Work &amp; Execution Summary
        </strong>
        <div style={{ display: 'grid', gap: 6, fontSize: 12, color: 'var(--text)' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={value.scopeSystemIsolation}
                onChange={(e) => patch({ scopeSystemIsolation: e.target.checked })}
              />
              <span>System Isolation</span>
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', color: 'var(--text-secondary)' }}>
              <input
                type="checkbox"
                checked={value.scopeBypassEngaged}
                onChange={(e) => patch({ scopeBypassEngaged: e.target.checked })}
              />
              <span>Bypass Line Engaged</span>
            </label>
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={value.scopeDrainingSludge}
              onChange={(e) => patch({ scopeDrainingSludge: e.target.checked })}
            />
            <span>Draining &amp; Sludge Removal</span>
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={value.scopeSurfaceScrubbing}
              onChange={(e) => patch({ scopeSurfaceScrubbing: e.target.checked })}
            />
            <span>Surface Scrubbing &amp; Pressure Washing</span>
          </label>
          <div style={{ display: 'grid', gap: 6 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={value.scopeDisinfection}
                onChange={(e) => patch({ scopeDisinfection: e.target.checked })}
              />
              <span>Disinfection &amp; Sanitization</span>
            </label>
            {value.scopeDisinfection && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8, paddingLeft: 12, alignItems: 'end' }}>
                <label style={LABEL_STYLE}>
                  Contact Time
                  <input
                    className="input"
                    value={value.disinfectionContactTime}
                    placeholder="30 mins"
                    onChange={(e) => patch({ disinfectionContactTime: e.target.value })}
                  />
                </label>
                <div style={LABEL_STYLE}>
                  <span>Chlorine Concentration</span>
                  <div className="input" style={{ background: 'var(--surface-muted)', color: 'var(--text-secondary)', fontSize: 11.5, display: 'flex', alignItems: 'center' }}>
                    {value.chlorineDisinfection ? `${value.chlorineDisinfection} ppm (from Sec. 3)` : 'Set in Sec. 3 Free Cl₂ Disinfect'}
                  </div>
                </div>
              </div>
            )}
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={value.scopeFlushingRefilling}
              onChange={(e) => patch({ scopeFlushingRefilling: e.target.checked })}
            />
            <span>Flushing &amp; Potable Water Refilling</span>
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={value.scopeCommissioning}
              onChange={(e) => patch({ scopeCommissioning: e.target.checked })}
            />
            <span>Commissioning &amp; Water Quality Verification</span>
          </label>
        </div>
      </div>

      {/* Section 3: Water Quality & Disinfection Log */}
      <div className="card" style={SECTION_STYLE}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
          <strong style={{ fontSize: 12, color: 'var(--text)' }}>
            3. Water Quality &amp; Disinfection Log (PNSDW Verification)
          </strong>
          <span
            style={{
              fontSize: 11,
              fontWeight: 700,
              color: evalRes.overall === 'CLEARED' ? 'var(--ok-fg)' : evalRes.overall === 'HOLD' ? 'var(--danger)' : 'var(--text-muted)',
            }}
          >
            Status: {evalRes.overall === 'CLEARED' ? 'CLEARED FOR SERVICE' : evalRes.overall === 'HOLD' ? 'HOLD — REVIEW POST-CLEANING' : 'PENDING READINGS'}
          </span>
        </div>

        <div style={{ display: 'grid', gap: 8 }}>
          <div style={{ padding: 8, borderRadius: 8, border: '1px solid var(--border-light)', background: 'var(--surface-muted)', display: 'grid', gap: 6, fontSize: 11 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <strong style={{ color: 'var(--text)', fontSize: 12 }}>Free Cl₂ (0.30–1.50 mg/L / ppm)</strong>
              <span style={verdictBadgeStyle(evalRes.chlorine)}>{evalRes.chlorine}</span>
            </div>
            <div className="form-grid-sm">
              <label className="stack-xs text-secondary-xs">
                Cl₂ DPD Reagents Used (pcs)
                <input
                  className="input"
                  type="number"
                  inputMode="numeric"
                  min="0"
                  max={MAX_REAGENT_SACHETS_PER_LOG}
                  step="1"
                  placeholder="0"
                  aria-label="Cl₂ DPD Reagents Used (pcs)"
                  value={value.chlorineReagentSachets}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    const unlocked = hasReagentUsed(nextVal);
                    patch({
                      chlorineReagentSachets: nextVal,
                      ...(unlocked ? {} : { chlorinePre: '', chlorinePost: '' }),
                    });
                  }}
                />
              </label>
              <div className="text-secondary-xs">
                {hasReagentUsed(value.chlorineReagentSachets)
                  ? `Pre & Post Free Cl₂ unlocked — will deduct ${value.chlorineReagentSachets.trim()} pc(s) from Chlorine DPD Reagent inventory.`
                  : CHLORINE_REAGENT_LOCK_HINT}
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6 }}>
              <input
                className="input"
                type="number"
                min="0"
                step="0.01"
                disabled={!hasReagentUsed(value.chlorineReagentSachets)}
                placeholder={hasReagentUsed(value.chlorineReagentSachets) ? 'Pre (mg/L)' : 'Pre (use DPD first)'}
                aria-label="Free Cl₂ Pre (mg/L)"
                value={hasReagentUsed(value.chlorineReagentSachets) ? value.chlorinePre : ''}
                onChange={(e) => patch({ chlorinePre: e.target.value })}
              />
              <input
                className="input"
                placeholder="Disinfect target (ppm)"
                aria-label="Free Cl₂ Disinfection Target (ppm)"
                value={value.chlorineDisinfection}
                onChange={(e) => patch({ chlorineDisinfection: e.target.value })}
              />
              <input
                className="input"
                type="number"
                min="0"
                step="0.01"
                disabled={!hasReagentUsed(value.chlorineReagentSachets)}
                placeholder={hasReagentUsed(value.chlorineReagentSachets) ? 'Post (mg/L)' : 'Post (use DPD first)'}
                aria-label="Free Cl₂ Post (mg/L)"
                value={hasReagentUsed(value.chlorineReagentSachets) ? value.chlorinePost : ''}
                onChange={(e) => patch({ chlorinePost: e.target.value })}
              />
            </div>
          </div>

          <div style={{ padding: 8, borderRadius: 8, border: '1px solid var(--border-light)', background: 'var(--surface-muted)', display: 'grid', gap: 6, fontSize: 11 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
              <strong style={{ color: 'var(--text)', fontSize: 12 }}>Turbidity (≤ 5.0 NTU)</strong>
              <span style={verdictBadgeStyle(evalRes.turbidity)}>{evalRes.turbidity}</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6, alignItems: 'center' }}>
              <input className="input" placeholder="Pre" value={value.turbidityPre} onChange={(e) => patch({ turbidityPre: e.target.value })} />
              <span style={{ textAlign: 'center', color: 'var(--text-muted)' }}>N/A</span>
              <input className="input" placeholder="Post (e.g. 0.4)" value={value.turbidityPost} onChange={(e) => patch({ turbidityPost: e.target.value })} />
            </div>
          </div>

          <div style={{ padding: 8, borderRadius: 8, border: '1px solid var(--border-light)', background: 'var(--surface-muted)', display: 'grid', gap: 6, fontSize: 11 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
              <strong style={{ color: 'var(--text)', fontSize: 12 }}>pH Level (6.5–8.5)</strong>
              <span style={verdictBadgeStyle(evalRes.ph)}>{evalRes.ph}</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6 }}>
              <input className="input" placeholder="Pre" value={value.phPre} onChange={(e) => patch({ phPre: e.target.value })} />
              <input className="input" placeholder="Disinfect" value={value.phDisinfection} onChange={(e) => patch({ phDisinfection: e.target.value })} />
              <input className="input" placeholder="Post (e.g. 7.2)" value={value.phPost} onChange={(e) => patch({ phPost: e.target.value })} />
            </div>
          </div>

          <div style={{ padding: 8, borderRadius: 8, border: '1px solid var(--border-light)', background: 'var(--surface-muted)', display: 'grid', gap: 6, fontSize: 11 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
              <strong style={{ color: 'var(--text)', fontSize: 12 }}>Odor &amp; Appearance</strong>
              <span style={verdictBadgeStyle(evalRes.odor)}>{evalRes.odor}</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6, alignItems: 'center' }}>
              <input className="input" placeholder="Pre (e.g. Silt)" value={value.odorPre} onChange={(e) => patch({ odorPre: e.target.value })} />
              <span style={{ textAlign: 'center', color: 'var(--text-muted)' }}>N/A</span>
              <input className="input" placeholder="Post (Clear / Odorless)" value={value.odorPost} onChange={(e) => patch({ odorPost: e.target.value })} />
            </div>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8, paddingTop: 4, alignItems: 'end' }}>
          <label style={LABEL_STYLE}>
            Disinfectant Used
            <input
              className="input"
              list="tank-disinfectants-list"
              value={value.disinfectantUsed}
              placeholder="Sodium Hypochlorite 12.5%"
              onChange={(e) => patch({ disinfectantUsed: e.target.value })}
            />
            <datalist id="tank-disinfectants-list">
              <option value="Sodium Hypochlorite 12.5%" />
              <option value="Calcium Hypochlorite 70%" />
            </datalist>
          </label>
          <label style={LABEL_STYLE}>
            Total Quantity Used
            <input
              className="input"
              value={value.disinfectantQuantity}
              placeholder="e.g. 12 Liters / 5 kg"
              onChange={(e) => patch({ disinfectantQuantity: e.target.value })}
            />
          </label>
        </div>
      </div>

      {/* Section 4: Physical Inspection & Conclusion */}
      <div className="card" style={SECTION_STYLE}>
        <strong style={{ fontSize: 12, color: 'var(--text)' }}>
          4. Physical Inspection &amp; Observations
        </strong>
        <div style={{ display: 'grid', gap: 8 }}>
          {inspectionItems.map((item) => (
            <div
              key={item.condKey}
              style={{
                padding: 8,
                borderRadius: 8,
                border: '1px solid var(--border-light)',
                background: 'var(--surface-muted)',
                display: 'flex',
                flexWrap: 'wrap',
                gap: 8,
                alignItems: 'center',
                fontSize: 11.5,
              }}
            >
              <span style={{ fontWeight: 600, color: 'var(--text)', flex: '1 1 170px', minWidth: 0 }}>{item.title}</span>
              <select
                className="input"
                style={{ flex: '0 1 140px', minWidth: 120 }}
                value={value[item.condKey]}
                onChange={(e) => patch({ [item.condKey]: e.target.value as TankCleaningCondition })}
              >
                {CONDITIONS.map((c) => (
                  <option key={c} value={c}>{c || '—'}</option>
                ))}
              </select>
              <input
                className="input"
                style={{ flex: '2 1 220px', minWidth: 0 }}
                value={value[item.remKey]}
                placeholder={item.placeholder}
                onChange={(e) => patch({ [item.remKey]: e.target.value })}
              />
            </div>
          ))}
        </div>
        <label style={LABEL_STYLE}>
          Conclusion &amp; Recommendations (also saved as Field Notes)
          <textarea
            className="input"
            rows={2}
            value={value.conclusionRecommendations}
            placeholder="Tank cleaned and sanitized successfully; facility restored to sanitary operational condition."
            onChange={(e) => patch({ conclusionRecommendations: e.target.value })}
          />
        </label>
        <label style={{ ...LABEL_STYLE, maxWidth: 240 }}>
          Next Scheduled Cleaning Date
          <input
            className="input"
            type="date"
            value={value.nextScheduledCleaningDate}
            onChange={(e) => patch({ nextScheduledCleaningDate: e.target.value })}
          />
        </label>
      </div>

      {/* Section 6 & 7: Photo Documentation Captions & Signatories */}
      <div className="card" style={SECTION_STYLE}>
        <strong style={{ fontSize: 12, color: 'var(--text)' }}>
          6. Photo Captions &amp; 7. Sign-Off Details
        </strong>
        <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
          Attach Start Photo first and End Photo second in the Field Photos section below. Time taken is recorded automatically from each photo&apos;s upload time — photos are automatically deleted after 30 days.
        </div>
        <div style={GRID_STYLE}>
          <label style={LABEL_STYLE}>
            Start Photo Remarks
            <input
              className="input"
              value={value.startPhotoRemarks}
              placeholder="e.g. Initial sediment buildup prior to washing"
              onChange={(e) => patch({ startPhotoRemarks: e.target.value })}
            />
          </label>
          <label style={LABEL_STYLE}>
            End Photo Remarks
            <input
              className="input"
              value={value.endPhotoRemarks}
              placeholder="e.g. Cleaned and disinfected interior surfaces"
              onChange={(e) => patch({ endPhotoRemarks: e.target.value })}
            />
          </label>
        </div>
        <div style={GRID_STYLE}>
          <div style={LABEL_STYLE}>
            <span>Prepared By (Lead Operator)</span>
            <div className="input" style={{ background: 'var(--surface-muted)', color: 'var(--text-secondary)', fontSize: 12, display: 'flex', alignItems: 'center' }}>
              {leadOpName || 'Auto-filled from Lead Operator above'}
            </div>
          </div>
          <label style={LABEL_STYLE}>
            Noted By (Technical Head / Supervisor)
            <input
              className="input"
              value={value.notedByName}
              placeholder="Technical Head / Supervisor"
              onChange={(e) => patch({ notedByName: e.target.value })}
            />
          </label>
          <label style={LABEL_STYLE}>
            Approved By (Manager / Unit Head)
            <input
              className="input"
              value={value.approvedByName}
              placeholder="Manager / Unit Head"
              onChange={(e) => patch({ approvedByName: e.target.value })}
            />
          </label>
        </div>
      </div>
    </div>
  );
}
