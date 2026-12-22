'use client';

import {
  formatNwrbLongDate,
  formatNwrbNumber,
  type NwrbMeterReplacementRow,
  type NwrbPermitteeProfile,
  type NwrbResolvedPeriod,
  type NwrbSourceRow,
  type NwrbTwelveMonthRow,
} from '@/lib/nwrb-extraction';
import { RawImage } from '@/components/ui/RawImage';

export interface NwrbFormSheetProps {
  permittee: NwrbPermitteeProfile;
  source: NwrbSourceRow;
  period: NwrbResolvedPeriod;
  monthRows: readonly NwrbTwelveMonthRow[];
  preparedByName: string;
  preparedByTitle: string;
  submittedByName: string;
  submittedByTitle: string;
  preparedSignatureData?: string | null;
  submittedSignatureData?: string | null;
  includeDigitalSignatures?: boolean;
  latestReplacement?: NwrbMeterReplacementRow | null;
}

/**
 * Verbatim printable reproduction of NWRB-MED-21-Ro (MED FORM 2014):
 * "SUMMARY RECORD OF QUARTERLY GROUNDWATER / SURFACEWATER WITHDRAWAL".
 */
export default function NwrbFormSheet({
  permittee,
  source,
  period,
  monthRows,
  preparedByName,
  preparedByTitle,
  submittedByName,
  submittedByTitle,
  preparedSignatureData,
  submittedSignatureData,
  includeDigitalSignatures = false,
  latestReplacement = null,
}: NwrbFormSheetProps) {
  const isConditional = source.permit_type === 'conditional_water_permit';
  const isRegularPermit = !isConditional && Boolean(source.permit_no.trim());
  const permitteeText = (source.permittee_override ?? '').trim() || permittee.permittee_name;
  const grantLpsText =
    source.granted_lps !== null && source.granted_lps !== undefined && Number.isFinite(source.granted_lps)
      ? String(source.granted_lps)
      : '';
  const isTestedYes = source.is_meter_tested === true;
  const isTestedNo = source.is_meter_tested === false;

  return (
    <div className="nwrb-sheet">
      <div className="nwrb-form-code">NWRB-MED-21-Ro</div>

      <div className="nwrb-board-header">
        <div className="nwrb-board-title">NATIONAL WATER RESOURCES BOARD</div>
        <div className="nwrb-board-sub">8th Floor NIA Bldg., EDSA, Quezon City</div>
        <div className="nwrb-board-sub">Telefax No.:(02) 920-26-54</div>
        <div className="nwrb-board-sub">
          Website: <strong>nwrb.gov.ph</strong>
        </div>
      </div>

      <div className="nwrb-record-title">
        <div>SUMMARY RECORD OF QUARTERLY GROUNDWATER /</div>
        <div>SURFACEWATER WITHDRAWAL</div>
      </div>

      <div className="nwrb-period-row">
        <span className="x-0551ae">PERIOD:</span>
        <div className="nwrb-period-cell">
          <div className="nwrb-period-val">{period.startMonthDay}</div>
          <div className="nwrb-period-cap">(Month)</div>
        </div>
        <div className="nwrb-period-cell x-97455f">
          <div className="nwrb-period-val">{period.startYear}</div>
          <div className="nwrb-period-cap">(Year)</div>
        </div>
        <span className="x-0551ae">TO</span>
        <div className="nwrb-period-cell">
          <div className="nwrb-period-val">{period.endMonthDay}</div>
          <div className="nwrb-period-cap">(Month)</div>
        </div>
        <div className="nwrb-period-cell x-97455f">
          <div className="nwrb-period-val">{period.endYear}</div>
          <div className="nwrb-period-cap">(Year)</div>
        </div>
      </div>

      {/* Box 1: Permittee / Grantee */}
      <div className="nwrb-box">
        <div className="nwrb-line-row">
          <div className="nwrb-field x-ee3d55">
            <span className="nwrb-field-label">Permittee/Grantee :</span>
            <span className="nwrb-field-val">{permitteeText}</span>
          </div>
        </div>
        <div className="nwrb-line-row">
          <div className="nwrb-field x-ee3d55">
            <span className="nwrb-field-label">Mailing Address :</span>
            <span className="nwrb-field-val">{permittee.mailing_address}</span>
          </div>
        </div>
        <div className="nwrb-line-row">
          <div className="nwrb-field x-157677">
            <span className="nwrb-field-label">Contact Person :</span>
            <span className="nwrb-field-val">{permittee.contact_person}</span>
          </div>
          <div className="nwrb-field x-d3bc00">
            <span className="nwrb-field-label">E-mail Add:</span>
            <span className="nwrb-field-val">{permittee.email}</span>
          </div>
        </div>
        <div className="nwrb-line-row">
          <div className="nwrb-field x-d3bc00">
            <span className="nwrb-field-label">Tel. No/s. :</span>
            <span className="nwrb-field-val">{permittee.tel_nos}</span>
          </div>
          <div className="nwrb-field x-d3bc00">
            <span className="nwrb-field-label">Mobile No. :</span>
            <span className="nwrb-field-val">{permittee.mobile_nos}</span>
          </div>
          <div className="nwrb-field x-637ac9">
            <span className="nwrb-field-label">Fax No/s. :</span>
            <span className="nwrb-field-val">{permittee.fax_nos}</span>
          </div>
        </div>
      </div>

      {/* Box 2: Permit & Source */}
      <div className="nwrb-box">
        <div className="nwrb-line-row">
          <div className="nwrb-field x-675369">
            <span className="nwrb-check-row">
              <span className="nwrb-checkbox" aria-label="Conditional Water Permit">
                {isConditional ? '✓' : ''}
              </span>
              <span>Conditional Water Permit No:</span>
            </span>
            <span className="nwrb-field-val">{isConditional ? source.permit_no : ''}</span>
          </div>
          <div className="nwrb-field x-4bf888">
            <span className="nwrb-check-row">
              <span className="nwrb-checkbox" aria-label="Water Permit">
                {isRegularPermit ? '✓' : ''}
              </span>
              <span>Water Permit No.</span>
            </span>
            <span className="nwrb-field-val x-72a68a">
              {isConditional ? '' : source.permit_no}
            </span>
          </div>
          <div className="nwrb-field x-225323">
            <span className="nwrb-field-label">Purpose:</span>
            <span className="nwrb-field-val">{source.purpose}</span>
          </div>
        </div>

        <div className="nwrb-line-row">
          <div className="nwrb-field x-f0b418">
            <span className="nwrb-field-label">Name of Source :</span>
            <span className="nwrb-field-val">{source.source_name}</span>
          </div>
          <div className="nwrb-field x-d3bc00">
            <span className="nwrb-field-label">Amount of Water Granted (lps):</span>
            <span className="nwrb-field-val">{grantLpsText}</span>
          </div>
          <div className="nwrb-field x-9a90ad">
            <span className="nwrb-field-label">Date Issued :</span>
            <span className="nwrb-field-val">{formatNwrbLongDate(source.date_issued)}</span>
          </div>
        </div>

        <div className="nwrb-line-row">
          <div className="nwrb-field x-ee3d55">
            <span className="nwrb-field-label">Location of Source :</span>
            <span className="nwrb-field-val">{source.source_location}</span>
          </div>
        </div>

        <div className="nwrb-line-row">
          <div className="nwrb-field x-d3bc00">
            <span className="nwrb-field-label">NWRB Tag No. :</span>
            <span className="nwrb-field-val">{source.nwrb_tag_no}</span>
          </div>
          <div className="nwrb-field x-d3bc00">
            <span className="nwrb-field-label">Latitude :</span>
            <span className="nwrb-field-val">{source.latitude}</span>
          </div>
          <div className="nwrb-field x-d3bc00">
            <span className="nwrb-field-label">Longitude :</span>
            <span className="nwrb-field-val">{source.longitude}</span>
          </div>
        </div>
      </div>

      {/* Box 3: Measuring Device */}
      <div className="nwrb-box">
        <div className="x-a7b54d">
          <strong>Measuring Device</strong> (<em>Production Meter / Flow Meter</em>) :
        </div>
        <div className="nwrb-line-row">
          <div className="nwrb-field x-4bf888">
            <span className="nwrb-field-label">Brand :</span>
            <span className="nwrb-field-val">{source.meter_brand}</span>
          </div>
          <div className="nwrb-field x-4bf888">
            <span className="nwrb-field-label">Serial No. :</span>
            <span className="nwrb-field-val">{source.meter_serial_no}</span>
          </div>
          <div className="nwrb-field x-83c6f4">
            <span className="nwrb-field-label">Size :</span>
            <span className="nwrb-field-val">{source.meter_size}</span>
          </div>
        </div>
        <div className="nwrb-line-row">
          <div className="nwrb-check-row x-8bcc26">
            <span>Is the Meter Tested?</span>
            <span className="nwrb-check-row">
              <span className="nwrb-checkbox">{isTestedYes ? '✓' : ''}</span>
              <span>Yes</span>
            </span>
            <span className="nwrb-check-row">
              <span className="nwrb-checkbox">{isTestedNo ? '✓' : ''}</span>
              <span>No</span>
            </span>
          </div>
          <div className="nwrb-field x-d3bc00">
            <span className="nwrb-field-label">Test Result:</span>
            <span className="nwrb-field-val">{source.test_result}</span>
          </div>
          <div className="nwrb-field x-225323">
            <span className="nwrb-field-label">Date Tested:</span>
            <span className="nwrb-field-val">{formatNwrbLongDate(source.date_tested)}</span>
          </div>
        </div>
        <div className="nwrb-line-row">
          <div className="nwrb-field x-ee3d55">
            <span className="nwrb-field-label">Name and Address of Testing Laboratory:</span>
            <span className="nwrb-field-val">{source.testing_lab}</span>
          </div>
        </div>
      </div>

      {/* Box 4: Monthly Extraction Table (JANUARY - DECEMBER) */}
      <table className="nwrb-table" aria-label={`NWRB Monthly Extraction Table for ${source.source_name}`}>
        <thead>
          <tr>
            <th rowSpan={2} className="x-fb5f80">
              M O N T H
            </th>
            <th colSpan={2}>
              <div>M E T E R &nbsp; R E A D I N G</div>
              <div className="x-5f6dcd">(Every End of the Month)</div>
            </th>
            <th rowSpan={2} className="x-9f5b8d">
              <div>C O N S U M P T I O N</div>
              <div className="x-1130a8">(Cubic Meter)</div>
            </th>
          </tr>
          <tr>
            <th className="x-9f5b8d">
              <div>I N I T I A L</div>
              <div className="x-1130a8">(Cubic Meter)</div>
            </th>
            <th className="x-9f5b8d">
              <div>F I N A L</div>
              <div className="x-1130a8">(Cubic Meter)</div>
            </th>
          </tr>
        </thead>
        <tbody>
          {monthRows.map((row) => (
            <tr key={row.monthNumber}>
              <td className="nwrb-month-cell">{row.monthLabel}</td>
              <td className="nwrb-num-cell">{formatNwrbNumber(row.initialM3, 2)}</td>
              <td className="nwrb-num-cell">{formatNwrbNumber(row.finalM3, 2)}</td>
              <td className="nwrb-num-cell">{formatNwrbNumber(row.consumptionM3, 2)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* Signatories */}
      <div className="nwrb-signatories">
        <div className="nwrb-sig-block">
          <div>Prepared by :</div>
          <div className="nwrb-sig-img-slot">
            {includeDigitalSignatures && preparedSignatureData ? (
              <RawImage src={preparedSignatureData} alt="Prepared by signature" className="nwrb-sig-img" />
            ) : null}
          </div>
          <div className="nwrb-sig-name">{preparedByName}</div>
          <div className="nwrb-sig-caption">Signature Over Printed Name</div>
          <div className="nwrb-sig-name">{preparedByTitle}</div>
          <div className="nwrb-sig-caption x-648149">
            Position
          </div>
        </div>

        <div className="nwrb-sig-block">
          <div>Submitted by :</div>
          <div className="nwrb-sig-img-slot">
            {includeDigitalSignatures && submittedSignatureData ? (
              <RawImage src={submittedSignatureData} alt="Submitted by signature" className="nwrb-sig-img" />
            ) : null}
          </div>
          <div className="nwrb-sig-name">{submittedByName}</div>
          <div className="nwrb-sig-caption">Signature Over Printed Name</div>
          <div className="nwrb-sig-name">{submittedByTitle}</div>
          <div className="nwrb-sig-caption x-648149">
            Position
          </div>
        </div>
      </div>

      {/* NOTE 1-3 & OLD/NEW Replacement Table */}
      <div className="nwrb-notes">
        <div className="nwrb-notes-heading">NOTE:</div>
        <div className="nwrb-note-line">
          <span className="nwrb-note-num">1.</span>
          <span>INSTALLED PRODUCTION METER MUST BE TESTED BY NWRB OR ITS AUTHORIZED TESTING LABORATORY.</span>
        </div>
        <div className="nwrb-note-line">
          <span className="nwrb-note-num">2.</span>
          <span>
            ANY REPLACEMENT OF METER MUST BE REPORTED TO NWRB WITHIN FIVE (5) DAYS INDICATING THE FOLLOWING:
          </span>
        </div>

        <table className="nwrb-rep-table" aria-label="Meter replacement table">
          <thead>
            <tr>
              <th className="x-fb5f80">PRODUCTION METER</th>
              <th className="x-adac06">SERIAL NO.</th>
              <th className="x-fb5f80">READING</th>
              <th className="x-fb5f80">DATE REPLACED</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="x-42acb6">OLD</td>
              <td>{latestReplacement?.old_serial_no ?? ''}</td>
              <td className="nwrb-rep-reading">
                {latestReplacement ? formatNwrbNumber(latestReplacement.old_final_reading_m3, 2) : ''}
              </td>
              <td>{latestReplacement ? formatNwrbLongDate(latestReplacement.date_replaced) : ''}</td>
            </tr>
            <tr>
              <td className="x-42acb6">NEW</td>
              <td>{latestReplacement?.new_serial_no ?? ''}</td>
              <td className="nwrb-rep-reading">
                {latestReplacement ? formatNwrbNumber(latestReplacement.new_initial_reading_m3, 2) : ''}
              </td>
              <td />
            </tr>
          </tbody>
        </table>

        <div className="nwrb-note-line">
          <span className="nwrb-note-num">3.</span>
          <span>
            ALL RECORD OF MONTHLY WATER WITHDRAWALS PER SOURCE MUST BE SUBMITTED EVERY THREE (3) MONTHS BY THE
            PERMITTEE
          </span>
        </div>
        <div className="nwrb-to-block">
          <span>TO :</span>
          <div>
            <div>THE CHIEF, MONITORING AND ENFORCEMENT DIVISION</div>
            <div>NATIONAL WATER RESOURCES BOARD</div>
          </div>
        </div>
      </div>

      <div className="nwrb-footer">
        <strong>This form may be reproduced by the Permittee. Keep this record on file.</strong>
        <span>MED FORM 2014</span>
      </div>
    </div>
  );
}
