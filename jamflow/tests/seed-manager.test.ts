/**
 * seed-manager.test.ts
 *
 * v1.0.3 Seed 시스템 상태 판정 로직 테스트.
 * getSeedState() 의 4가지 분기 + findSeedPage / getCurrentSeedFrame 기본 동작.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createFigmaStub, makeStubNode, attachChild, emitCurrentPageEvent } from './__mocks__/figma';
import { SEED_PAGE_NAME, SEED_PASTE_DETECT_DEBOUNCE_MS } from '../src/main/constants';
import { PLUGIN_DATA_LINE_V2_KEY, PLUGIN_DATA_SEED_FRAME_KEY, SEED_PRESETS } from '../src/shared/types';

function seedFrameData(extra: Record<string, unknown> = {}) {
  return JSON.stringify({
    pluginId: 'jamflow',
    seedVersion: '1.0.0',
    kind: 'connector-seed',
    injectedAt: new Date().toISOString(),
    sourceHint: 'pasted-from-figjam',
    connectorNodeId: 'connector-x',
    ...extra,
  });
}

describe('getSeedState — 씨앗 상태 4분기', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("페이지가 없으면 'missing'", async () => {
    const stub = createFigmaStub();
    vi.stubGlobal('figma', stub);
    const { getSeedState } = await import('../src/main/seed-manager');
    expect(getSeedState()).toBe('missing');
  });

  it("씨앗 페이지는 있으나 씨앗 Frame이 없으면 'missing'", async () => {
    const stub = createFigmaStub();
    const seedPage = stub.createPage();
    seedPage.name = SEED_PAGE_NAME;
    vi.stubGlobal('figma', stub);
    const { getSeedState } = await import('../src/main/seed-manager');
    expect(getSeedState()).toBe('missing');
  });

  it("씨앗 Frame은 있으나 Connector가 없으면 'corrupt'", async () => {
    const stub = createFigmaStub();
    const seedPage = stub.createPage();
    seedPage.name = SEED_PAGE_NAME;
    const seedFrame = stub.createFrame();
    seedFrame.setPluginData(PLUGIN_DATA_SEED_FRAME_KEY, seedFrameData());
    attachChild(seedPage, seedFrame);
    // 자식 Connector 없음
    vi.stubGlobal('figma', stub);
    const { getSeedState } = await import('../src/main/seed-manager');
    expect(getSeedState()).toBe('corrupt');
  });

  it("Frame 안에 CONNECTOR 자식이 있으면 'ready'", async () => {
    const stub = createFigmaStub();
    const seedPage = stub.createPage();
    seedPage.name = SEED_PAGE_NAME;
    const seedFrame = stub.createFrame();
    seedFrame.setPluginData(PLUGIN_DATA_SEED_FRAME_KEY, seedFrameData());
    attachChild(seedPage, seedFrame);
    const connector = makeStubNode('CONNECTOR', 'connector-x');
    attachChild(seedFrame, connector);
    vi.stubGlobal('figma', stub);
    const { getSeedState } = await import('../src/main/seed-manager');
    expect(getSeedState()).toBe('ready');
  });
});

describe('findSeedPage / getCurrentSeedFrame — 파싱 방어', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('씨앗 Frame의 pluginData가 손상되면 findSeedFrame이 null 반환', async () => {
    const stub = createFigmaStub();
    const seedPage = stub.createPage();
    seedPage.name = SEED_PAGE_NAME;
    const corruptFrame = stub.createFrame();
    corruptFrame.setPluginData(PLUGIN_DATA_SEED_FRAME_KEY, '{not-json');
    attachChild(seedPage, corruptFrame);
    vi.stubGlobal('figma', stub);
    const { getCurrentSeedFrame, getSeedState } = await import('../src/main/seed-manager');
    expect(getCurrentSeedFrame()).toBeNull();
    expect(getSeedState()).toBe('missing');
  });

  it('다른 kind 의 pluginData는 씨앗으로 인정하지 않음', async () => {
    const stub = createFigmaStub();
    const seedPage = stub.createPage();
    seedPage.name = SEED_PAGE_NAME;
    const wrongKind = stub.createFrame();
    wrongKind.setPluginData(
      PLUGIN_DATA_SEED_FRAME_KEY,
      seedFrameData({ kind: 'not-a-connector-seed' }),
    );
    attachChild(seedPage, wrongKind);
    vi.stubGlobal('figma', stub);
    const { getCurrentSeedFrame } = await import('../src/main/seed-manager');
    expect(getCurrentSeedFrame()).toBeNull();
  });
});

describe('removeSeed / mirror cleanup safety — P0-2', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('removeSeed — P0-2: all-pages mirror cleanup 미발생, seed frame만 제거', async () => {
    // P0-2 변경: removeSeed는 mirror cleanup을 수행하지 않는다.
    // mirror frame은 현재 페이지에 그대로 남고, seed frame만 제거된다.
    const stub = createFigmaStub();
    const seedPage = stub.createPage();
    seedPage.name = SEED_PAGE_NAME;

    const seedFrame = stub.createFrame();
    seedFrame.setPluginData(PLUGIN_DATA_SEED_FRAME_KEY, seedFrameData());
    attachChild(seedPage, seedFrame);
    attachChild(seedFrame, makeConnector('seed-connector'));

    const mirrorFrame = stub.createFrame();
    mirrorFrame.name = '__jamflow_seed_mirror__';
    mirrorFrame.setPluginData('jamflow-internal-seed-mirror', seedFrame.id);
    attachChild(stub.currentPage, mirrorFrame);

    vi.stubGlobal('figma', stub);
    const { removeSeed } = await import('../src/main/seed-manager');

    const removed = await removeSeed();

    expect(removed).toBe(true);
    // mirror는 P0-2에서 제거되지 않는다 (normal flow all-pages scan 금지)
    expect(mirrorFrame.parent).toBe(stub.currentPage);
    // seed frame은 제거됨
    expect(seedFrame.parent).toBeNull();
  });

  it('unregisterPasteListener — P0-2: mirror cleanup 미발생, 상태만 초기화', async () => {
    // P0-2 변경: unregisterPasteListener는 mirror cleanup을 수행하지 않는다.
    const stub = createFigmaStub();
    const realMirror = stub.createFrame();
    realMirror.name = '__jamflow_seed_mirror__';
    realMirror.setPluginData('jamflow-internal-seed-mirror', 'seed-frame-id');
    attachChild(stub.currentPage, realMirror);

    vi.stubGlobal('figma', stub);
    const { unregisterPasteListener } = await import('../src/main/seed-manager');

    await unregisterPasteListener();

    // P0-2: mirror는 제거되지 않는다
    expect(realMirror.parent).toBe(stub.currentPage);
  });
});

describe('cloneFromSeed — Connector parent 보정', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('endpoint 재바인딩이 Connector를 Frame 자식으로 이동시켜도 currentPage 직속으로 되돌린다', async () => {
    const stub = createFigmaStub();
    const seedPage = stub.createPage();
    seedPage.name = SEED_PAGE_NAME;

    const seedFrame = stub.createFrame();
    seedFrame.setPluginData(PLUGIN_DATA_SEED_FRAME_KEY, seedFrameData());
    attachChild(seedPage, seedFrame);
    attachChild(seedFrame, makeConnector('seed-connector'));

    const fromFrame = stub.createFrame();
    const toFrame = stub.createFrame();
    attachChild(stub.currentPage, fromFrame);
    attachChild(stub.currentPage, toFrame);

    const clonedFrame = makeStubNode('FRAME', 'cloned-frame', 'cloned-frame');
    const clonedConnector = makeConnector('cloned-connector');
    attachChild(clonedFrame, clonedConnector);
    simulateEndpointSetterReparent(clonedConnector, fromFrame, toFrame);
    (seedFrame as unknown as { clone: () => typeof clonedFrame }).clone = () => clonedFrame;

    vi.stubGlobal('figma', stub);
    const { cloneFromSeed } = await import('../src/main/seed-manager');

    const result = cloneFromSeed(
      { ...SEED_PRESETS[0], labelOnByDefault: false, defaultLabel: '' },
      fromFrame as unknown as FrameNode,
      toFrame as unknown as FrameNode,
    );

    expect(result.connector).toBe(clonedConnector);
    expect(clonedConnector.parent).toBe(stub.currentPage);
    expect(stub.currentPage.children).toContain(clonedConnector);
    expect(fromFrame.children).not.toContain(clonedConnector);
    expect(toFrame.children).not.toContain(clonedConnector);
  });
});

describe('applyPresetToConnector — marker strokeCap 적용', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('startMarker/endMarker를 Connector strokeCap setter에 매핑한다', async () => {
    const connector = makeConnector('marker-connector');
    const preset = {
      ...SEED_PRESETS[0],
      startMarker: 'circle',
      endMarker: 'triangle',
    };

    const { applyPresetToConnector } = await import('../src/main/seed-manager');
    applyPresetToConnector(connector as unknown as ConnectorNode, preset);

    expect((connector as unknown as { connectorStartStrokeCap: string }).connectorStartStrokeCap).toBe('CIRCLE_FILLED');
    // triangle은 흐름 방향 외향 화살표(ARROW_EQUILATERAL)에 매핑됨 — Figma TRIANGLE_FILLED는 apex가 라인 안쪽이라 부적합.
    expect((connector as unknown as { connectorEndStrokeCap: string }).connectorEndStrokeCap).toBe('ARROW_EQUILATERAL');
  });
});

describe('registerPasteListener — nodechange CREATE 후보 제한 (P0-2)', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('nodechange에서 CREATE된 ConnectorNode ref만 seed로 승격하고 기존 Connector는 건드리지 않음', async () => {
    const { stub, emitNodeChange: _emitNodeChange, registerNode } = makeSeedInjectionStub();
    const createdConnector = registerNode(makeConnector('created-connector'));
    const existingConnector = registerNode(makeConnector('existing-connector'));
    attachChild(stub.currentPage, createdConnector);
    attachChild(stub.currentPage, existingConnector);
    vi.stubGlobal('figma', stub);

    const onInjected = vi.fn();
    const { getCurrentSeedFrame, registerPasteListener, enqueueDetectedConnectorsForSeed } = await import('../src/main/seed-manager');
    registerPasteListener({ onInjected });

    enqueueDetectedConnectorsForSeed([createdConnector as unknown as ConnectorNode]);
    vi.advanceTimersByTime(SEED_PASTE_DETECT_DEBOUNCE_MS + 1);

    const seedFrame = getCurrentSeedFrame();
    expect(onInjected).toHaveBeenCalledTimes(1);
    expect(seedFrame?.children.map((node) => node.id)).toEqual(['created-connector']);
    expect(existingConnector.parent).toBe(stub.currentPage);
  });

  it('JamFlow pluginData가 있는 Connector CREATE는 seed 후보에서 제외', async () => {
    const { stub, emitNodeChange: _emitNodeChange, registerNode } = makeSeedInjectionStub();
    const jamFlowConnector = registerNode(makeConnector('jamflow-created'));
    jamFlowConnector.setPluginData(PLUGIN_DATA_LINE_V2_KEY, '{"pluginId":"jamflow"}');
    attachChild(stub.currentPage, jamFlowConnector);
    vi.stubGlobal('figma', stub);

    const onInjected = vi.fn();
    const { findSeedPage, registerPasteListener, enqueueDetectedConnectorsForSeed } = await import('../src/main/seed-manager');
    registerPasteListener({ onInjected });

    enqueueDetectedConnectorsForSeed([jamFlowConnector as unknown as ConnectorNode]);
    vi.advanceTimersByTime(SEED_PASTE_DETECT_DEBOUNCE_MS + 1);

    expect(onInjected).not.toHaveBeenCalled();
    expect(findSeedPage()).toBeNull();
    expect(jamFlowConnector.parent).toBe(stub.currentPage);
  });

  it('FigJam paste가 live Frame endpoint에 자동 바인딩되어도 seed로 승격', async () => {
    const { stub, emitNodeChange: _emitNodeChange, registerNode } = makeSeedInjectionStub();
    const frameA = registerNode(makeStubNode('FRAME', 'frame-a', 'frame-a'));
    const frameB = registerNode(makeStubNode('FRAME', 'frame-b', 'frame-b'));
    const autoAttachedConnector = registerNode(makeConnector('figjam-auto-attached'));
    Object.assign(autoAttachedConnector, {
      connectorStart: { endpointNodeId: 'frame-a', magnet: 'AUTO' },
      connectorEnd: { endpointNodeId: 'frame-b', magnet: 'AUTO' },
    });
    attachChild(stub.currentPage, frameA);
    attachChild(stub.currentPage, frameB);
    attachChild(stub.currentPage, autoAttachedConnector);
    vi.stubGlobal('figma', stub);

    const onInjected = vi.fn();
    const { getSeedState, registerPasteListener, enqueueDetectedConnectorsForSeed } = await import('../src/main/seed-manager');
    registerPasteListener({ onInjected });

    enqueueDetectedConnectorsForSeed([autoAttachedConnector as unknown as ConnectorNode]);
    vi.advanceTimersByTime(SEED_PASTE_DETECT_DEBOUNCE_MS + 1);

    expect(onInjected).toHaveBeenCalledTimes(1);
    expect(getSeedState()).toBe('ready');
  });

  it('FigJam paste의 남은 endpointNodeId가 실제 노드로 resolve되지 않으면 seed로 승격', async () => {
    const { stub, emitNodeChange: _emitNodeChange, registerNode } = makeSeedInjectionStub();
    const pastedSeedConnector = registerNode(makeConnector('figjam-pasted-seed'));
    Object.assign(pastedSeedConnector, {
      connectorStart: { endpointNodeId: 'figjam-source-frame-a', magnet: 'AUTO' },
      connectorEnd: { endpointNodeId: 'figjam-source-frame-b', magnet: 'AUTO' },
    });
    attachChild(stub.currentPage, pastedSeedConnector);
    vi.stubGlobal('figma', stub);

    const onInjected = vi.fn();
    const { getSeedState, registerPasteListener, enqueueDetectedConnectorsForSeed } = await import('../src/main/seed-manager');
    registerPasteListener({ onInjected });

    enqueueDetectedConnectorsForSeed([pastedSeedConnector as unknown as ConnectorNode]);
    vi.advanceTimersByTime(SEED_PASTE_DETECT_DEBOUNCE_MS + 1);

    expect(onInjected).toHaveBeenCalledTimes(1);
    expect(getSeedState()).toBe('ready');
  });

  it('신규 Connector CREATE는 seed 주입 경로대로 승격', async () => {
    const { stub, emitNodeChange: _emitNodeChange, registerNode } = makeSeedInjectionStub();
    const pastedSeedConnector = registerNode(makeConnector('pasted-seed'));
    attachChild(stub.currentPage, pastedSeedConnector);
    vi.stubGlobal('figma', stub);

    const onInjected = vi.fn();
    const { getSeedState, registerPasteListener, enqueueDetectedConnectorsForSeed } = await import('../src/main/seed-manager');
    registerPasteListener({ onInjected });

    enqueueDetectedConnectorsForSeed([pastedSeedConnector as unknown as ConnectorNode]);
    vi.advanceTimersByTime(SEED_PASTE_DETECT_DEBOUNCE_MS + 1);

    expect(onInjected).toHaveBeenCalledTimes(1);
    expect(getSeedState()).toBe('ready');
  });

  it('paste 후 selection이 비어 있어도 CREATE ConnectorNode는 seed로 승격', async () => {
    const { stub, emitNodeChange: _emitNodeChange, registerNode } = makeSeedInjectionStub();
    const pastedSeedConnector = registerNode(makeConnector('pasted-seed-empty-selection'));
    attachChild(stub.currentPage, pastedSeedConnector);
    (stub.currentPage as unknown as { selection: unknown[] }).selection = [];
    vi.stubGlobal('figma', stub);

    const onInjected = vi.fn();
    const { getSeedState, registerPasteListener, enqueueDetectedConnectorsForSeed } = await import('../src/main/seed-manager');
    registerPasteListener({ onInjected });

    enqueueDetectedConnectorsForSeed([pastedSeedConnector as unknown as ConnectorNode]);
    vi.advanceTimersByTime(SEED_PASTE_DETECT_DEBOUNCE_MS + 1);

    expect(onInjected).toHaveBeenCalledTimes(1);
    expect(getSeedState()).toBe('ready');
  });

  it('paste 후 selection이 다른 노드만 포함해도 CREATE ConnectorNode는 seed로 승격', async () => {
    const { stub, emitNodeChange: _emitNodeChange, registerNode } = makeSeedInjectionStub();
    const pastedSeedConnector = registerNode(makeConnector('pasted-seed-other-selection'));
    const selectedOtherNode = registerNode(makeStubNode('RECTANGLE', 'selected-other-node'));
    attachChild(stub.currentPage, pastedSeedConnector);
    attachChild(stub.currentPage, selectedOtherNode);
    (stub.currentPage as unknown as { selection: unknown[] }).selection = [selectedOtherNode];
    vi.stubGlobal('figma', stub);

    const onInjected = vi.fn();
    const { getCurrentSeedFrame, registerPasteListener, enqueueDetectedConnectorsForSeed } = await import('../src/main/seed-manager');
    registerPasteListener({ onInjected });

    enqueueDetectedConnectorsForSeed([pastedSeedConnector as unknown as ConnectorNode]);
    vi.advanceTimersByTime(SEED_PASTE_DETECT_DEBOUNCE_MS + 1);

    expect(onInjected).toHaveBeenCalledTimes(1);
    expect(getCurrentSeedFrame()?.children.map((node) => node.id)).toEqual([
      'pasted-seed-other-selection',
    ]);
    expect(selectedOtherNode.parent).toBe(stub.currentPage);
  });
});
function makeConnector(id: string) {
  const node = makeStubNode('CONNECTOR', id, id);
  (node as unknown as { absoluteBoundingBox: { x: number; y: number; width: number; height: number } })
    .absoluteBoundingBox = { x: 0, y: 0, width: 120, height: 40 };
  return node;
}

function simulateEndpointSetterReparent(
  connector: ReturnType<typeof makeConnector>,
  startParent: ReturnType<typeof makeStubNode>,
  endParent: ReturnType<typeof makeStubNode>,
): void {
  let connectorStart = { endpointNodeId: 'old-start', magnet: 'AUTO' };
  let connectorEnd = { endpointNodeId: 'old-end', magnet: 'AUTO' };

  Object.defineProperties(connector, {
    connectorStart: {
      get: () => connectorStart,
      set: (value) => {
        connectorStart = value;
        startParent.appendChild(connector);
      },
      configurable: true,
    },
    connectorEnd: {
      get: () => connectorEnd,
      set: (value) => {
        connectorEnd = value;
        endParent.appendChild(connector);
      },
      configurable: true,
    },
  });
}

/**
 * P0-2: makeSeedInjectionStub — nodechange 기반.
 * documentchange 핸들러 등록 제거. emitNodeChange로 currentPage nodechange 이벤트를 발생시킨다.
 */
function makeSeedInjectionStub() {
  const stub = createFigmaStub();
  const extraNodes = new Map<string, ReturnType<typeof makeStubNode>>();
  const originalGetNodeById = stub.getNodeById.bind(stub);
  stub.getNodeById = (id) => extraNodes.get(id) ?? originalGetNodeById(id);

  const originalCreateFrame = stub.createFrame.bind(stub);
  stub.createFrame = () => {
    const frame = originalCreateFrame();
    (frame as unknown as { resize: (width: number, height: number) => void }).resize = (
      width: number,
      height: number,
    ) => {
      Object.assign(frame, { width, height });
    };
    return frame;
  };

  return {
    stub,
    registerNode(node: ReturnType<typeof makeStubNode>) {
      extraNodes.set(node.id, node);
      return node;
    },
    emitNodeChange(page: typeof stub.currentPage, event: NodeChangeEvent) {
      emitCurrentPageEvent(page, 'nodechange', event);
    },
  };
}
