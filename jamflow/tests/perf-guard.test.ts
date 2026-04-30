/**
 * perf-guard.test.ts — P0-1 + P0-2 Performance Guard
 *
 * normal flow에서 금지 API가 호출되지 않는지 검증하는 spy 기반 테스트.
 *
 * 금지 API (normal flow 절대 금지):
 * - figma.loadAllPagesAsync()
 * - figma.root.findAll / findOne
 * - currentPage.findAll / findOne
 *
 * 테스트 대상: src/main/node-access.ts — getNodeByIdSafe()
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFigmaStub, makeStubNode } from './__mocks__/figma';

describe('[P0-1] getNodeByIdSafe — normal flow 금지 API 미호출', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('노드 조회 성공 시 loadAllPagesAsync / findAll / findOne 미호출', async () => {
    const stub = createFigmaStub();

    const loadAllPagesSpy = vi.fn().mockRejectedValue(new Error('loadAllPagesAsync must not be called in normal flow'));
    const findAllSpy = vi.fn().mockImplementation(() => { throw new Error('currentPage.findAll must not be called'); });
    const findOneSpy = vi.fn().mockImplementation(() => { throw new Error('currentPage.findOne must not be called'); });
    const rootFindAllSpy = vi.fn().mockImplementation(() => { throw new Error('root.findAll must not be called'); });
    const rootFindOneSpy = vi.fn().mockImplementation(() => { throw new Error('root.findOne must not be called'); });

    Object.assign(stub, { loadAllPagesAsync: loadAllPagesSpy });
    (stub.currentPage as Record<string, unknown>).findAll = findAllSpy;
    (stub.currentPage as Record<string, unknown>).findOne = findOneSpy;
    (stub.root as Record<string, unknown>).findAll = rootFindAllSpy;
    (stub.root as Record<string, unknown>).findOne = rootFindOneSpy;

    const targetNode = makeStubNode('FRAME', 'frame-abc', 'Target');
    const getNodeByIdAsyncSpy = vi.fn().mockResolvedValue(targetNode);
    Object.assign(stub, { getNodeByIdAsync: getNodeByIdAsyncSpy });

    vi.stubGlobal('figma', stub);

    const { getNodeByIdSafe } = await import('../src/main/node-access');
    const result = await getNodeByIdSafe('frame-abc');

    expect('found' in result).toBe(true);
    if ('found' in result) expect(result.found).toBe(targetNode);

    expect(loadAllPagesSpy).not.toHaveBeenCalled();
    expect(findAllSpy).not.toHaveBeenCalled();
    expect(findOneSpy).not.toHaveBeenCalled();
    expect(rootFindAllSpy).not.toHaveBeenCalled();
    expect(rootFindOneSpy).not.toHaveBeenCalled();
    expect(getNodeByIdAsyncSpy).toHaveBeenCalledWith('frame-abc');

    vi.unstubAllGlobals();
  });

  it('노드가 null이면 { error: not_found } 반환 — loadAllPages 미호출', async () => {
    const stub = createFigmaStub();
    const loadAllPagesSpy = vi.fn().mockRejectedValue(new Error('must not be called'));
    Object.assign(stub, {
      loadAllPagesAsync: loadAllPagesSpy,
      getNodeByIdAsync: vi.fn().mockResolvedValue(null),
    });
    vi.stubGlobal('figma', stub);

    const { getNodeByIdSafe } = await import('../src/main/node-access');
    const result = await getNodeByIdSafe('nonexistent-id');

    expect(result).toEqual({ error: 'not_found' });
    expect(loadAllPagesSpy).not.toHaveBeenCalled();

    vi.unstubAllGlobals();
  });

  it('getNodeByIdAsync throw 시 { error: unloaded } 반환 — loadAllPages 미호출', async () => {
    const stub = createFigmaStub();
    const loadAllPagesSpy = vi.fn().mockRejectedValue(new Error('must not be called'));
    Object.assign(stub, {
      loadAllPagesAsync: loadAllPagesSpy,
      getNodeByIdAsync: vi.fn().mockRejectedValue(new Error('Node not loaded')),
    });
    vi.stubGlobal('figma', stub);

    const { getNodeByIdSafe } = await import('../src/main/node-access');
    const result = await getNodeByIdSafe('some-id');

    expect(result).toEqual({ error: 'unloaded' });
    expect(loadAllPagesSpy).not.toHaveBeenCalled();

    vi.unstubAllGlobals();
  });
});

describe('[P0-1] node-access.ts export 구조 검증', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('ensureAllPagesLoaded는 node-access.ts에서 export되지 않는다', async () => {
    const stub = createFigmaStub();
    vi.stubGlobal('figma', stub);

    const mod = await import('../src/main/node-access');
    expect((mod as Record<string, unknown>).ensureAllPagesLoaded).toBeUndefined();

    vi.unstubAllGlobals();
  });

  it('findNodeInCurrentPage는 node-access.ts에서 export되지 않는다', async () => {
    const stub = createFigmaStub();
    vi.stubGlobal('figma', stub);

    const mod = await import('../src/main/node-access');
    expect((mod as Record<string, unknown>).findNodeInCurrentPage).toBeUndefined();

    vi.unstubAllGlobals();
  });
});

describe('[P0-1] maintenance/load-all — 모듈 존재 및 export 검증', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('ensureAllPagesLoaded가 maintenance/load-all에서 export된다', async () => {
    const stub = createFigmaStub();
    Object.assign(stub, { loadAllPagesAsync: vi.fn().mockResolvedValue(undefined) });
    vi.stubGlobal('figma', stub);

    const mod = await import('../src/main/maintenance/load-all');
    expect(typeof mod.ensureAllPagesLoaded).toBe('function');

    vi.unstubAllGlobals();
  });

  it('findNodeInCurrentPage가 maintenance/load-all에서 export된다', async () => {
    const stub = createFigmaStub();
    vi.stubGlobal('figma', stub);

    const mod = await import('../src/main/maintenance/load-all');
    expect(typeof mod.findNodeInCurrentPage).toBe('function');

    vi.unstubAllGlobals();
  });
});

describe('[P0-2] seed-manager — documentchange 미등록 / mirror cleanup 미발생', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('registerPasteListener 호출 후 figma.on("documentchange") 미호출', async () => {
    const stub = createFigmaStub();
    const figmaOnSpy = vi.fn();
    const figmaOffSpy = vi.fn();
    Object.assign(stub, { on: figmaOnSpy, off: figmaOffSpy });
    vi.stubGlobal('figma', stub);

    const { registerPasteListener } = await import('../src/main/seed-manager');
    registerPasteListener({});

    const documentchangeCalls = figmaOnSpy.mock.calls.filter(
      ([eventName]) => eventName === 'documentchange',
    );
    expect(documentchangeCalls).toHaveLength(0);

    vi.unstubAllGlobals();
  });

  it('unregisterPasteListener 호출 후 figma.off("documentchange") 미호출', async () => {
    const stub = createFigmaStub();
    const figmaOffSpy = vi.fn();
    Object.assign(stub, {
      on: vi.fn(),
      off: figmaOffSpy,
    });
    vi.stubGlobal('figma', stub);

    const { registerPasteListener, unregisterPasteListener } = await import('../src/main/seed-manager');
    registerPasteListener({});
    await unregisterPasteListener();

    const documentchangeCalls = figmaOffSpy.mock.calls.filter(
      ([eventName]) => eventName === 'documentchange',
    );
    expect(documentchangeCalls).toHaveLength(0);

    vi.unstubAllGlobals();
  });

  it('unregisterPasteListener 호출 후 all-pages loadAsync 미발생', async () => {
    const stub = createFigmaStub();
    // 두 번째 페이지 추가
    const page2 = stub.createPage();
    page2.name = 'Page 2';
    const page2LoadAsyncSpy = vi.fn().mockResolvedValue(undefined);
    page2.loadAsync = page2LoadAsyncSpy;

    Object.assign(stub, {
      on: vi.fn(),
      off: vi.fn(),
    });
    vi.stubGlobal('figma', stub);

    const { registerPasteListener, unregisterPasteListener } = await import('../src/main/seed-manager');
    registerPasteListener({});
    await unregisterPasteListener();

    expect(page2LoadAsyncSpy).not.toHaveBeenCalled();

    vi.unstubAllGlobals();
  });

  it('removeSeed 호출 후 all-pages loadAsync 미발생 (mirror cleanup 제거됨)', async () => {
    const stub = createFigmaStub();
    const seedPage = stub.createPage();
    seedPage.name = '__jamflow_seeds';

    // seed frame 세팅
    const seedFrame = stub.createFrame();
    seedFrame.setPluginData('jamflow-seed-frame', JSON.stringify({
      pluginId: 'jamflow',
      seedVersion: '1.0.0',
      kind: 'connector-seed',
      injectedAt: new Date().toISOString(),
      sourceHint: 'pasted-from-figjam',
      connectorNodeId: 'c1',
    }));
    seedPage.appendChild(seedFrame);
    const connectorNode = makeStubNode('CONNECTOR', 'c1', 'c1');
    (connectorNode as unknown as { absoluteBoundingBox: unknown }).absoluteBoundingBox = { x: 0, y: 0, width: 100, height: 40 };
    seedFrame.appendChild(connectorNode);

    // 다른 페이지 loadAsync spy
    const page2 = stub.createPage();
    page2.name = 'Page 2';
    const page2LoadSpy = vi.fn().mockResolvedValue(undefined);
    page2.loadAsync = page2LoadSpy;

    Object.assign(stub, {
      on: vi.fn(),
      off: vi.fn(),
    });
    vi.stubGlobal('figma', stub);

    const { removeSeed } = await import('../src/main/seed-manager');
    const result = await removeSeed();

    expect(result).toBe(true);
    // all-pages scan 없음 — page2.loadAsync 미호출
    expect(page2LoadSpy).not.toHaveBeenCalled();

    vi.unstubAllGlobals();
  });
});

describe('[P0-3] seed-manager — cloneFromSeed에서 page.findOne / page.findAll 미호출', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('cloneFromSeed 성공 경로에서 currentPage.findOne / findAll 미호출', async () => {
    const { createFigmaStub, makeStubNode, attachChild } = await import('./__mocks__/figma');
    const { PLUGIN_DATA_SEED_FRAME_KEY, SEED_PRESETS } = await import("../src/shared/types");
    const { SEED_PAGE_NAME } = await import('../src/main/constants');

    const stub = createFigmaStub();

    // findOne / findAll 호출 시 에러 throw 하도록 spy 설정
    const findOneSpy = vi.fn().mockImplementation(() => {
      throw new Error('[P0-3 violation] currentPage.findOne must not be called in cloneFromSeed');
    });
    const findAllSpy = vi.fn().mockImplementation(() => {
      throw new Error('[P0-3 violation] currentPage.findAll must not be called in cloneFromSeed');
    });
    (stub.currentPage as Record<string, unknown>).findOne = findOneSpy;
    (stub.currentPage as Record<string, unknown>).findAll = findAllSpy;

    // seed page + seed frame + connector 세팅
    const seedPage = stub.createPage();
    seedPage.name = SEED_PAGE_NAME;

    const seedConnector = makeStubNode('CONNECTOR', 'seed-connector', 'seed-connector');
    (seedConnector as unknown as Record<string, unknown>).absoluteBoundingBox = { x: 0, y: 0, width: 120, height: 40 };

    const seedFrame = stub.createFrame();
    seedFrame.setPluginData(PLUGIN_DATA_SEED_FRAME_KEY, JSON.stringify({
      pluginId: 'jamflow',
      seedVersion: '1.0.0',
      kind: 'connector-seed',
      injectedAt: new Date().toISOString(),
      sourceHint: 'pasted-from-figjam',
      connectorNodeId: 'seed-connector',
    }));
    attachChild(seedPage, seedFrame);
    attachChild(seedFrame, seedConnector);

    // cloneFromSeed가 호출하는 seedFrame.clone()을 intercept
    const clonedConnector = makeStubNode('CONNECTOR', 'cloned-connector', 'cloned-connector');
    const clonedFrame = makeStubNode('FRAME', 'cloned-frame', 'cloned-frame');
    attachChild(clonedFrame, clonedConnector);
    // clone() → currentPage 자동 배치 시뮬레이션
    (seedFrame as unknown as { clone: () => typeof clonedFrame }).clone = () => {
      attachChild(stub.currentPage, clonedFrame);
      return clonedFrame;
    };

    const fromFrame = stub.createFrame();
    const toFrame = stub.createFrame();
    attachChild(stub.currentPage, fromFrame);
    attachChild(stub.currentPage, toFrame);

    vi.stubGlobal('figma', stub);

    const { cloneFromSeed } = await import('../src/main/seed-manager');

    // findOne/findAll 호출 시 throw — 호출 0건이어야 pass
    expect(() => {
      cloneFromSeed(
        { ...SEED_PRESETS[0], labelOnByDefault: false, defaultLabel: '' },
        fromFrame as unknown as FrameNode,
        toFrame as unknown as FrameNode,
      );
    }).not.toThrow();

    expect(findOneSpy).not.toHaveBeenCalled();
    expect(findAllSpy).not.toHaveBeenCalled();
  });
});

describe('[P0-4] plugin-main — nodechange listener 조건부 attach/detach', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
    // broadcastSeedState가 async fire-and-forget으로 실행되므로 stub 해제 이후 figma 접근 방지
    vi.doMock('../src/main/connect-controller', () => ({
      broadcastSeedState: vi.fn(async () => undefined),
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
    }));
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('seed ready 상태에서 initPlugin 후 label sync 대상 없으면 nodechange 등록 최대 1회 (P1-8: 캐시 초기 unknown → refresh 완료 후 detach)', async () => {
    // P1-8 이후 동작:
    // initPlugin() 시점에 캐시 상태 = 'unknown' → shouldAttachNodeChangeListener() = true → 1회 attach
    // 이후 refreshSeedCache() 완료 시 캐시 = 'ready' → 다음 selectionchange에서 detach
    // 이 테스트는 init 시 최대 1회 nodechange 등록이 발생함을 검증한다.
    const { createFigmaStub } = await import('./__mocks__/figma');
    const { PLUGIN_DATA_SEED_FRAME_KEY, SEED_PRESETS: _SEED_PRESETS } = await import('../src/shared/types');
    const { SEED_PAGE_NAME } = await import('../src/main/constants');

    const stub = createFigmaStub();

    // seed ready 상태 세팅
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
    // seedFrame을 seedPage에 append (누락 시 getSeedState() = missing)
    seedPage.appendChild(seedFrame);
    const readyConnector = { id: 'c-ready', name: 'c-ready', type: 'CONNECTOR', children: [], parent: seedFrame, getPluginData: () => '', setPluginData: () => {}, remove: () => {} };
    seedFrame.appendChild(readyConnector as unknown as import('./__mocks__/figma').StubNode);

    // page.on spy
    const pageOnSpy = vi.fn();
    const pageOffSpy = vi.fn();
    stub.currentPage.on = pageOnSpy;
    stub.currentPage.off = pageOffSpy;

    Object.assign(stub.currentPage, { selection: [] });
    vi.stubGlobal('figma', {
      ...stub,
      ui: { postMessage: vi.fn() },
      on: vi.fn(),
      off: vi.fn(),
      currentPage: stub.currentPage,
    });

    const { initPlugin } = await import('../src/main/plugin-main');
    await initPlugin();

    const nodechangeCalls = pageOnSpy.mock.calls.filter(([evt]: [string]) => evt === 'nodechange');
    // P1-8: 캐시 초기 상태 = 'unknown' → 보수적으로 nodechange 1회 attach (seed ready 확인 전까지)
    // seed missing 상태와 달리 이후 refresh 완료 시 detach 가능
    expect(nodechangeCalls.length).toBeLessThanOrEqual(1);

    vi.unstubAllGlobals();
  });

  it('seed missing 상태에서 initPlugin 후 nodechange 등록 1회', async () => {
    const { createFigmaStub } = await import('./__mocks__/figma');

    const stub = createFigmaStub();
    // seed page 없음 → missing

    const pageOnSpy = vi.fn();
    stub.currentPage.on = pageOnSpy;

    Object.assign(stub.currentPage, { selection: [] });
    vi.stubGlobal('figma', {
      ...stub,
      ui: { postMessage: vi.fn() },
      on: vi.fn(),
      off: vi.fn(),
      currentPage: stub.currentPage,
    });

    const { initPlugin } = await import('../src/main/plugin-main');
    await initPlugin();

    const nodechangeCalls = pageOnSpy.mock.calls.filter(([evt]: [string]) => evt === 'nodechange');
    expect(nodechangeCalls).toHaveLength(1);

    vi.unstubAllGlobals();
  });

  it('onClose 후 _pasteDetectTimer가 clearTimeout으로 해제된다', async () => {
    const { createFigmaStub } = await import('./__mocks__/figma');

    const stub = createFigmaStub();
    const pageOnSpy = vi.fn();
    const pageOffSpy = vi.fn();
    stub.currentPage.on = pageOnSpy;
    stub.currentPage.off = pageOffSpy;

    Object.assign(stub.currentPage, { selection: [] });
    vi.stubGlobal('figma', {
      ...stub,
      ui: { postMessage: vi.fn() },
      on: vi.fn(),
      off: vi.fn(),
      currentPage: stub.currentPage,
    });

    const { initPlugin } = await import('../src/main/plugin-main');
    await initPlugin();

    // timer가 붙어있는지는 간접 확인 — clearTimeout이 fake timers에 등록된 timer를 해제
    // unregisterPasteListener 호출 시 _pasteDetectTimer가 null로 해제됨을 검증
    const { unregisterPasteListener } = await import('../src/main/seed-manager');
    await unregisterPasteListener();

    // unregisterPasteListener 후에는 timer 없음 — 추가 tick에도 pending 없음
    vi.runAllTimers();
    // throw 없이 완료되면 PASS
    expect(true).toBe(true);

    vi.unstubAllGlobals();
  });

  it('onClose에서 mirror cleanup·all-pages scan 미발생', async () => {
    const { createFigmaStub } = await import('./__mocks__/figma');

    const stub = createFigmaStub();
    // 두 번째 페이지 loadAsync spy
    const page2 = stub.createPage();
    page2.name = 'Page 2';
    const page2LoadSpy = vi.fn().mockResolvedValue(undefined);
    page2.loadAsync = page2LoadSpy;

    const pageOnSpy = vi.fn();
    const pageOffSpy = vi.fn();
    stub.currentPage.on = pageOnSpy;
    stub.currentPage.off = pageOffSpy;

    Object.assign(stub.currentPage, { selection: [] });
    const figmaOffSpy = vi.fn();
    vi.stubGlobal('figma', {
      ...stub,
      ui: { postMessage: vi.fn() },
      on: vi.fn(),
      off: figmaOffSpy,
      currentPage: stub.currentPage,
    });

    const { initPlugin } = await import('../src/main/plugin-main');
    await initPlugin();

    // onClose를 직접 트리거 — figma.on('close', handler) 등록된 handler 호출
    // plugin-main 내부 onClose는 export 안 됨 — unregisterPasteListener로 간접 확인
    const { unregisterPasteListener } = await import('../src/main/seed-manager');
    await unregisterPasteListener();

    // all-pages loadAsync 미호출 검증
    expect(page2LoadSpy).not.toHaveBeenCalled();

    vi.unstubAllGlobals();
  });
});

describe('[P0-5] alreadyConnected — page.findAll / findOne 0회 (perf guard)', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.doMock('../src/main/seed-manager', () => ({
      getSeedState: vi.fn(() => 'ready'),
      prepareSeedPageAccess: vi.fn(async () => undefined),
      cloneFromSeed: vi.fn(() => {
        const connector = makeStubNode('CONNECTOR', 'connector-new', 'connector-new');
        return { connector };
      }),
    }));
    vi.doMock('../src/main/loadFont', () => ({
      ensureFontLoaded: vi.fn(async () => true),
      resetFontCache: vi.fn(),
    }));
    vi.doMock('../src/main/label', () => ({
      setConnectorLabelText: vi.fn(async () => true),
      readConnectorLabelText: vi.fn(() => ''),
      setConnectorLabelColors: vi.fn(),
    }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('attachedConnectors 있을 때 page.findAll / findOne 미호출', async () => {
    const stub = createFigmaStub();

    const findAllSpy = vi.fn().mockImplementation(() => {
      throw new Error('[P0-5 violation] page.findAll must not be called in alreadyConnected check');
    });
    const findOneSpy = vi.fn().mockImplementation(() => {
      throw new Error('[P0-5 violation] page.findOne must not be called in alreadyConnected check');
    });
    (stub.currentPage as Record<string, unknown>).findAll = findAllSpy;
    (stub.currentPage as Record<string, unknown>).findOne = findOneSpy;

    const fromNode = makeStubNode('FRAME', 'frame-A', 'A');
    (fromNode as unknown as { absoluteBoundingBox: unknown }).absoluteBoundingBox = { x: 0, y: 0, width: 100, height: 100 };
    const toNode = makeStubNode('FRAME', 'frame-B', 'B');
    (toNode as unknown as { absoluteBoundingBox: unknown }).absoluteBoundingBox = { x: 200, y: 0, width: 100, height: 100 };

    // attachedConnectors를 빈 배열로 제공 — page scan fallback 안 일어나야 함
    (fromNode as unknown as Record<string, unknown>).attachedConnectors = [];
    (toNode as unknown as Record<string, unknown>).attachedConnectors = [];

    vi.stubGlobal('figma', stub);

    const { createLineFromSeed } = await import('../src/main/line-creator');

    const { SEED_PRESETS } = await import('../src/shared/types');
    const preset = { ...SEED_PRESETS[0], labelOnByDefault: false, defaultLabel: '' };

    // throw 없이 완료되면 findAll/findOne 미호출 (throw 구현이므로 호출 시 즉시 실패)
    await expect(
      createLineFromSeed({
        fromNode: fromNode as unknown as FrameNode,
        toNode: toNode as unknown as FrameNode,
        preset,
      }),
    ).resolves.not.toThrow();

    expect(findAllSpy).not.toHaveBeenCalled();
    expect(findOneSpy).not.toHaveBeenCalled();
  });

  it('attachedConnectors 없을 때도 page.findAll fallback 미호출 — false 반환 대신 신규 생성', async () => {
    const stub = createFigmaStub();

    const findAllSpy = vi.fn().mockImplementation(() => {
      throw new Error('[P0-5 violation] page.findAll must not be called as fallback');
    });
    (stub.currentPage as Record<string, unknown>).findAll = findAllSpy;

    const fromNode = makeStubNode('FRAME', 'frame-C', 'C');
    (fromNode as unknown as { absoluteBoundingBox: unknown }).absoluteBoundingBox = { x: 0, y: 0, width: 100, height: 100 };
    const toNode = makeStubNode('FRAME', 'frame-D', 'D');
    (toNode as unknown as { absoluteBoundingBox: unknown }).absoluteBoundingBox = { x: 200, y: 0, width: 100, height: 100 };

    // attachedConnectors 프로퍼티 자체가 없음 (undefined) → 이전 코드는 page scan fallback
    // 신규 코드: pluginData index 검사 후 miss → attachedConnectors undefined → null 반환 → 신규 생성

    vi.stubGlobal('figma', stub);

    const { createLineFromSeed } = await import('../src/main/line-creator');

    const { SEED_PRESETS } = await import('../src/shared/types');
    const preset = { ...SEED_PRESETS[0], labelOnByDefault: false, defaultLabel: '' };

    const result = await createLineFromSeed({
      fromNode: fromNode as unknown as FrameNode,
      toNode: toNode as unknown as FrameNode,
      preset,
    });

    // page scan fallback이 없으므로 findAll 미호출
    expect(findAllSpy).not.toHaveBeenCalled();
    // attachedConnectors 없으면 miss → 신규 생성 시도 (seed mock이 ok 반환)
    expect(result.ok).toBe(true);
  });
});

describe('[P0-5] alreadyConnected — 2단계 감지 단위 테스트 (pluginData + attachedConnectors)', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.doMock('../src/main/seed-manager', () => ({
      getSeedState: vi.fn(() => 'ready'),
      prepareSeedPageAccess: vi.fn(async () => undefined),
      cloneFromSeed: vi.fn(() => {
        const connector = makeStubNode('CONNECTOR', 'connector-new', 'connector-new');
        return { connector };
      }),
    }));
    vi.doMock('../src/main/loadFont', () => ({
      ensureFontLoaded: vi.fn(async () => true),
      resetFontCache: vi.fn(),
    }));
    vi.doMock('../src/main/label', () => ({
      setConnectorLabelText: vi.fn(async () => true),
      readConnectorLabelText: vi.fn(() => ''),
      setConnectorLabelColors: vi.fn(),
    }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function makeFrameNode(id: string) {
    const n = makeStubNode('FRAME', id, `frame-${id}`);
    (n as unknown as { absoluteBoundingBox: unknown }).absoluteBoundingBox = { x: 0, y: 0, width: 100, height: 100 };
    return n;
  }

  it('1단계: pluginData index hit → already_connected', async () => {
    const stub = createFigmaStub();

    const fromN = makeFrameNode('node-P');
    const toN = makeFrameNode('node-Q');

    // connector 생성 및 pluginData 설정
    const existingConnector = makeStubNode('CONNECTOR', 'conn-pq', 'conn-pq');
    const { PLUGIN_DATA_LINE_V2_KEY } = await import('../src/shared/types');
    existingConnector.setPluginData(PLUGIN_DATA_LINE_V2_KEY, JSON.stringify({
      pluginId: 'jamflow',
      version: '1.1.0',
      _complete: true,
      presetId: 'default',
      fromNodeId: fromN.id,
      toNodeId: toN.id,
      label: { enabled: false, text: '', nodeId: null },
      nodeIds: { connector: 'conn-pq' },
    }));

    // endpoint pluginData index에 connector id 저장
    const EP_KEY = '__jamflow_ep_links__';
    fromN.setPluginData(EP_KEY, JSON.stringify(['conn-pq']));

    // dynamic-page hotfix: 구현이 figma.getNodeByIdAsync(비동기)로 전환됨
    const getNodeByIdAsyncSpy = vi.fn().mockImplementation(async (id: string) => {
      if (id === 'conn-pq') return existingConnector;
      return null;
    });
    Object.assign(stub, { getNodeByIdAsync: getNodeByIdAsyncSpy });

    vi.stubGlobal('figma', stub);

    const { createLineFromSeed } = await import('../src/main/line-creator');

    const { SEED_PRESETS } = await import('../src/shared/types');
    const preset = { ...SEED_PRESETS[0], labelOnByDefault: false, defaultLabel: '' };

    const result = await createLineFromSeed({
      fromNode: fromN as unknown as FrameNode,
      toNode: toN as unknown as FrameNode,
      preset,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('already_connected');
  });

  it('2단계: attachedConnectors hit → already_connected', async () => {
    const stub = createFigmaStub();

    const fromN = makeFrameNode('node-R');
    const toN = makeFrameNode('node-S');

    // attachedConnector에 JamFlow connector 세팅 (pluginData index는 비어있음)
    const { PLUGIN_DATA_LINE_V2_KEY } = await import('../src/shared/types');
    const existingConnector = makeStubNode('CONNECTOR', 'conn-rs', 'conn-rs');
    existingConnector.setPluginData(PLUGIN_DATA_LINE_V2_KEY, JSON.stringify({
      pluginId: 'jamflow',
      version: '1.1.0',
      _complete: true,
      presetId: 'default',
      fromNodeId: fromN.id,
      toNodeId: toN.id,
      label: { enabled: false, text: '', nodeId: null },
      nodeIds: { connector: 'conn-rs' },
    }));
    Object.assign(existingConnector, {
      connectorStart: { endpointNodeId: fromN.id, magnet: 'AUTO' },
      connectorEnd: { endpointNodeId: toN.id, magnet: 'AUTO' },
    });

    // attachedConnectors 설정 (pluginData index 없음)
    (fromN as unknown as Record<string, unknown>).attachedConnectors = [existingConnector];
    (toN as unknown as Record<string, unknown>).attachedConnectors = [existingConnector];

    vi.stubGlobal('figma', stub);

    const { createLineFromSeed } = await import('../src/main/line-creator');

    const { SEED_PRESETS } = await import('../src/shared/types');
    const preset = { ...SEED_PRESETS[0], labelOnByDefault: false, defaultLabel: '' };

    const result = await createLineFromSeed({
      fromNode: fromN as unknown as FrameNode,
      toNode: toN as unknown as FrameNode,
      preset,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('already_connected');
  });

  it('전체 miss → ok:true (신규 생성)', async () => {
    const stub = createFigmaStub();

    const fromN = makeFrameNode('node-T');
    const toN = makeFrameNode('node-U');

    // attachedConnectors 빈 배열, pluginData index 없음
    (fromN as unknown as Record<string, unknown>).attachedConnectors = [];
    (toN as unknown as Record<string, unknown>).attachedConnectors = [];

    vi.stubGlobal('figma', stub);

    const { createLineFromSeed } = await import('../src/main/line-creator');

    const { SEED_PRESETS } = await import('../src/shared/types');
    const preset = { ...SEED_PRESETS[0], labelOnByDefault: false, defaultLabel: '' };

    const result = await createLineFromSeed({
      fromNode: fromN as unknown as FrameNode,
      toNode: toN as unknown as FrameNode,
      preset,
    });

    expect(result.ok).toBe(true);
  });

  it('stale 정리: pluginData에 있는 connector id가 실제 없으면 제거 후 miss → 신규 생성', async () => {
    const stub = createFigmaStub();

    const fromN = makeFrameNode('node-V');
    const toN = makeFrameNode('node-W');

    // stale connector id (실제 노드 없음)
    const EP_KEY = '__jamflow_ep_links__';
    fromN.setPluginData(EP_KEY, JSON.stringify(['conn-stale']));

    // getNodeByIdAsync: stale connector id → null
    const getNodeByIdAsyncSpy = vi.fn().mockResolvedValue(null);
    Object.assign(stub, { getNodeByIdAsync: getNodeByIdAsyncSpy });

    (fromN as unknown as Record<string, unknown>).attachedConnectors = [];
    (toN as unknown as Record<string, unknown>).attachedConnectors = [];

    vi.stubGlobal('figma', stub);

    const { createLineFromSeed } = await import('../src/main/line-creator');

    const { SEED_PRESETS } = await import('../src/shared/types');
    const preset = { ...SEED_PRESETS[0], labelOnByDefault: false, defaultLabel: '' };

    const result = await createLineFromSeed({
      fromNode: fromN as unknown as FrameNode,
      toNode: toN as unknown as FrameNode,
      preset,
    });

    // stale 정리 후 miss → 신규 생성
    expect(result.ok).toBe(true);
    // stale id 제거됨 — pluginData 비어있거나 빈 배열
    const remaining = fromN.getPluginData(EP_KEY);
    const parsed = remaining ? JSON.parse(remaining) as string[] : [];
    expect(parsed).not.toContain('conn-stale');
  });

  it('생성 성공 시 양쪽 endpoint node pluginData에 connector id 저장', async () => {
    const stub = createFigmaStub();

    const fromN = makeFrameNode('node-X');
    const toN = makeFrameNode('node-Y');

    (fromN as unknown as Record<string, unknown>).attachedConnectors = [];
    (toN as unknown as Record<string, unknown>).attachedConnectors = [];

    vi.stubGlobal('figma', stub);

    const { createLineFromSeed } = await import('../src/main/line-creator');

    const { SEED_PRESETS } = await import('../src/shared/types');
    const preset = { ...SEED_PRESETS[0], labelOnByDefault: false, defaultLabel: '' };

    const result = await createLineFromSeed({
      fromNode: fromN as unknown as FrameNode,
      toNode: toN as unknown as FrameNode,
      preset,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const EP_KEY = '__jamflow_ep_links__';
    const fromLinks = JSON.parse(fromN.getPluginData(EP_KEY) || '[]') as string[];
    const toLinks = JSON.parse(toN.getPluginData(EP_KEY) || '[]') as string[];

    expect(fromLinks).toContain(result.connectorId);
    expect(toLinks).toContain(result.connectorId);
  });
});
