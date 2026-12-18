import type { TankCleaningFormDetails } from '@/lib/tank-cleaning-types';

function ScopeCheck({ checked, title, desc }: { checked: boolean; title: string; desc: string }) {
  return (
    <div className="paper-scope">
      <span className="paper-check" data-checked={checked}>
        {checked ? '✓' : ''}
      </span>
      <div>
        <strong>{title}:</strong> {desc}
      </div>
    </div>
  );
}

export default function TankCleaningChecklist({ details: tc }: { details: TankCleaningFormDetails }) {
  return (
    <div className="paper-checklist">
      <ScopeCheck
        checked={tc.scopeSystemIsolation}
        title="System Isolation"
        desc={
          tc.scopeBypassEngaged
            ? 'Closed inlet and outlet isolation valves; engaged bypass line to maintain distribution pressure.'
            : 'Closed inlet and outlet isolation valves (bypass line not engaged / not applicable).'
        }
      />
      <ScopeCheck
        checked={tc.scopeDrainingSludge}
        title="Draining & Sludge Removal"
        desc="Drained residual water via washout valve and removed accumulated bottom sediments and sludge."
      />
      <ScopeCheck
        checked={tc.scopeSurfaceScrubbing}
        title="Surface Scrubbing & Washing"
        desc="Scrubbed and pressure-rinsed interior walls, floor, columns, baffles, and internal fittings."
      />
      <ScopeCheck
        checked={tc.scopeDisinfection}
        title="Disinfection & Sanitization"
        desc={`Applied chlorine disinfection solution at ${tc.chlorineDisinfection.trim() || tc.disinfectionConcentrationPpm || '—'} ppm concentration for a contact time of ${tc.disinfectionContactTime || '—'}.`}
      />
      <ScopeCheck
        checked={tc.scopeFlushingRefilling}
        title="Flushing & Refilling"
        desc="Safely discharged chlorinated wash water, flushed interior surfaces with potable water, and refilled tank."
      />
      <ScopeCheck
        checked={tc.scopeCommissioning}
        title="Commissioning & Verification"
        desc="Verified water quality parameters prior to reopening distribution valves and restoring normal service."
      />
    </div>
  );
}
