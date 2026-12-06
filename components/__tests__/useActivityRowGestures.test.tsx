import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useActivityRowGestures } from '@/components/activities/useActivityRowGestures';

interface Row {
  id: string;
}

function Harness(p: {
  onSwipeVerify: (row: Row) => void;
  onLongPressSelect: (id: string) => void;
  onRowClick: (row: Row, idx: number) => void;
  canSwipeOrSelect?: boolean;
}) {
  const { getRowTouchHandlers } = useActivityRowGestures<Row>({
    onSwipeVerify: p.onSwipeVerify,
    onLongPressSelect: p.onLongPressSelect,
    onRowClick: p.onRowClick,
  });
  const rows: Row[] = [{ id: 'a' }, { id: 'b' }];
  return (
    <div>
      {rows.map((r, i) => (
        <div key={r.id} data-testid={`row-${r.id}`} {...getRowTouchHandlers(r, i, p.canSwipeOrSelect ?? true)}>
          {r.id}
        </div>
      ))}
    </div>
  );
}

function touch(x: number, y: number) {
  return { touches: [{ clientX: x, clientY: y }] };
}

function setup(canSwipeOrSelect = true) {
  const onSwipeVerify = vi.fn();
  const onLongPressSelect = vi.fn();
  const onRowClick = vi.fn();
  render(
    <Harness
      onSwipeVerify={onSwipeVerify}
      onLongPressSelect={onLongPressSelect}
      onRowClick={onRowClick}
      canSwipeOrSelect={canSwipeOrSelect}
    />,
  );
  return { onSwipeVerify, onLongPressSelect, onRowClick };
}

describe('useActivityRowGestures', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('verifies on a right swipe past the 72px threshold', () => {
    const { onSwipeVerify, onRowClick } = setup();
    const row = screen.getByTestId('row-a');
    fireEvent.touchStart(row, touch(10, 100));
    fireEvent.touchMove(row, touch(60, 102));
    fireEvent.touchMove(row, touch(100, 103));
    fireEvent.touchEnd(row);
    expect(onSwipeVerify).toHaveBeenCalledTimes(1);
    expect(onSwipeVerify).toHaveBeenCalledWith({ id: 'a' });
    expect(onRowClick).not.toHaveBeenCalled();
  });

  it('does not verify a short swipe or a mostly-vertical drag', () => {
    const { onSwipeVerify } = setup();
    const row = screen.getByTestId('row-a');
    fireEvent.touchStart(row, touch(10, 100));
    fireEvent.touchMove(row, touch(50, 102));
    fireEvent.touchEnd(row);
    fireEvent.touchStart(row, touch(10, 100));
    fireEvent.touchMove(row, touch(120, 400));
    fireEvent.touchEnd(row);
    expect(onSwipeVerify).not.toHaveBeenCalled();
  });

  it('selects on long press and still opens normally on a plain tap', () => {
    const { onLongPressSelect, onRowClick } = setup();
    const row = screen.getByTestId('row-b');
    fireEvent.touchStart(row, touch(10, 10));
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(onLongPressSelect).toHaveBeenCalledWith('b');
    fireEvent.touchEnd(row);
    // the click that follows a long press is swallowed
    fireEvent.click(row);
    expect(onRowClick).not.toHaveBeenCalled();
    // a later, genuine tap opens the row
    act(() => {
      vi.advanceTimersByTime(600);
    });
    fireEvent.click(row);
    expect(onRowClick).toHaveBeenCalledWith({ id: 'b' }, 1);
  });

  it('does not swallow the next tap after a swipe that produced no click', () => {
    // Browsers do not fire `click` after a drag, so the suppress flag must expire on its own.
    const { onSwipeVerify, onRowClick } = setup();
    const swiped = screen.getByTestId('row-a');
    fireEvent.touchStart(swiped, touch(10, 100));
    fireEvent.touchMove(swiped, touch(60, 101));
    fireEvent.touchMove(swiped, touch(110, 102));
    fireEvent.touchEnd(swiped);
    expect(onSwipeVerify).toHaveBeenCalledTimes(1);

    act(() => {
      vi.advanceTimersByTime(600);
    });
    fireEvent.click(screen.getByTestId('row-b'));
    expect(onRowClick).toHaveBeenCalledTimes(1);
    expect(onRowClick).toHaveBeenCalledWith({ id: 'b' }, 1);
  });

  it('is inert for rows that cannot be verified or selected', () => {
    const { onSwipeVerify, onLongPressSelect, onRowClick } = setup(false);
    const row = screen.getByTestId('row-a');
    fireEvent.touchStart(row, touch(10, 100));
    fireEvent.touchMove(row, touch(60, 101));
    fireEvent.touchMove(row, touch(120, 102));
    act(() => {
      vi.advanceTimersByTime(600);
    });
    fireEvent.touchEnd(row);
    fireEvent.click(row);
    expect(onSwipeVerify).not.toHaveBeenCalled();
    expect(onLongPressSelect).not.toHaveBeenCalled();
    expect(onRowClick).toHaveBeenCalledTimes(1);
  });
});
