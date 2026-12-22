'use client';

import { useId, useRef, useState, type ReactNode } from 'react';
import { ACTIVITY_CATEGORIES, ACTIVITY_CATEGORY_LABELS } from '@/lib/activity-types';
import { activityChoices, activityGroup, type ActivityGroup } from '@/lib/activity-choices';
import { FormField, Modal } from '@/components/ui';

function focusActions(node: HTMLDivElement | null) {
  node?.focus();
}

interface Props {
  label: string;
  value: string;
  onChange: (id: string) => void;
  hint?: ReactNode;
  required?: boolean;
}

export default function ActivityTypeField({ label, value, onChange, hint, required }: Props) {
  const [pending, setPending] = useState<ActivityGroup>();
  const titleId = useId();
  const picker = useRef<HTMLSelectElement>(null);
  function closeActions() {
    setPending(undefined);
    picker.current?.focus();
  }
  const current = activityGroup(value);
  const choices = activityChoices(value);
  return (
    <div className="stack-xs activity-type-picker">
      <FormField label={label} hint={hint}>
        <select ref={picker} className="input" required={required} value={current?.key ?? value}
          onChange={e => {
            const group = activityGroup(e.target.value);
            if (group) setPending(group);
            else onChange(e.target.value);
          }}>
          {ACTIVITY_CATEGORIES.map(category => (
            <optgroup key={category} label={ACTIVITY_CATEGORY_LABELS[category]}>
              {choices.filter(t => t.category === category).map(t => (
                <option key={t.id} value={t.id}>{t.label}</option>
              ))}
            </optgroup>
          ))}
        </select>
      </FormField>
      {current && (
        <FormField label={current.prompt}>
          <select className="input" value={value} onChange={e => onChange(e.target.value)}>
            {current.actions.map(action => <option key={action.id} value={action.id}>{action.label}</option>)}
          </select>
        </FormField>
      )}
      {pending && (
        <Modal open title={pending.label} titleId={titleId} size="sm" onClose={closeActions}>
          <div className="stack-sm" tabIndex={-1} ref={focusActions}>
            {pending.actions.map(action => (
              <button key={action.id} type="button" className="btn w-full" onClick={() => {
                closeActions();
                onChange(action.id);
              }}>
                <span className="stack-xs">
                  <strong>{action.label}</strong>
                  <span className="text-secondary-xs">{action.hint}</span>
                </span>
              </button>
            ))}
          </div>
        </Modal>
      )}
    </div>
  );
}

export function ActivityTypeFilter({ value, onChange }: Pick<Props, 'value' | 'onChange'>) {
  const group = activityGroup(value);
  return <>
    <div className={`filter-chip-select${value ? ' is-active' : ''}`}>
      <select aria-label="Filter by activity type" value={group?.key ?? value} onChange={e => onChange(e.target.value)}>
        <option value="">Type: All</option>
        {activityChoices().map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
      </select>
    </div>
    {group && <div className="filter-chip-select is-active">
      <select aria-label={group.prompt} value={value} onChange={e => onChange(e.target.value)}>
        <option value={group.key}>All actions</option>
        {group.actions.map(action => <option key={action.id} value={action.id}>{action.label}</option>)}
      </select>
    </div>}
  </>;
}
