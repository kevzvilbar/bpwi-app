import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Button, Card, ChipButton, DropdownMenu, FieldSection, FormField, Modal, PageHeader, SlideOver } from '@/components/ui';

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

  it('renders Button, Card, and PageHeader with variants, badges, and actions', async () => {
    const user = userEvent.setup();
    const onAction = vi.fn();

    render(
      <>
        <PageHeader
          title="Operators Directory"
          subtitle="Manage plant & field staff"
          badges={<span>14 active</span>}
          actions={<Button variant="primary" size="sm" onClick={onAction}>+ Add</Button>}
        />
        <Card header={<strong>Summary</strong>} footer={<span>Updated today</span>}>
          <p>Card body</p>
        </Card>
      </>,
    );

    expect(screen.getByRole('heading', { name: 'Operators Directory' })).toBeInTheDocument();
    expect(screen.getByText('14 active')).toBeInTheDocument();
    expect(screen.getByText('Summary')).toBeInTheDocument();
    expect(screen.getByText('Card body')).toBeInTheDocument();
    expect(screen.getByText('Updated today')).toBeInTheDocument();

    const addBtn = screen.getByRole('button', { name: '+ Add' });
    expect(addBtn).toHaveAttribute('type', 'button');
    expect(addBtn.className).toContain('btn-primary');
    expect(addBtn.className).toContain('btn-sm');
    await user.click(addBtn);
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it('manages SlideOver open/close, Escape, busy guard, and form submission', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onSubmit = vi.fn((e: React.FormEvent) => e.preventDefault());

    const { rerender, container } = render(
      <SlideOver open={false} onClose={onClose} title="Hidden Drawer" titleId="so-hidden">
        Hidden
      </SlideOver>,
    );
    expect(container).toBeEmptyDOMElement();

    rerender(
      <SlideOver
        open={true}
        onClose={onClose}
        asForm
        onSubmit={onSubmit}
        title="Edit Operator"
        titleId="so-open"
        footer={<button type="submit">Save Changes</button>}
      >
        <div>Drawer fields</div>
      </SlideOver>,
    );

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-labelledby', 'so-open');
    await user.click(screen.getByRole('button', { name: 'Save Changes' }));
    expect(onSubmit).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    onClose.mockClear();
    rerender(
      <SlideOver open={true} onClose={onClose} busy={true} title="Busy Drawer" titleId="so-busy">
        <div>Busy</div>
      </SlideOver>,
    );
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.click(screen.getByRole('dialog'));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('opens portaled DropdownMenu on body, triggers item selection, and closes on outside click or Escape', async () => {
    const user = userEvent.setup();
    const onExport = vi.fn();
    const onPrint = vi.fn();

    render(
      <DropdownMenu
        label="Actions ▾"
        items={[
          { id: 'csv', label: 'Export CSV', onSelect: onExport },
          { id: 'print', label: 'Print', onSelect: onPrint },
          { id: 'hidden', label: 'Hidden', onSelect: vi.fn(), hidden: true },
        ]}
      />,
    );

    const trigger = screen.getByRole('button', { name: 'Actions ▾' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await user.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    const menu = screen.getByRole('menu');
    expect(menu.parentElement).toBe(document.body);
    expect(screen.queryByRole('menuitem', { name: 'Hidden' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('menuitem', { name: 'Export CSV' }));
    expect(onExport).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();

    await user.click(trigger);
    expect(screen.getByRole('menu')).toBeInTheDocument();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();

    await user.click(trigger);
    expect(screen.getByRole('menu')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('portals Modal to document.body and enforces Escape + busy close guard', () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <Modal open={true} onClose={onClose} title="Tariff Settings" titleId="modal-tariff">
        <div>Body content</div>
      </Modal>,
    );

    const dialog = screen.getByRole('dialog', { name: 'Tariff Settings' });
    expect(dialog.parentElement).toBe(document.body);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    onClose.mockClear();
    rerender(
      <Modal open={true} onClose={onClose} busy={true} title="Tariff Settings" titleId="modal-tariff">
        <div>Saving</div>
      </Modal>,
    );
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.click(screen.getByRole('dialog', { name: 'Tariff Settings' }));
    expect(onClose).not.toHaveBeenCalled();
  });
});
