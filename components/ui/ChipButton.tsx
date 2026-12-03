'use client';

import type { ButtonHTMLAttributes } from 'react';

export type ChipTone = 'accent' | 'ok' | 'warn' | 'danger' | 'info' | 'violet';

export interface ChipButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  active?: boolean;
  tone?: ChipTone;
  size?: 'xs' | 'sm';
}

export function ChipButton({
  active = false,
  tone = 'accent',
  size = 'sm',
  type = 'button',
  className = '',
  children,
  ...rest
}: ChipButtonProps) {
  const classes = [
    'chip-btn',
    `chip-btn-${size}`,
    active ? `is-active tone-${tone}` : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <button type={type} aria-pressed={active} className={classes} {...rest}>
      {children}
    </button>
  );
}
