import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SelectionState } from '../src/shared/types';
import { createAutoConnectScheduler, createAutoPresetReapplyScheduler } from '../src/ui/hooks';

function twoFrames(fromId: string, toId: string): SelectionState {
  return {
    kind: 'two-frames',
    fromId,
    toId,
    fromName: fromId,
    toName: toId,
    alreadyConnected: false,
  };
}

function twoFramesConnected(
  fromId: string,
  toId: string,
  existingConnectorId: string,
  existingPresetId: string,
): SelectionState {
  return {
    kind: 'two-frames',
    fromId,
    toId,
    fromName: fromId,
    toName: toId,
    alreadyConnected: true,
    existingConnectorId,
    existingPresetId,
  };
}

describe('auto-connect scheduler', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('sends connect after a two-frame selection is stable for 50ms', () => {
    vi.useFakeTimers();
    const scheduler = createAutoConnectScheduler();
    const startConnect = vi.fn(() => true);

    scheduler.update(twoFrames('frame-a', 'frame-b'), false, startConnect);

    vi.advanceTimersByTime(49);
    expect(startConnect).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(startConnect).toHaveBeenCalledTimes(1);
  });

  it('cancels pending debounce work and connects only the latest selection', () => {
    vi.useFakeTimers();
    const scheduler = createAutoConnectScheduler();
    const calls: string[] = [];

    scheduler.update(twoFrames('frame-a', 'frame-b'), false, () => {
      calls.push('first');
      return true;
    });
    vi.advanceTimersByTime(25);
    scheduler.update(twoFrames('frame-c', 'frame-d'), false, () => {
      calls.push('latest');
      return true;
    });

    vi.advanceTimersByTime(49);
    expect(calls).toEqual([]);

    vi.advanceTimersByTime(1);
    expect(calls).toEqual(['latest']);
  });

  it('lets the shortcut request connect immediately and clears pending debounce work', () => {
    vi.useFakeTimers();
    const scheduler = createAutoConnectScheduler();
    const startConnect = vi.fn(() => true);
    const selection = twoFrames('frame-a', 'frame-b');

    scheduler.update(selection, false, startConnect);
    vi.advanceTimersByTime(25);

    scheduler.requestNow(selection, startConnect);
    expect(startConnect).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(50);
    expect(startConnect).toHaveBeenCalledTimes(1);
  });
});

describe('auto-preset reapply scheduler', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('reapplies preset after 50ms when active preset differs from connected line preset', () => {
    vi.useFakeTimers();
    const scheduler = createAutoPresetReapplyScheduler();
    const requestReapply = vi.fn();

    scheduler.update(twoFramesConnected('frame-a', 'frame-b', 'line-1', 'default'), 'no', requestReapply);

    vi.advanceTimersByTime(49);
    expect(requestReapply).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(requestReapply).toHaveBeenCalledTimes(1);
    expect(requestReapply).toHaveBeenCalledWith('line-1', 'no');
  });

  it('does not reapply when active preset is already the same', () => {
    vi.useFakeTimers();
    const scheduler = createAutoPresetReapplyScheduler();
    const requestReapply = vi.fn();

    scheduler.update(twoFramesConnected('frame-a', 'frame-b', 'line-1', 'default'), 'default', requestReapply);
    vi.advanceTimersByTime(50);

    expect(requestReapply).not.toHaveBeenCalled();
  });

  it('debounces frequent active preset changes and uses only the latest preset', () => {
    vi.useFakeTimers();
    const scheduler = createAutoPresetReapplyScheduler();
    const requestReapply = vi.fn();
    const selection = twoFramesConnected('frame-a', 'frame-b', 'line-1', 'default');

    scheduler.update(selection, 'yes', requestReapply);
    vi.advanceTimersByTime(25);
    scheduler.update(selection, 'no', requestReapply);

    vi.advanceTimersByTime(49);
    expect(requestReapply).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(requestReapply).toHaveBeenCalledTimes(1);
    expect(requestReapply).toHaveBeenCalledWith('line-1', 'no');
  });
});
