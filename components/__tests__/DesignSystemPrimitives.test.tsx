import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ChipButton, FieldSection, FormField, Modal } from '@/components/ui';

describe('Field-first Design System primitives', () => {
  it('associates FormField label with nested input and displays hint/error', () => {
    render(
      <FormField label="Flow Rate (LPS) *" hint="Measured at discharge line" error="Must be greater than 0">
        <input type="number" defaultValue="0" />
      </FormField>,
    );

    const input = screen.getByLabelText('Flow Rate (LPS) *');
    expect(input).toHaveValue(0);
    expect(screen.getByText('Measured at discharge line')).toBeInTheDocument();
    expect(screen.getByText('Must be greater than 0')).toBeInTheDocument();
  });

  it('renders FieldSection with tone class, badge, action, and children', () => {
    const { container } = render(
      <FieldSection
        title="Pump House Readings"
        tone="teal"
        badge={<span>Active</span>}
        action={<button type="button">+ Add</button>}
      >
        <div>Body Content</div>
      </FieldSection>,
    );

    const root = container.firstElementChild as HTMLElement;
    expect(root.className).toContain('field-section');
    expect(root.className).toContain('tone-teal');
    expect(screen.getByText('Pump House Readings')).toBeInTheDocument();
    expect(screen.getByText('Active')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '+ Add' })).toBeInTheDocument();
    expect(screen.getByText('Body Content')).toBeInTheDocument();
  });

  it('renders ChipButton with type=button, aria-pressed, and active tone class', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <ChipButton active tone="warn" size="xs" onClick={onClick}>
        Orifice Calc
      </ChipButton>,
    );

    const btn = screen.getByRole('button', { name: 'Orifice Calc' });
    expect(btn).toHaveAttribute('type', 'button');
    expect(btn).toHaveAttribute('aria-pressed', 'true');
    expect(btn.className).toContain('chip-btn-xs');
    expect(btn.className).toContain('is-active');
    expect(btn.className).toContain('tone-warn');

    await user.click(btn);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('manages Modal open/closed rendering, backdrop close, busy guard, and asForm submit', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onSubmit = vi.fn((e: React.FormEvent) => e.preventDefault());

    const { rerender, container } = render(
      <Modal open={false} onClose={onClose} title="Hidden" titleId="m-hidden">
        Body
      </Modal>,
    );
    expect(container).toBeEmptyDOMElement();

    rerender(
      <Modal
        open={true}
        onClose={onClose}
        asForm
        onSubmit={onSubmit}
        size="lg"
        title="Edit Field Activity"
        titleId="m-open"
        footer={<button type="submit">Save</button>}
      >
        <div>Inside modal</div>
      </Modal>,
    );

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-labelledby', 'm-open');
    expect(screen.getByText('Edit Field Activity')).toBeInTheDocument();

    fireEvent.click(dialog);
    expect(onClose).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSubmit).toHaveBeenCalledTimes(1);

    // Backdrop click is blocked while busy
    onClose.mockClear();
    rerender(
      <Modal open={true} onClose={onClose} busy={true} title="Busy Modal" titleId="m-busy">
        <div>Busy body</div>
      </Modal>,
    );
    fireEvent.click(screen.getByRole('dialog'));
    expect(onClose).not.toHaveBeenCalled();
  });
});
