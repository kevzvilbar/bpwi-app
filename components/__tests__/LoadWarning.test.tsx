import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LoadWarning } from '@/components/LoadWarning';

describe('LoadWarning', () => {
  it('names failed datasets and renders nothing when all loaded', () => {
    const { container, rerender } = render(<LoadWarning results={[['operators', null]]} />);
    expect(container.innerHTML).toBe('');
    rerender(<LoadWarning results={[['operators', { message: 'timeout' }]]} />);
    expect(screen.getByText(/Could not load: operators\./)).toBeTruthy();
  });
});
