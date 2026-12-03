import type { ReactNode } from 'react';

export type FieldSectionTone = 'info' | 'ok' | 'warn' | 'danger' | 'violet' | 'teal' | 'neutral';

export interface FieldSectionProps {
  title: ReactNode;
  tone?: FieldSectionTone;
  badge?: ReactNode;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}

export function FieldSection({
  title,
  tone = 'info',
  badge,
  action,
  className = '',
  children,
}: FieldSectionProps) {
  const classes = ['card', 'field-section', `tone-${tone}`, className].filter(Boolean).join(' ');
  return (
    <div className={classes}>
      <div className="field-section-header">
        <strong className="field-section-title">{title}</strong>
        {(badge || action) && (
          <div className="row-wrap" style={{ gap: 6 }}>
            {badge}
            {action}
          </div>
        )}
      </div>
      {children}
    </div>
  );
}
