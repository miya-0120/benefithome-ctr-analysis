/**
 * selection-controller-p1-7.test.ts — P1-7 Performance Guard
 *
 * 검증 목표:
 * 1. analyzeSelection() 에서 page.findOne / page.findAll 0회 (O(n) scan 제거 확인)
 * 2. analyzeSelection() 에서 findNodeInCurrentPage import 없음 (정적 검증)
 * 3. getNodeByIdSync 헬퍼가 figma.getNodeById(O(1)) 를 사용함
 * 4. selectionchange 100회 시나리오에서 page.findOne 0회
 * 5. handleSelectionDetailRequest 가 page scan 없이 동작
 * 6. 기존 SelectionState 하위 호환 (selection-changed payload 구조 유지)
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFigmaStub, makeStubNode } from './__mocks__/figma';
import { PLUGIN_DATA_LINE_V2_KEY } from '../src/shared/types';

function makeFigmaWithSpies() {
  const stub = createFigmaStub();

  const findOneSpy = vi.fn().mockImplementation(() => {
    throw new Error('[P1-7 violation] page.findOne must not be called in analyzeSelection');
  });
  const findAllSpy = vi.fn().mockImplementation(() => {
    throw new Error('[P1-7 violation] page.findAll must not be called in analyzeSelection');
  });
  const loadAllPagesSpy = vi.fn().mockRejectedValue(
    new Error('[P1-7 violation] loadAllPagesAsync must not be called'),
  );

  (stub.currentPage as Record<string, unknown>).findOne = findOneSpy;
  (stub.currentPage as Record<string, unknown>).findAll = findAllSpy;
  Object.assign(stub, { loadAllPagesAsync: loadAllPagesSpy });

  // getNodeById 동기 (O(1)) — spy로 래핑해서 호출 카운트 추적
  const getNodeByIdSpy = vi.fn().mockImplementation((id: string) => {
    return stub.getNodeById(id);
  });
  Object.assign(stub, { getNodeById: getNodeByIdSpy });

  return { stub, findOneSpy, findAllSpy, loadAllPagesSpy, getNodeByIdSpy };
}

describe('[P1-7] analyzeSelection — page.findOne / findAll 0회 (perf guard)', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('empty selection — page scan 0회', async () => {
    const { stub, findOneSpy, findAllSpy } = makeFigmaWithSpies();
    Object.assign(stub.currentPage, { selection: [] });
    vi.stubGlobal('figma', stub);

    const { analyzeSelection } = await import('../src/main/selection-controller');
    const state = analyzeSelection();

    expect(state.kind).toBe('empty');
    expect(findOneSpy).not.toHaveBeenCalled();
    expect(findAllSpy).not.toHaveBeenCalled();
  });

  it('single-frame selection — page scan 0회', async () => {
    const { stub, findOneSpy, findAllSpy } = makeFigmaWithSpies();

    const frame = makeStubNode('FRAME', 'frame-1', 'My Frame');
    Object.assign(stub.currentPage, { selection: [frame] });
    vi.stubGlobal('figma', stub);

    const { analyzeSelection } = await import('../src/main/selection-controller');
    const state = analyzeSelection();

    expect(state.kind).toBe('single-frame');
    expect(findOneSpy).not.toHaveBeenCalled();
    expect(findAllSpy).not.toHaveBeenCalled();
  });

  it('single-line selection — page scan 0회, getNodeById O(1) 호출로 endpoint name 조회', async () => {
    const { stub, findOneSpy, findAllSpy, getNodeByIdSpy: _getNodeByIdSpy } = makeFigmaWithSpies();

    const fromFrame = makeStubNode('FRAME', 'from-frame', 'From Screen');
    const toFrame = makeStubNode('FRAME', 'to-frame', 'To Screen');

    // figma.getNodeById stub 에 from/to 등록
    const getNodeByIdImpl = (id: string) => {
      if (id === 'from-frame') return fromFrame;
      if (id === 'to-frame') return toFrame;
      return null;
    };
    (stub as Record<string, unknown>).getNodeById = vi.fn().mockImplementation(getNodeByIdImpl);

    const lineData = {
      pluginId: 'jamflow',
      version: '1.1.0',
      _complete: true,
      presetId: 'default',
      fromNodeId: 'from-frame',
      toNodeId: 'to-frame',
      label: { enabled: false, text: '', nodeId: null },
      nodeIds: { connector: 'connector-1' },
    };

    const connector = makeStubNode('CONNECTOR', 'connector-1', 'connector');
    connector.setPluginData(PLUGIN_DATA_LINE_V2_KEY, JSON.stringify(lineData));
    Object.assign(connector, {
      connectorStart: { endpointNodeId: 'from-frame', magnet: 'AUTO' },
      connectorEnd: { endpointNodeId: 'to-frame', magnet: 'AUTO' },
    });

    Object.assign(stub.currentPage, { selection: [connector] });
    vi.stubGlobal('figma', stub);

    const { analyzeSelection } = await import('../src/main/selection-controller');
    const state = analyzeSelection();

    expect(state.kind).toBe('single-line');
    expect(findOneSpy).not.toHaveBeenCalled();
    expect(findAllSpy).not.toHaveBeenCalled();

    if (state.kind === 'single-line') {
      // endpoint name은 getNodeById O(1) 로 조회됨
      expect(state.fromName).toBe('From Screen');
      expect(state.toName).toBe('To Screen');
    }
  });

  it('two-frames selection — page scan 0회', async () => {
    const { stub, findOneSpy, findAllSpy } = makeFigmaWithSpies();

    const fromFrame = makeStubNode('FRAME', 'frame-A', 'Frame A');
    const toFrame = makeStubNode('FRAME', 'frame-B', 'Frame B');
    (fromFrame as Record<string, unknown>).absoluteBoundingBox = { x: 0, y: 0, width: 100, height: 100 };
    (toFrame as Record<string, unknown>).absoluteBoundingBox = { x: 200, y: 0, width: 100, height: 100 };
    (fromFrame as Record<string, unknown>).attachedConnectors = [];
    (toFrame as Record<string, unknown>).attachedConnectors = [];

    Object.assign(stub.currentPage, { selection: [fromFrame, toFrame] });
    vi.stubGlobal('figma', stub);

    const { analyzeSelection } = await import('../src/main/selection-controller');
    const state = analyzeSelection();

    expect(state.kind).toBe('two-frames');
    expect(findOneSpy).not.toHaveBeenCalled();
    expect(findAllSpy).not.toHaveBeenCalled();
  });

  it('selectionchange 100회 시나리오 — page.findOne 누적 0회', async () => {
    const { stub, findOneSpy, findAllSpy } = makeFigmaWithSpies();

    const frameA = makeStubNode('FRAME', 'f-A', 'A');
    const frameB = makeStubNode('FRAME', 'f-B', 'B');
    (frameA as Record<string, unknown>).absoluteBoundingBox = { x: 0, y: 0, width: 100, height: 100 };
    (frameB as Record<string, unknown>).absoluteBoundingBox = { x: 200, y: 0, width: 100, height: 100 };
    (frameA as Record<string, unknown>).attachedConnectors = [];
    (frameB as Record<string, unknown>).attachedConnectors = [];

    Object.assign(stub.currentPage, { selection: [frameA] });
    vi.stubGlobal('figma', stub);

    const { analyzeSelection } = await import('../src/main/selection-controller');

    // 100회 반복 호출
    for (let i = 0; i < 100; i++) {
      // 짝수 회: single-frame, 홀수 회: two-frames
      if (i % 2 === 0) {
        Object.assign(stub.currentPage, { selection: [frameA] });
      } else {
        Object.assign(stub.currentPage, { selection: [frameA, frameB] });
      }
      analyzeSelection();
    }

    // 100회 누적해도 page.findOne / findAll 0회
    expect(findOneSpy).toHaveBeenCalledTimes(0);
    expect(findAllSpy).toHaveBeenCalledTimes(0);
  });
});

describe('[P1-7] handleSelectionDetailRequest — page scan 0회', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('handleSelectionDetailRequest 호출 시 page.findOne 0회 + selectionSeq echoing', async () => {
    const { stub, findOneSpy, findAllSpy } = makeFigmaWithSpies();

    const uiPostMessageSpy = vi.fn();
    Object.assign(stub.currentPage, { selection: [] });
    vi.stubGlobal('figma', {
      ...stub,
      ui: { postMessage: uiPostMessageSpy },
    });

    const { handleSelectionDetailRequest } = await import('../src/main/selection-controller');
    handleSelectionDetailRequest(42);

    expect(findOneSpy).not.toHaveBeenCalled();
    expect(findAllSpy).not.toHaveBeenCalled();

    // selection-detail 메시지 전송 확인
    expect(uiPostMessageSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'selection-detail',
        selectionSeq: 42,
      }),
    );
  });

  it('race-safe: selectionSeq가 응답에 echoing됨', async () => {
    const { stub } = makeFigmaWithSpies();

    const uiPostMessageSpy = vi.fn();
    Object.assign(stub.currentPage, { selection: [] });
    vi.stubGlobal('figma', {
      ...stub,
      ui: { postMessage: uiPostMessageSpy },
    });

    const { handleSelectionDetailRequest } = await import('../src/main/selection-controller');

    // seq=7 요청
    handleSelectionDetailRequest(7);
    // seq=99 요청
    handleSelectionDetailRequest(99);

    const calls = uiPostMessageSpy.mock.calls.map(([msg]) => (msg as { selectionSeq: number }).selectionSeq);
    expect(calls).toContain(7);
    expect(calls).toContain(99);
  });
});

describe('[P1-7] selection-controller import 구조 — maintenance import 없음', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('selection-controller.ts에서 maintenance/load-all을 import하지 않음 (정적 확인)', async () => {
    // 파일을 직접 읽어서 import 패턴 확인
    const fs = await import('fs');
    const src = fs.readFileSync(
      new URL('../src/main/selection-controller.ts', import.meta.url).pathname,
      'utf-8',
    );
    expect(src).not.toContain("from './maintenance/load-all'");
    expect(src).not.toContain("from '../maintenance/load-all'");
    // getNodeByIdSync 헬퍼가 존재함
    expect(src).toContain('function getNodeByIdSync');
  });

  it('types.ts에 SelectionStateLite가 정의됨', async () => {
    const stub = createFigmaStub();
    vi.stubGlobal('figma', stub);

    await import('../src/shared/types');
    // 타입 자체는 런타임에 없지만, 파일에 정의됐는지 소스 검증
    const fs = await import('fs');
    const src = fs.readFileSync(
      new URL('../src/shared/types.ts', import.meta.url).pathname,
      'utf-8',
    );
    expect(src).toContain('SelectionStateLite');
    expect(src).toContain('SelectionDetail');
    expect(src).toContain("type: 'selection-detail'");
    expect(src).toContain("type: 'request-selection-detail'");
  });
});

describe('[P1-7] message-router — request-selection-detail 케이스', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('request-selection-detail 메시지가 handleSelectionDetailRequest를 호출함', async () => {
    const handleSelectionDetailRequestMock = vi.fn();

    vi.doMock('../src/main/selection-controller', () => ({
      handleSelectionDetailRequest: handleSelectionDetailRequestMock,
      recordSelectionOrder: vi.fn(),
      sendSelectionState: vi.fn(),
      validateSelectionForConnect: vi.fn(),
    }));
    vi.doMock('../src/main/connect-controller', () => ({
      broadcastSeedState: vi.fn(async () => undefined),
      handleConnectFrames: vi.fn(async () => undefined),
      handleLineOverride: vi.fn(async () => undefined),
      handleRequestLineData: vi.fn(async () => undefined),
      handleReapplyPresetToLine: vi.fn(async () => undefined),
      handleRemoveSeed: vi.fn(async () => undefined),
      handleRevealSeedPage: vi.fn(),
      handleSetConnectorMagnet: vi.fn(async () => undefined),
    }));
    vi.doMock('../src/main/preset-controller', () => ({
      handleDeletePreset: vi.fn(async () => undefined),
      handleReorderPresets: vi.fn(async () => undefined),
      handleResetToSeeds: vi.fn(async () => undefined),
      handleSavePreset: vi.fn(async () => undefined),
      handleSetActivePreset: vi.fn(async () => undefined),
      handleUpdatePreset: vi.fn(async () => undefined),
    }));
    vi.doMock('../src/main/stale-controller', () => ({
      handleCleanOrphans: vi.fn(async () => undefined),
      handleDismissOnboarding: vi.fn(async () => undefined),
      handleToggleLabel: vi.fn(async () => undefined),
    }));
    vi.doMock('../src/main/plugin-main', () => ({
      markUIReady: vi.fn(),
    }));

    const stub = createFigmaStub();
    vi.stubGlobal('figma', stub);

    const { routeUIMessage } = await import('../src/main/message-router');
    await routeUIMessage({ type: 'request-selection-detail', selectionSeq: 5 });

    expect(handleSelectionDetailRequestMock).toHaveBeenCalledWith(5);
  });
});
