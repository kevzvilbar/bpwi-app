import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, describe, expect, it } from 'vitest';
import PumpFrequencyReadout from '@/components/pump/PumpFrequencyReadout';
import { buildPumpFreqTimeline, summarizeLatest } from '@/lib/pump-freq-timeline';

const SPECS = [
  { key: 'a', label: 'Raw Pump' },
  { key: 'b', label: 'Distribution Pump' },
];
const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
const timeline = buildPumpFreqTimeline(
  [
    { id: '1', at: hoursAgo(30), details: { a: 57, b: 45 } },
    { id: '2', at: hoursAgo(20), details: { a: 57, b: 0 } },
    { id: '3', at: hoursAgo(3), details: { a: 55, b: 42 } },
  ],
  SPECS,
);

beforeAll(() => {
  // jsdom has no <dialog> modal support.
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});

function renderReadout() {
  return render(
    <PumpFrequencyReadout
      timeline={timeline}
      latest={summarizeLatest(timeline)}
      title="Pavia Plant · pump frequency"
      controls={<button type="button">Range control</button>}
    />,
  );
}

describe('pump frequency UI', () => {
  it('shows the latest value, how far it moved and a stopped flag per pump', () => {
    renderReadout();
    expect(screen.getByText('55 Hz')).toBeInTheDocument();
    expect(screen.getByText('42 Hz')).toBeInTheDocument();
    expect(screen.getByText(/▼ 2 Hz since previous/)).toBeInTheDocument();
    expect(screen.getByText(/▲ 42 Hz since previous/)).toBeInTheDocument();
    expect(screen.getByText('0 Hz means the pump was stopped at that reading.')).toBeInTheDocument();
  });

  it('lets you isolate a pump but never hide them all', async () => {
    const user = userEvent.setup();
    renderReadout();
    const chart = () => screen.getByRole('img', { name: /Set frequency over time/ });
    expect(chart()).toHaveAccessibleName(/Raw Pump, Distribution Pump/);
    const group = screen.getByRole('group', { name: 'Pumps shown' });
    await user.click(within(group).getByRole('button', { name: /Distribution Pump/ }));
    expect(chart()).toHaveAccessibleName(/for Raw Pump\./);
    await user.click(within(group).getByRole('button', { name: /Raw Pump/ }));
    expect(chart()).toHaveAccessibleName(/for Raw Pump\./); // last one stays on
    expect(within(group).getByRole('button', { name: /Raw Pump/ })).toHaveAttribute('aria-pressed', 'true');
  });

  it('reads exact values with the arrow keys, including stopped pumps', () => {
    renderReadout();
    const svg = screen.getByRole('img', { name: /Set frequency over time/ });
    fireEvent.keyDown(svg, { key: 'ArrowRight' }); // from "nothing" to the last reading
    expect(screen.getByRole('status')).toHaveTextContent(/Raw Pump 55 Hz, Distribution Pump 42 Hz/);
    fireEvent.keyDown(svg, { key: 'ArrowLeft' });
    expect(screen.getByRole('status')).toHaveTextContent(/Raw Pump 57 Hz, Distribution Pump stopped/);
    fireEvent.keyDown(svg, { key: 'Escape' });
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('expands to a dialog with the same range controls, CSV export and close', async () => {
    const user = userEvent.setup();
    renderReadout();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Expand' }));
    const dialog = screen.getByRole('dialog', { name: 'Pavia Plant · pump frequency' });
    expect(within(dialog).getByRole('button', { name: 'Range control' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Download CSV' })).toBeInTheDocument();
    expect(within(dialog).getByRole('img', { name: /Set frequency over time/ })).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('offers no Expand button when there is nothing to chart', () => {
    const empty = buildPumpFreqTimeline([], SPECS);
    render(<PumpFrequencyReadout timeline={empty} latest={summarizeLatest(empty)} />);
    expect(screen.queryByRole('button', { name: 'Expand' })).not.toBeInTheDocument();
    expect(screen.getByText('No readings in this period.')).toBeInTheDocument();
  });
});
