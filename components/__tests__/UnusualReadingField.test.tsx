import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import UnusualReadingField from '@/components/activity-fields/UnusualReadingField';

const flag = { perDay: 1840, typical: 620, percent: 197, days: 1 };

describe('UnusualReadingField', () => {
  it('blocks the form until a reason is given', () => {
    const view = (note: string) => <form><UnusualReadingField flag={flag} unit="m³" note={note} onNote={vi.fn()} /></form>;
    const { container, rerender } = render(view(''));
    const form = container.querySelector('form') as HTMLFormElement;
    expect(screen.getByRole('alert').textContent).toContain('1840 m³ per day');
    expect(form.checkValidity()).toBe(false);
    rerender(view('   '));
    expect(form.checkValidity()).toBe(false);
    rerender(view('Main flushing'));
    expect(form.checkValidity()).toBe(true);
  });
});
