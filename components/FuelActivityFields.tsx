'use client';

import {
  computeTotalDistributedLiters,
  type FuelActivitiesFormState,
  type FuelDistributionStop,
  type FuelType,
  type GensetRefillSource,
} from '@/lib/fuel-activities';
import type { ActivityDetailFieldsState } from '@/lib/activity-logger-details';
import { Badge, FieldSection, FormField } from '@/components/ui';

interface FuelActivityFieldsProps {
  activityType: string;
  fields: ActivityDetailFieldsState;
  setFields: React.Dispatch<React.SetStateAction<ActivityDetailFieldsState>>;
  leadOpName?: string;
}

const TITLES: Record<string, string> = {
  vehicle_fueling: 'Vehicle Refueling Details',
  genset_fuel_purchase: 'Genset Fuel Purchase Details',
  genset_fuel_distribution: 'Genset Fuel Distribution to Areas',
  genset_fuel_refill: 'Genset Fuel Refilling Details',
};

/**
 * Form section for Vehicle Refueling, Genset Fuel Purchase,
 * Genset Fuel Distribution, and Genset Fuel Refilling.
 */
export default function FuelActivityFields({
  activityType,
  fields,
  setFields,
  leadOpName,
}: FuelActivityFieldsProps) {
  const fuel = fields.fuel;
  const patchTop = (updates: Partial<ActivityDetailFieldsState>) =>
    setFields((prev) => ({ ...prev, ...updates }));
  const patchFuel = (updates: Partial<FuelActivitiesFormState>) =>
    setFields((prev) => ({ ...prev, fuel: { ...prev.fuel, ...updates } }));
  const patchStop = (idx: number, updates: Partial<FuelDistributionStop>) =>
    setFields((prev) => ({
      ...prev,
      fuel: {
        ...prev.fuel,
        fuelDistributions: prev.fuel.fuelDistributions.map((s, i) =>
          i === idx ? { ...s, ...updates } : s,
        ),
      },
    }));

  const distSummary =
    activityType === 'genset_fuel_distribution'
      ? computeTotalDistributedLiters(fuel.fuelDistributions)
      : null;

  const isVehicle = activityType === 'vehicle_fueling';
  const isPurchase = activityType === 'genset_fuel_purchase';
  const isDist = activityType === 'genset_fuel_distribution';
  const isRefill = activityType === 'genset_fuel_refill';

  return (
    <FieldSection
      title={TITLES[activityType] ?? 'Fuel Activity Details'}
      tone={isVehicle ? 'teal' : 'warn'}
      badge={
        isDist && distSummary && distSummary.totalLiters > 0 ? (
          <Badge size="sm" tone="warn">
            Total: {distSummary.totalLiters} L ({distSummary.validStopCount} site{distSummary.validStopCount === 1 ? '' : 's'})
          </Badge>
        ) : undefined
      }
      action={
        isDist ? (
          <button
            type="button"
            className="btn btn-add btn-sm"
            onClick={() =>
              patchFuel({
                fuelDistributions: [
                  ...fuel.fuelDistributions,
                  { destinationSite: '', liters: '', containerNote: '' },
                ],
              })
            }
          >
            + Add Area / Genset
          </button>
        ) : undefined
      }
    >
      {isVehicle && (
        <>
          <div className="form-grid-sm">
            <FormField label="Vehicle / Unit">
              <input
                className="input"
                placeholder="e.g. Service Pickup / Elf"
                value={fields.vehicleType}
                onChange={(e) => patchTop({ vehicleType: e.target.value })}
              />
            </FormField>
            <FormField label="Plate #">
              <input
                className="input"
                placeholder="e.g. ABC-1234"
                value={fields.plateNumber}
                onChange={(e) => patchTop({ plateNumber: e.target.value })}
              />
            </FormField>
            <FormField label="Fuel Type">
              <select
                className="input"
                value={fuel.fuelType}
                onChange={(e) => patchFuel({ fuelType: e.target.value as FuelType })}
              >
                <option value="Diesel">Diesel</option>
                <option value="Gasoline">Gasoline</option>
              </select>
            </FormField>
          </div>
          <div className="form-grid-xs">
            <FormField label="Liters Added (L)">
              <input
                className="input"
                type="number"
                min="0"
                step="0.01"
                placeholder="e.g. 35.5"
                value={fuel.litersAmount}
                onChange={(e) => patchFuel({ litersAmount: e.target.value })}
              />
            </FormField>
            <FormField label="Odometer (km, opt.)">
              <input
                className="input"
                type="number"
                min="0"
                step="1"
                placeholder="e.g. 48210"
                value={fuel.odometerKm}
                onChange={(e) => patchFuel({ odometerKm: e.target.value })}
              />
            </FormField>
            <FormField label="Fuel Station / Supplier">
              <input
                className="input"
                placeholder="e.g. Petron Pavia"
                value={fuel.supplierStation}
                onChange={(e) => patchFuel({ supplierStation: e.target.value })}
              />
            </FormField>
          </div>
          <div className="form-grid-sm">
            <FormField label="Receipt / PO / Slip # (opt.)">
              <input
                className="input"
                placeholder="e.g. OR-10452"
                value={fuel.receiptNumber}
                onChange={(e) => patchFuel({ receiptNumber: e.target.value })}
              />
            </FormField>
            <FormField label="Total Amount (Php, opt.)">
              <input
                className="input"
                type="number"
                min="0"
                step="0.01"
                placeholder="e.g. 2100.00"
                value={fuel.totalCostPhp}
                onChange={(e) => patchFuel({ totalCostPhp: e.target.value })}
              />
            </FormField>
          </div>
          <div className="text-secondary-xs">
            Driver / Personnel: <strong>{leadOpName || 'Auto-filled from Lead Operator above'}</strong>
          </div>
        </>
      )}

      {isPurchase && (
        <>
          <div className="form-grid-xs">
            <FormField label="Fuel Type">
              <select
                className="input"
                value={fuel.fuelType}
                onChange={(e) => patchFuel({ fuelType: e.target.value as FuelType })}
              >
                <option value="Diesel">Diesel</option>
                <option value="Gasoline">Gasoline</option>
              </select>
            </FormField>
            <FormField label="Liters Purchased (L)">
              <input
                className="input"
                type="number"
                min="0"
                step="0.01"
                placeholder="e.g. 200"
                value={fuel.litersAmount}
                onChange={(e) => patchFuel({ litersAmount: e.target.value })}
              />
            </FormField>
            <FormField label="Containers / Drums">
              <input
                className="input"
                placeholder="e.g. 1 drum / 4 jerrycans"
                value={fuel.containerDescription}
                onChange={(e) => patchFuel({ containerDescription: e.target.value })}
              />
            </FormField>
          </div>
          <div className="form-grid-sm">
            <FormField label="Gas Station / Supplier">
              <input
                className="input"
                placeholder="e.g. Shell Sta. Barbara"
                value={fuel.supplierStation}
                onChange={(e) => patchFuel({ supplierStation: e.target.value })}
              />
            </FormField>
            <FormField label="Receipt / PO / Slip # (opt.)">
              <input
                className="input"
                placeholder="e.g. PO-2026-081"
                value={fuel.receiptNumber}
                onChange={(e) => patchFuel({ receiptNumber: e.target.value })}
              />
            </FormField>
            <FormField label="Total Amount (Php, opt.)">
              <input
                className="input"
                type="number"
                min="0"
                step="0.01"
                placeholder="e.g. 11800.00"
                value={fuel.totalCostPhp}
                onChange={(e) => patchFuel({ totalCostPhp: e.target.value })}
              />
            </FormField>
          </div>
        </>
      )}

      {isDist && (
        <>
          <div className="form-grid-xs">
            <FormField label="Fuel Type">
              <select
                className="input"
                value={fuel.fuelType}
                onChange={(e) => patchFuel({ fuelType: e.target.value as FuelType })}
              >
                <option value="Diesel">Diesel</option>
                <option value="Gasoline">Gasoline</option>
              </select>
            </FormField>
            <FormField label="Transport Vehicle (opt.)">
              <input
                className="input"
                placeholder="e.g. Utility Truck"
                value={fields.vehicleType}
                onChange={(e) => patchTop({ vehicleType: e.target.value })}
              />
            </FormField>
            <FormField label="Plate # (opt.)">
              <input
                className="input"
                placeholder="e.g. XYZ-789"
                value={fields.plateNumber}
                onChange={(e) => patchTop({ plateNumber: e.target.value })}
              />
            </FormField>
            <FormField label="Batch / Drum Note (opt.)">
              <input
                className="input"
                placeholder="e.g. 5 jerrycans from Base HQ"
                value={fuel.containerDescription}
                onChange={(e) => patchFuel({ containerDescription: e.target.value })}
              />
            </FormField>
          </div>

          <div className="stack-xs">
            <span className="text-secondary-xs font-bold">Area / Genset Drops</span>
            {fuel.fuelDistributions.map((stop, idx) => (
              <div key={idx} className="field-subpanel">
                {fuel.fuelDistributions.length > 1 && (
                  <div className="row-between">
                    <span className="section-eyebrow">Drop #{idx + 1}</span>
                    <button
                      type="button"
                      className="btn btn-sm btn-danger-soft"
                      aria-label={`Remove drop ${idx + 1}`}
                      onClick={() =>
                        patchFuel({
                          fuelDistributions: fuel.fuelDistributions.filter((_, i) => i !== idx),
                        })
                      }
                    >
                      Remove
                    </button>
                  </div>
                )}
                <div className="form-grid-sm">
                  <input
                    className="input"
                    placeholder="Area / Genset site (e.g. Well 2 Genset)"
                    value={stop.destinationSite}
                    onChange={(e) => patchStop(idx, { destinationSite: e.target.value })}
                  />
                  <input
                    className="input"
                    type="number"
                    min="0"
                    step="0.1"
                    placeholder="Liters"
                    value={stop.liters}
                    onChange={(e) => patchStop(idx, { liters: e.target.value })}
                  />
                  <input
                    className="input"
                    placeholder="Container / Received by (opt.)"
                    value={stop.containerNote}
                    onChange={(e) => patchStop(idx, { containerNote: e.target.value })}
                  />
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {isRefill && (
        <div className="form-grid-md">
          <FormField label="Fuel Source">
            <select
              className="input"
              value={fuel.fuelSource}
              onChange={(e) => patchFuel({ fuelSource: e.target.value as GensetRefillSource })}
            >
              <option value="Stock Drum / Container">Stock Drum / Container</option>
              <option value="Direct Purchase">Direct Purchase</option>
              <option value="Transferred">Transferred</option>
            </select>
          </FormField>
          <FormField label="Fuel Type">
            <select
              className="input"
              value={fuel.fuelType}
              onChange={(e) => patchFuel({ fuelType: e.target.value as FuelType })}
            >
              <option value="Diesel">Diesel</option>
              <option value="Gasoline">Gasoline</option>
            </select>
          </FormField>
          <FormField label="Fuel Level Before (L / %)">
            <input
              className="input"
              type="number"
              min="0"
              step="0.1"
              placeholder="e.g. 25"
              value={fuel.fuelBefore}
              onChange={(e) => patchFuel({ fuelBefore: e.target.value })}
            />
          </FormField>
          <FormField label="Liters Refilled (L)">
            <input
              className="input"
              type="number"
              min="0"
              step="0.1"
              placeholder="e.g. 60"
              value={fuel.litersAmount}
              onChange={(e) => patchFuel({ litersAmount: e.target.value })}
            />
          </FormField>
          <FormField label="Fuel Level After (L / %)">
            <input
              className="input"
              type="number"
              min="0"
              step="0.1"
              placeholder="e.g. 85"
              value={fuel.fuelAfter}
              onChange={(e) => patchFuel({ fuelAfter: e.target.value })}
            />
          </FormField>
          <FormField label="Hour Meter Reading (opt.)">
            <input
              className="input"
              type="number"
              min="0"
              step="0.1"
              placeholder="e.g. 1245.5"
              value={fuel.hourMeterReading}
              onChange={(e) => patchFuel({ hourMeterReading: e.target.value })}
            />
          </FormField>
        </div>
      )}
    </FieldSection>
  );
}
