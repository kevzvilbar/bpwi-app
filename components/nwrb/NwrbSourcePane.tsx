'use client';

import type { PmLocationRow } from '@/lib/pm-locations';
import type { NwrbExtraPermitteeProfile } from '@/lib/nwrb-profiles';
import type {
  NwrbPaviaMeterColumn,
  NwrbPermitteeProfile,
  NwrbPermitType,
  NwrbSourceKind,
  NwrbSourceRow,
} from '@/lib/nwrb-extraction';
import type { SourceFormState } from '@/lib/nwrb-setup-form';
import { FormField } from '@/components/ui';

export interface NwrbSourcePaneProps {
  sf: SourceFormState;
  setS: <K extends keyof SourceFormState>(key: K, value: SourceFormState[K]) => void;
  sources: NwrbSourceRow[];
  profiles: NwrbExtraPermitteeProfile[];
  permittee: NwrbPermitteeProfile;
  facilityLocations: PmLocationRow[];
  selectedSourceId: string;
  onSelectSource: (id: string) => void;
}

/** "2. Permitted Sources" tab of the NWRB setup modal (Boxes 2–3 and meter details). */
export default function NwrbSourcePane({
  sf,
  setS,
  sources,
  profiles,
  permittee,
  facilityLocations,
  selectedSourceId,
  onSelectSource,
}: NwrbSourcePaneProps) {
  return (
    <div className="stack-sm">
      <div className="row-between-wrap u-gap-8px">
        <FormField label="Select Source to Edit or Add New">
          <select
            className="input"
            value={selectedSourceId}
            onChange={(e) => onSelectSource(e.target.value)}
          >
            {sources.map((s) => (
              <option key={s.id} value={s.id}>
                {s.source_name}{s.permit_no ? ` · WP ${s.permit_no}` : ''}{s.is_active ? '' : ' (Inactive)'}
              </option>
            ))}
            <option value="__new__">+ Add Custom NWRB Source</option>
          </select>
        </FormField>
      </div>

      <div className="form-grid-sm">
        <FormField label="Name of Source *">
          <input className="input" value={sf.sourceName} onChange={(e) => setS('sourceName', e.target.value)} placeholder="e.g. BAR Well 1 or Pavia Plant" />
        </FormField>
        <FormField label="Linked Site / Well (pm_locations)">
          <select className="input" value={sf.locationId} onChange={(e) => setS('locationId', e.target.value)}>
            <option value="">— Optional site link —</option>
            {facilityLocations.map((loc) => (
              <option key={loc.id} value={loc.id}>
                {loc.name} ({loc.site_type ?? 'site'})
              </option>
            ))}
          </select>
        </FormField>
      </div>

      <div className="grid-3 u-gap-10px">
        <FormField label="Water Source Type">
          <select className="input" value={sf.sourceKind} onChange={(e) => setS('sourceKind', e.target.value as NwrbSourceKind)}>
            <option value="groundwater">Groundwater (Well)</option>
            <option value="surfacewater">Surfacewater (Plant / Intake)</option>
          </select>
        </FormField>
        <FormField label="Permit Classification">
          <select className="input" value={sf.permitType} onChange={(e) => setS('permitType', e.target.value as NwrbPermitType)}>
            <option value="water_permit">Water Permit No.</option>
            <option value="conditional_water_permit">Conditional Water Permit No.</option>
          </select>
        </FormField>
        <FormField label="Permit No.">
          <input className="input" value={sf.permitNo} onChange={(e) => setS('permitNo', e.target.value)} placeholder="e.g. 24681" />
        </FormField>
      </div>

      <div className="grid-3 u-gap-10px">
        <FormField label="Purpose">
          <input className="input" value={sf.purpose} onChange={(e) => setS('purpose', e.target.value)} placeholder="Domestic / Municipal" />
        </FormField>
        <FormField label="Amount of Water Granted (lps)">
          <input className="input" type="number" step="0.01" min="0" value={sf.grantedLps} onChange={(e) => setS('grantedLps', e.target.value)} placeholder="e.g. 12.5" />
        </FormField>
        <FormField label="Date Issued">
          <input className="input" type="date" value={sf.dateIssued} onChange={(e) => setS('dateIssued', e.target.value)} />
        </FormField>
      </div>

      <FormField label="Location of Source">
        <input className="input" value={sf.sourceLocation} onChange={(e) => setS('sourceLocation', e.target.value)} placeholder="Barangay, Municipality, Province" />
      </FormField>

      <div className="grid-3 u-gap-10px">
        <FormField label="NWRB Tag No.">
          <input className="input" value={sf.nwrbTagNo} onChange={(e) => setS('nwrbTagNo', e.target.value)} />
        </FormField>
        <FormField label="Latitude">
          <input className="input" value={sf.latitude} onChange={(e) => setS('latitude', e.target.value)} placeholder="e.g. 10.7751" />
        </FormField>
        <FormField label="Longitude">
          <input className="input" value={sf.longitude} onChange={(e) => setS('longitude', e.target.value)} placeholder="e.g. 122.5441" />
        </FormField>
      </div>

      <div className="field-subpanel stack-xs">
        <strong className="text-sm">Measuring Device (Production Meter / Flow Meter)</strong>
        <div className="grid-3 u-gap-10px">
          <FormField label="Brand">
            <input className="input" value={sf.meterBrand} onChange={(e) => setS('meterBrand', e.target.value)} />
          </FormField>
          <FormField label="Serial No.">
            <input className="input" value={sf.meterSerial} onChange={(e) => setS('meterSerial', e.target.value)} />
          </FormField>
          <FormField label="Size">
            <input className="input" value={sf.meterSize} onChange={(e) => setS('meterSize', e.target.value)} placeholder='e.g. 4"' />
          </FormField>
        </div>
        <div className="grid-3 u-gap-10px">
          <FormField label="Is the Meter Tested?">
            <select className="input" value={sf.isTested} onChange={(e) => setS('isTested', e.target.value as 'unknown' | 'yes' | 'no')}>
              <option value="unknown">Not specified</option>
              <option value="yes">Yes</option>
              <option value="no">No</option>
            </select>
          </FormField>
          <FormField label="Test Result">
            <input className="input" value={sf.testResult} onChange={(e) => setS('testResult', e.target.value)} placeholder="Passed / Accuracy %" />
          </FormField>
          <FormField label="Date Tested">
            <input className="input" type="date" value={sf.dateTested} onChange={(e) => setS('dateTested', e.target.value)} />
          </FormField>
        </div>
        <FormField label="Name & Address of Testing Laboratory">
          <input className="input" value={sf.testingLab} onChange={(e) => setS('testingLab', e.target.value)} />
        </FormField>
      </div>

      <div className="form-grid-sm">
        <FormField label="Pavia Daily Reading Auto-Sync Column (optional)">
          <select className="input" value={sf.paviaCol} onChange={(e) => setS('paviaCol', e.target.value as NwrbPaviaMeterColumn | '')}>
            <option value="">None (Manual / Field Log entry)</option>
            <option value="intake_raw_m3">Intake Raw Water (intake_raw_m3)</option>
            <option value="pre_mmf_m3">Pre-MMF Water (pre_mmf_m3)</option>
            <option value="distribution_m3">Distribution Mother Meter (distribution_m3)</option>
          </select>
        </FormField>
        {profiles.length > 0 || sf.sourceProfileId ? (
          <FormField label="Permittee profile">
            <select className="input" value={sf.sourceProfileId} onChange={(e) => setS('sourceProfileId', e.target.value)}>
              <option value="">Default profile — {permittee.permittee_name || 'not set'}</option>
              {profiles.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.profile_name} — {x.permittee_name || 'permittee not set'}
                </option>
              ))}
            </select>
          </FormField>
        ) : null}
        <FormField label="Permittee name override (optional, this source only)">
          <input className="input" value={sf.permitteeOverride} onChange={(e) => setS('permitteeOverride', e.target.value)} placeholder="Leave blank to use the profile's permittee name" />
        </FormField>
      </div>

      <label className="row-xs u-bd02d9c">
        <input type="checkbox" checked={sf.isActive} onChange={(e) => setS('isActive', e.target.checked)} />
        <span>Source active in quarterly extraction matrix</span>
      </label>
    </div>
  );
}
