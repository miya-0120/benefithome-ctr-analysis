import { afterEach, describe, expect, it, vi } from 'vitest';
import { SEED_PRESETS } from '../src/shared/types';
import { makeStubNode } from './__mocks__/figma';

function frameNode(id: string): FrameNode {
  const node = makeStubNode('FRAME', id, id);
  Object.assign(node, {
    absoluteBoundingBox: { x: 0, y: 0, width: 100, height: 100 },
  });
  return node as unknown as FrameNode;
}

async function loadControllerForPageChanged() {
  vi.resetModules();

  const postMessage = vi.fn();
  const sendSelectionState = vi.fn();
  const createLineFromSeed = vi.fn(async () => ({
    ok: false as const,
    reason: 'page_changed' as const,
    message: '페이지가 바뀌어 선 생성을 취소했어요. 다시 시도해 주세요',
  }));
  const prepareSeedPageAccess = vi.fn(async () => undefined);
  const getSeedState = vi.fn(() => 'ready');
  const getCurrentSeedFrame = vi.fn(() => null);

  let connecting = false;
  const from = frameNode('frame-a');
  const to = frameNode('frame-b');

  vi.doMock('../src/main/line-creator', () => ({
    createLineFromSeed,
  }));
  vi.doMock('../src/main/selection-controller', () => ({
    validateSelectionForConnect: vi.fn(() => ({ ok: true, from, to })),
    sendSelectionState,
  }));
  vi.doMock('../src/main/state', () => ({
    getIsConnecting: vi.fn(() => connecting),
    setIsConnecting: vi.fn((next: boolean) => {
      connecting = next;
    }),
    getActivePreset: vi.fn(() => ({ ...SEED_PRESETS[0] })),
    getPresets: vi.fn(() => []),
  }));
  vi.doMock('../src/main/seed-manager', () => ({
    getCurrentSeedFrame,
    getSeedState,
    prepareSeedPageAccess,
    removeSeed: vi.fn(async () => false),
    revealSeedPage: vi.fn(),
    ensureConnectorOnPage: vi.fn(),
  }));
  vi.doMock('../src/main/node-access', () => ({
    getNodeByIdSafe: vi.fn(async () => ({ error: 'not_found' as const })),
  }));

  vi.stubGlobal('figma', {
    ui: { postMessage },
    currentPage: { selection: [] },
  });

  const controller = await import('../src/main/connect-controller');
  return {
    controller,
    postMessage,
    prepareSeedPageAccess,
    getSeedState,
    getCurrentSeedFrame,
    sendSelectionState,
    createLineFromSeed,
  };
}

describe('connect-controller PAGE_CHANGED handling', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('broadcasts seed state, forces selection sync, shows toast, and sends create-failed ack', async () => {
    const {
      controller,
      postMessage,
      prepareSeedPageAccess,
      getSeedState,
      getCurrentSeedFrame,
      sendSelectionState,
      createLineFromSeed,
    } = await loadControllerForPageChanged();

    await controller.handleConnectFrames({
      type: 'connect-frames',
      requestId: 'req-page-changed',
    });
    await Promise.resolve();

    expect(createLineFromSeed).toHaveBeenCalledTimes(1);
    expect(prepareSeedPageAccess).toHaveBeenCalledTimes(1);
    expect(getSeedState).toHaveBeenCalledTimes(1);
    expect(getCurrentSeedFrame).toHaveBeenCalledTimes(1);
    expect(sendSelectionState).toHaveBeenCalledWith({ force: true });
    expect(postMessage).toHaveBeenCalledWith({
      type: 'toast',
      message: '페이지가 바뀌어 선 생성을 취소했어요. 다시 시도해 주세요',
      isError: true,
    });
    expect(postMessage).toHaveBeenCalledWith({
      type: 'connect-frames-result',
      ok: false,
      requestId: 'req-page-changed',
      reason: 'create-failed',
    });
  });
});
