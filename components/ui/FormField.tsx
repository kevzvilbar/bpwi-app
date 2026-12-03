import type { ReactNode } from 'react';

export interface FormFieldProps {
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  className?: string;
  children: ReactNode;
}

export function FormField({ label, hint, error, className = '', children }: FormFieldProps) {
  const wrapperClass = ['field-group', className].filter(Boolean).join(' ');
  return (
    <div className={wrapperClass}>
      <label className="field-label">
        <span>{label}</span>
        {children}
      </label>
      {hint && <span className="field-hint">{hint}</span>}
      {error && <span className="field-error">{error}</span>}
    </div>
  );
}
