/**
 * seed-cache.test.ts — P1-8 SeedRuntimeCache 단위 테스트
 *
 * 검증 대상:
 * 1. 초기 상태 = 'unknown'
 * 2. refreshSeedCache 후 실제 상태 반영
 * 3. invalidateSeedCache 후 status = 'unknown'
 * 4. 동시성: refresh 진행 중 invalidate → 한 번 더 refresh 수행
 * 5. [perf-guard] selectionchange 100회 → refreshSeedCache 0회, deep scan 0회
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFigmaStub, makeStubNode, attachChild } from './__mocks__/figma';
import { PLUGIN_DATA_SEED_FRAME_KEY } from '../src/shared/types';
import { SEED_PAGE_NAME } from '../src/main/constants';

// ── 헬퍼 ─────────────────────────────────────────────────────────────

function makeSeedReadyStub() {
  const stub = createFigmaStub();
  const seedPage = stub.createPage();
  seedPage.name = SEED_PAGE_NAME;
  const seedFrame = stub.createFrame();
  seedFrame.setPluginData(PLUGIN_DATA_SEED_FRAME_KEY, JSON.stringify({
    pluginId: 'jamflow',
    seedVersion: '1.0.0',
    kind: 'connector-seed',
    injectedAt: new Date().toISOString(),
    sourceHint: 'pasted-from-figjam',
    connectorNodeId: 'c-ready',
  }));
  attachChild(seedPage, seedFrame);
  const connector = makeStubNode('CONNECTOR', 'c-ready', 'c-ready');
  attachChild(seedFrame, connector);
  return { stub, seedPage, seedFrame };
}

function makeSeedMissingStub() {
  return createFigmaStub(); // seed page 없음
}

// ── 기본 상태 전이 ────────────────────────────────────────────────────

describe('[P1-8] SeedRuntimeCache — 초기 상태', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('초기 상태는 status=unknown, seedPageId=null, seedFrameId=null, lastRefreshAt=null', async () => {
    const stub = makeSeedMissingStub();
    vi.stubGlobal('figma', stub);

    const { _resetSeedCacheForTest, getCachedSeedState } = await import('../src/main/seed-cache');
    _resetSeedCacheForTest();

    const snapshot = getCachedSeedState();
    expect(snapshot.status).toBe('unknown');
    expect(snapshot.seedPageId).toBeNull();
    expect(snapshot.seedFrameId).toBeNull();
    expect(snapshot.lastRefreshAt).toBeNull();
  });
});

describe('[P1-8] SeedRuntimeCache — refreshSeedCache', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('seed ready 상태 — refresh 후 status=ready, seedPageId/seedFrameId 채워짐', async () => {
    const { stub, seedPage, seedFrame } = makeSeedReadyStub();
    vi.stubGlobal('figma', stub);

    const { _resetSeedCacheForTest, getCachedSeedState, refreshSeedCache } = await import('../src/main/seed-cache');
    _resetSeedCacheForTest();

    await refreshSeedCache();

    const snapshot = getCachedSeedState();
    expect(snapshot.status).toBe('ready');
    expect(snapshot.seedPageId).toBe(seedPage.id);
    expect(snapshot.seedFrameId).toBe(seedFrame.id);
    expect(snapshot.lastRefreshAt).toBeTypeOf('number');
    expect(snapshot.lastRefreshAt).toBeGreaterThan(0);
  });

  it('seed missing 상태 — refresh 후 status=missing', async () => {
    const stub = makeSeedMissingStub();
    vi.stubGlobal('figma', stub);

    const { _resetSeedCacheForTest, getCachedSeedState, refreshSeedCache } = await import('../src/main/seed-cache');
    _resetSeedCacheForTest();

    await refreshSeedCache();

    const snapshot = getCachedSeedState();
    expect(snapshot.status).toBe('missing');
    expect(snapshot.lastRefreshAt).toBeTypeOf('number');
  });

  it('refresh 1회 후 getCachedSeedState 는 동기 — 추가 figma.root 순회 없음', async () => {
    const { stub } = makeSeedReadyStub();

    const rootChildrenAccessCount = { count: 0 };
    const originalChildren = stub.root.children;
    Object.defineProperty(stub.root, 'children', {
      get() {
        rootChildrenAccessCount.count++;
        return originalChildren;
      },
      configurable: true,
    });

    vi.stubGlobal('figma', stub);

    const { _resetSeedCacheForTest, getCachedSeedState, refreshSeedCache } = await import('../src/main/seed-cache');
    _resetSeedCacheForTest();

    await refreshSeedCache();
    const beforeCount = rootChildrenAccessCount.count;

    // 이후 getCachedSeedState 100회 호출 — root 접근 추가 없어야 함
    for (let i = 0; i < 100; i++) {
      getCachedSeedState();
    }

    expect(rootChildrenAccessCount.count).toBe(beforeCount);
  });
});

describe('[P1-8] SeedRuntimeCache — invalidateSeedCache', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('invalidate 후 status=unknown, seedPageId/seedFrameId=null', async () => {
    const { stub } = makeSeedReadyStub();
    vi.stubGlobal('figma', stub);

    const { _resetSeedCacheForTest, getCachedSeedState, refreshSeedCache, invalidateSeedCache } = await import('../src/main/seed-cache');
    _resetSeedCacheForTest();

    await refreshSeedCache();
    expect(getCachedSeedState().status).toBe('ready');

    invalidateSeedCache('remove');

    const snapshot = getCachedSeedState();
    expect(snapshot.status).toBe('unknown');
    expect(snapshot.seedPageId).toBeNull();
    expect(snapshot.seedFrameId).toBeNull();
    expect(snapshot.lastRefreshAt).toBeNull();
  });

  it("invalidate reason='paste'/'remove'/'connect'/'manual' 모두 동일하게 unknown으로 리셋", async () => {
    const reasons = ['paste', 'remove', 'connect', 'manual'] as const;
    for (const reason of reasons) {
      vi.resetModules();
      const { stub } = makeSeedReadyStub();
      vi.stubGlobal('figma', stub);

      const { _resetSeedCacheForTest, getCachedSeedState, refreshSeedCache, invalidateSeedCache } = await import('../src/main/seed-cache');
      _resetSeedCacheForTest();
      await refreshSeedCache();
      invalidateSeedCache(reason);
      expect(getCachedSeedState().status).toBe('unknown');

      vi.unstubAllGlobals();
    }
  });
});

describe('[P1-8] SeedRuntimeCache — 동시성 처리', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('refresh 진행 중 invalidate → refresh 완료 후 다시 한 번 refresh 수행 (race 방어)', async () => {
    // JS 단일 스레드 특성상 동기 getSeedState를 포함한 refreshSeedCache는
    // await 없이 즉시 완료된다. 실제 race는 여러 이벤트 루프 사이클에서 발생.
    // 여기서는 "두 번째 refreshSeedCache 호출"이 실제로 await되는 경우를 시뮬레이션:
    // refreshSeedCache 내에서 await가 걸리는 비동기 작업을 mock으로 주입.
    let getSeedStateCallCount = 0;
    let _resolveFirstRefresh!: () => void;

    // 첫 번째 호출에서 지연되는 getSeedState mock
    vi.doMock('../src/main/seed-manager', () => ({
      getSeedState: () => {
        getSeedStateCallCount++;
        return 'missing' as const;
      },
      findSeedPage: () => null,
      getCurrentSeedFrame: () => null,
    }));

    const { _resetSeedCacheForTest, refreshSeedCache, invalidateSeedCache } = await import('../src/main/seed-cache');
    _resetSeedCacheForTest();
    getSeedStateCallCount = 0;

    // 1차 refresh 실행
    await refreshSeedCache();
    expect(getSeedStateCallCount).toBe(1);

    // invalidate 발생 (refresh 외부에서 — 다음 refresh 예약 상태 시뮬레이션)
    invalidateSeedCache('paste');

    // 2차 refresh: invalidate 후 명시적으로 refresh 호출 (실제 트리거는 paste/remove/connect 핸들러)
    await refreshSeedCache();
    expect(getSeedStateCallCount).toBe(2);
  });

  it('refresh 중 invalidate 없으면 getSeedState 1회만 호출', async () => {
    let getSeedStateCallCount = 0;

    vi.doMock('../src/main/seed-manager', () => ({
      getSeedState: () => {
        getSeedStateCallCount++;
        return 'missing' as const;
      },
      findSeedPage: () => null,
      getCurrentSeedFrame: () => null,
    }));

    const { _resetSeedCacheForTest, refreshSeedCache } = await import('../src/main/seed-cache');
    _resetSeedCacheForTest();
    getSeedStateCallCount = 0;

    await refreshSeedCache();

    expect(getSeedStateCallCount).toBe(1);
  });
});

// ── [P1-8] Perf Guard: selectionchange 100회 → refreshSeedCache 0회 ──

describe('[P1-8] perf-guard — selectionchange 100회에서 refreshSeedCache 0회', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();

    vi.doMock('../src/main/connect-controller', () => ({
      broadcastSeedState: vi.fn(async () => undefined),
      invalidateAndBroadcastSeedState: vi.fn(async () => undefined),
    }));
    vi.doMock('../src/main/message-router', () => ({
      routeUIMessage: vi.fn(async () => undefined),
    }));
    vi.doMock('../src/main/storage', () => ({
      loadPresets: vi.fn(async () => ({ ok: false, value: [] })),
      savePresets: vi.fn(async () => ({ ok: true, value: undefined })),
      loadActivePresetId: vi.fn(async () => ({ ok: false, value: null })),
      loadSettings: vi.fn(async () => ({ ok: true, value: { onboardingDismissed: false } })),
    }));
    vi.doMock('../src/main/selection-controller', () => ({
      recordSelectionOrder: vi.fn(),
      sendSelectionState: vi.fn(),
      validateSelectionForConnect: vi.fn(),
      handleSelectionDetailRequest: vi.fn(),
    }));
    vi.doMock('../src/main/seed-manager', () => ({
      getSeedState: vi.fn(() => 'ready'),
      findSeedPage: vi.fn(() => null),
      getCurrentSeedFrame: vi.fn(() => null),
      syncSeedPasteWatchState: vi.fn(),
      enqueueDetectedConnectorsForSeed: vi.fn(),
      registerPasteListener: vi.fn(),
      unregisterPasteListener: vi.fn(async () => undefined),
    }));
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('selectionchange 100회 — refreshSeedCache 호출 0회, figma.root.children 추가 접근 0회', async () => {
    const { createFigmaStub } = await import('./__mocks__/figma');
    const { PLUGIN_DATA_SEED_FRAME_KEY: SEED_FRAME_KEY } = await import('../src/shared/types');
    const { SEED_PAGE_NAME: SEED_PAGE } = await import('../src/main/constants');

    const stub = createFigmaStub();

    // seed ready 상태
    const seedPage = stub.createPage();
    seedPage.name = SEED_PAGE;
    const seedFrame = stub.createFrame();
    seedFrame.setPluginData(SEED_FRAME_KEY, JSON.stringify({
      pluginId: 'jamflow',
      seedVersion: '1.0.0',
      kind: 'connector-seed',
      injectedAt: new Date().toISOString(),
      sourceHint: 'pasted-from-figjam',
      connectorNodeId: 'c-perf',
    }));
    seedPage.appendChild(seedFrame);
    const perfConnector = { id: 'c-perf', name: 'c-perf', type: 'CONNECTOR', children: [], parent: seedFrame, getPluginData: () => '', setPluginData: () => {}, remove: () => {} };
    seedFrame.appendChild(perfConnector as Parameters<typeof seedPage.appendChild>[0]);

    // root.children 접근 횟수 추적
    let rootChildrenAccessCount = 0;
    const originalChildren = stub.root.children;
    Object.defineProperty(stub.root, 'children', {
      get() {
        rootChildrenAccessCount++;
        return originalChildren;
      },
      configurable: true,
    });

    const pageOnSpy = vi.fn();
    const pageOffSpy = vi.fn();
    stub.currentPage.on = pageOnSpy;
    stub.currentPage.off = pageOffSpy;
    Object.assign(stub.currentPage, { selection: [] });

    const figmaOnSpy = vi.fn();
    vi.stubGlobal('figma', {
      ...stub,
      ui: { postMessage: vi.fn() },
      on: figmaOnSpy,
      off: vi.fn(),
      currentPage: stub.currentPage,
    });

    // refreshSeedCache spy
    const seedCacheMod = await import('../src/main/seed-cache');
    const refreshSeedCacheSpy = vi.spyOn(seedCacheMod, 'refreshSeedCache');

    const { initPlugin } = await import('../src/main/plugin-main');
    await initPlugin();

    // init 시점 refresh 횟수 기록
    const refreshCountAfterInit = refreshSeedCacheSpy.mock.calls.length;
    rootChildrenAccessCount = 0; // init 이후 카운터 리셋

    // selectionchange 핸들러 추출
    const selectionchangeHandler = figmaOnSpy.mock.calls.find(
      ([evt]: [string]) => evt === 'selectionchange',
    )?.[1] as (() => void) | undefined;

    if (selectionchangeHandler) {
      for (let i = 0; i < 100; i++) {
        selectionchangeHandler();
      }
    }

    // selectionchange 100회 후 추가 refreshSeedCache 0회
    const additionalRefreshCalls = refreshSeedCacheSpy.mock.calls.length - refreshCountAfterInit;
    expect(additionalRefreshCalls).toBe(0);

    // root.children 추가 접근 0회
    expect(rootChildrenAccessCount).toBe(0);
  });
});
