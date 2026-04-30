/**
 * line-creator-seed.test.ts
 *
 * createLineFromSeed 의 early-return 분기 (중복 연결 / 잘못된 노드 / 씨앗 상태)
 * 및 seed clone 정상 경로의 중복 방지.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createFigmaStub, makeStubNode, attachChild } from './__mocks__/figma';
import type { FigmaStub, StubNode } from './__mocks__/figma';
import { SEED_PAGE_NAME } from '../src/main/constants';
import { PLUGIN_DATA_LINE_V2_KEY, PLUGIN_DATA_SEED_FRAME_KEY, SEED_PRESETS } from '../src/shared/types';
import type { LineDataV2, Preset } from '../src/shared/types';

const DEFAULT_PRESET: Preset = {
  ...SEED_PRESETS[0],
  labelOnByDefault: false,
  defaultLabel: '',
};

const LABEL_PRESET: Preset = {
  ...SEED_PRESETS[1],
  labelOnByDefault: true,
  defaultLabel: 'Yes',
};

function frameNode(id: string, x = 0, y = 0, w = 100, h = 100) {
  const n = makeStubNode('FRAME', id, `frame-${id}`);
  (n as unknown as { absoluteBoundingBox: { x: number; y: number; width: number; height: number } | null })
    .absoluteBoundingBox = { x, y, width: w, height: h };
  return n;
}

function seedFrameData(connectorNodeId = 'seed-connector') {
  return JSON.stringify({
    pluginId: 'jamflow',
    seedVersion: '1.0.0',
    kind: 'connector-seed',
    injectedAt: new Date().toISOString(),
    sourceHint: 'pasted-from-figjam',
    connectorNodeId,
  });
}

function lineData(fromNodeId: string, toNodeId: string, connectorId: string): LineDataV2 {
  return {
    pluginId: 'jamflow',
    version: '1.1.0',
    _complete: true,
    presetId: DEFAULT_PRESET.id,
    fromNodeId,
    toNodeId,
    label: { enabled: false, text: '', nodeId: null },
    nodeIds: { connector: connectorId },
  };
}

function jamFlowConnector(id: string, fromNodeId: string, toNodeId: string) {
  const connector = makeStubNode('CONNECTOR', id, `connector-${id}`);
  connector.setPluginData(
    PLUGIN_DATA_LINE_V2_KEY,
    JSON.stringify(lineData(fromNodeId, toNodeId, id)),
  );
  return connector;
}

function connectorNode(id: string) {
  const connector = makeStubNode('CONNECTOR', id, `connector-${id}`);
  Object.assign(connector, {
    absoluteBoundingBox: { x: 0, y: 0, width: 120, height: 40 },
    connectorStart: { endpointNodeId: 'seed-start', magnet: 'AUTO' },
    connectorEnd: { endpointNodeId: 'seed-end', magnet: 'AUTO' },
    locked: true,
  });
  return connector;
}

function installReadySeed(stub: FigmaStub, clonedConnectorId = 'connector-cloned') {
  const seedPage = stub.createPage();
  seedPage.name = SEED_PAGE_NAME;

  const seedFrame = stub.createFrame();
  seedFrame.setPluginData(PLUGIN_DATA_SEED_FRAME_KEY, seedFrameData('seed-connector'));
  const seedConnector = connectorNode('seed-connector');
  attachChild(seedFrame, seedConnector);
  attachChild(seedPage, seedFrame);

  const clonedFrame = makeStubNode('FRAME', `wrapper-${clonedConnectorId}`, 'cloned-seed-wrapper');
  Object.assign(clonedFrame, { x: 0, y: 0, width: 80, height: 36 });
  const clonedConnector = connectorNode(clonedConnectorId);
  attachChild(clonedFrame, clonedConnector);

  const clone = vi.fn(() => clonedFrame);
  (seedFrame as unknown as { clone: () => StubNode }).clone = clone;

  return { seedPage, seedFrame, seedConnector, clonedFrame, clonedConnector, clone };
}

function defineEndpointSettersThatReparent(
  connector: StubNode,
  startParent: StubNode,
  endParent: StubNode,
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

function parseStoredLineData(connector: StubNode): LineDataV2 {
  const raw = connector.getPluginData(PLUGIN_DATA_LINE_V2_KEY);
  expect(raw).not.toBe('');
  return JSON.parse(raw) as LineDataV2;
}

function readConnectorLabelText(connector: StubNode): string {
  const text = (connector as StubNode & { text?: { characters?: string } }).text;
  return typeof text?.characters === 'string' ? text.characters : '';
}

function mockReadySeedClone() {
  let nextId = 1;
  const cloneFromSeed = vi.fn(() => {
    const connector = makeStubNode('CONNECTOR', `connector-created-${nextId++}`, 'connector-created');
    const figmaStub = (globalThis as unknown as {
      figma: {
        currentPage: { appendChild: (child: unknown) => void };
        getNodeByIdAsync: (id: string) => Promise<unknown>;
      };
    }).figma;
    figmaStub.currentPage.appendChild(connector);
    // hotfix v2: pluginData index 검증 (findExistingConnectorByPluginDataIndex)이
    // 만들어진 connector를 찾을 수 있도록 stub.getNodeByIdAsync에 등록.
    const origGetNodeByIdAsync = figmaStub.getNodeByIdAsync;
    figmaStub.getNodeByIdAsync = (async (id: string) => {
      if (id === connector.id) return connector;
      return origGetNodeByIdAsync(id);
    }) as typeof figmaStub.getNodeByIdAsync;
    return { connector };
  });

  vi.doMock('../src/main/seed-manager', () => ({
    getSeedState: vi.fn(() => 'ready'),
    prepareSeedPageAccess: vi.fn(async () => undefined),
    cloneFromSeed,
  }));

  return { cloneFromSeed };
}

describe('createLineFromSeed — early-return 분기', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.doUnmock('../src/main/seed-manager');
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("attachedConnectors에 같은 프레임 쌍이 있으면 'already_connected' 반환 (page scan 없음)", async () => {
    const stub = createFigmaStub();
    vi.stubGlobal('figma', stub);
    const { createLineFromSeed } = await import('../src/main/line-creator');

    const fromN = frameNode('A');
    const toN = frameNode('B', 200);

    const existingConnector = jamFlowConnector('connector-existing', fromN.id, toN.id);
    Object.assign(existingConnector, {
      connectorStart: { endpointNodeId: fromN.id, magnet: 'AUTO' },
      connectorEnd: { endpointNodeId: toN.id, magnet: 'AUTO' },
    });
    (fromN as unknown as Record<string, unknown>).attachedConnectors = [existingConnector];
    (toN as unknown as Record<string, unknown>).attachedConnectors = [existingConnector];

    const result = await createLineFromSeed({
      fromNode: fromN as unknown as FrameNode,
      toNode: toN as unknown as FrameNode,
      preset: DEFAULT_PRESET,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('already_connected');
  });

  it("absoluteBoundingBox가 없으면 'invalid_node' 반환", async () => {
    const stub = createFigmaStub();
    vi.stubGlobal('figma', stub);
    const { createLineFromSeed } = await import('../src/main/line-creator');

    const fromN = frameNode('A');
    const toN = frameNode('B');
    (toN as unknown as { absoluteBoundingBox: null }).absoluteBoundingBox = null;

    const result = await createLineFromSeed({
      fromNode: fromN as unknown as FrameNode,
      toNode: toN as unknown as FrameNode,
      preset: DEFAULT_PRESET,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('invalid_node');
  });

  it("씨앗 없으면 'seed_missing' 반환", async () => {
    const stub = createFigmaStub();
    vi.stubGlobal('figma', stub);
    const { createLineFromSeed } = await import('../src/main/line-creator');

    const fromN = frameNode('A');
    const toN = frameNode('B', 200);

    const result = await createLineFromSeed({
      fromNode: fromN as unknown as FrameNode,
      toNode: toN as unknown as FrameNode,
      preset: DEFAULT_PRESET,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('seed_missing');
  });

  it("씨앗 Frame은 있으나 CONNECTOR 자식 없으면 'seed_corrupt'", async () => {
    const stub = createFigmaStub();
    const seedPage = stub.createPage();
    seedPage.name = SEED_PAGE_NAME;
    const seedFrame = stub.createFrame();
    seedFrame.setPluginData(
      PLUGIN_DATA_SEED_FRAME_KEY,
      seedFrameData('connector-x'),
    );
    attachChild(seedPage, seedFrame);
    vi.stubGlobal('figma', stub);
    const { createLineFromSeed } = await import('../src/main/line-creator');

    const fromN = frameNode('A');
    const toN = frameNode('B', 200);

    const result = await createLineFromSeed({
      fromNode: fromN as unknown as FrameNode,
      toNode: toN as unknown as FrameNode,
      preset: DEFAULT_PRESET,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('seed_corrupt');
  });

  it('seed clone 정상 경로에서 connector와 label을 생성하고 line-v2 pluginData를 저장한다', async () => {
    vi.useFakeTimers();
    const stub = createFigmaStub();
    const fromN = frameNode('A', 0, 0, 100, 100);
    const toN = frameNode('B', 260, 0, 100, 100);
    attachChild(stub.currentPage, fromN);
    attachChild(stub.currentPage, toN);
    const { clonedConnector, clone } = installReadySeed(stub, 'connector-created-happy');
    vi.stubGlobal('figma', stub);

    const { resetFontCache } = await import('../src/main/loadFont');
    resetFontCache();
    const { createLineFromSeed } = await import('../src/main/line-creator');

    const result = await createLineFromSeed({
      fromNode: fromN as unknown as FrameNode,
      toNode: toN as unknown as FrameNode,
      preset: LABEL_PRESET,
    });

    expect(result.ok).toBe(true);
    expect(clone).toHaveBeenCalledTimes(1);
    expect(stub.currentPage.children).toContain(clonedConnector);
    expect(readConnectorLabelText(clonedConnector)).toBe(LABEL_PRESET.defaultLabel);

    const stored = parseStoredLineData(clonedConnector);
    expect(stored).toMatchObject({
      pluginId: 'jamflow',
      version: '1.1.0',
      _complete: true,
      presetId: LABEL_PRESET.id,
      fromNodeId: fromN.id,
      toNodeId: toN.id,
      label: {
        enabled: true,
        text: LABEL_PRESET.defaultLabel,
        nodeId: null,
      },
      nodeIds: {
        connector: clonedConnector.id,
      },
    });
    if (result.ok) {
      expect(result.connectorId).toBe(clonedConnector.id);
      expect(result.lineData).toEqual(stored);
    }
  });

  it('cloneFromSeed가 connector를 clone하고 endpoint rebind 후 currentPage로 되돌리며 pluginData를 저장한다', async () => {
    vi.useFakeTimers();
    const stub = createFigmaStub();
    const fromN = frameNode('A', 0, 0, 100, 100);
    const toN = frameNode('B', 260, 20, 120, 100);
    attachChild(stub.currentPage, fromN);
    attachChild(stub.currentPage, toN);
    const { clonedFrame, clonedConnector, clone } = installReadySeed(stub, 'connector-rebound');
    defineEndpointSettersThatReparent(clonedConnector, fromN, toN);
    vi.stubGlobal('figma', stub);

    const { resetFontCache } = await import('../src/main/loadFont');
    resetFontCache();
    const { createLineFromSeed } = await import('../src/main/line-creator');

    const result = await createLineFromSeed({
      fromNode: fromN as unknown as FrameNode,
      toNode: toN as unknown as FrameNode,
      preset: LABEL_PRESET,
    });

    expect(result.ok).toBe(true);
    expect(clone).toHaveBeenCalledTimes(1);
    expect(clonedConnector.parent).toBe(stub.currentPage);
    expect(stub.currentPage.children).toContain(clonedConnector);
    expect(stub.currentPage.children).not.toContain(clonedFrame);
    expect(fromN.children).not.toContain(clonedConnector);
    expect(toN.children).not.toContain(clonedConnector);
    expect((clonedConnector as unknown as { connectorStart: unknown }).connectorStart).toEqual({
      endpointNodeId: fromN.id,
      magnet: 'AUTO',
    });
    expect((clonedConnector as unknown as { connectorEnd: unknown }).connectorEnd).toEqual({
      endpointNodeId: toN.id,
      magnet: 'AUTO',
    });
    expect(readConnectorLabelText(clonedConnector)).toBe(LABEL_PRESET.defaultLabel);

    const stored = parseStoredLineData(clonedConnector);
    expect(stored.nodeIds.connector).toBe(clonedConnector.id);
    expect(stored.nodeIds.label).toBeUndefined();
    expect(stored.label.enabled).toBe(true);
    expect(stored.label.nodeId).toBeNull();
    expect(stored.fromNodeId).toBe(fromN.id);
    expect(stored.toNodeId).toBe(toN.id);
  });

  it('plugin reopen 후에도 endpoint pluginData index로 중복 생성을 막는다 (page scan 없음)', async () => {
    vi.useFakeTimers();
    const stub = createFigmaStub();
    const fromN = frameNode('A', 0, 0, 100, 100);
    const toN = frameNode('B', 260, 0, 100, 100);
    attachChild(stub.currentPage, fromN);
    attachChild(stub.currentPage, toN);
    const { clonedConnector, clone } = installReadySeed(stub, 'connector-created-before-reopen');

    // endpoint pluginData index가 재스캔 역할.
    // clonedConnector가 getNodeByIdAsync로 조회 가능하도록 stub에 등록
    const origGetNodeByIdAsync = stub.getNodeByIdAsync.bind(stub);
    stub.getNodeByIdAsync = (async (id: string) => {
      if (id === clonedConnector.id) return clonedConnector as unknown as StubNode;
      return origGetNodeByIdAsync(id);
    }) as typeof stub.getNodeByIdAsync;

    vi.stubGlobal('figma', stub);

    const { createLineFromSeed } = await import('../src/main/line-creator');

    const input = {
      fromNode: fromN as unknown as FrameNode,
      toNode: toN as unknown as FrameNode,
      preset: DEFAULT_PRESET,
    };
    const first = await createLineFromSeed(input);
    expect(first.ok).toBe(true);
    expect(parseStoredLineData(clonedConnector).fromNodeId).toBe(fromN.id);
    // 첫 생성 후 endpoint pluginData에 connector id 저장됨 확인
    const EP_KEY = '__jamflow_ep_links__';
    const fromLinks = JSON.parse((fromN as unknown as { getPluginData(k: string): string }).getPluginData(EP_KEY) || '[]') as string[];
    expect(fromLinks).toContain(clonedConnector.id);

    vi.resetModules();
    const { createLineFromSeed: reopenedCreateLineFromSeed } = await import('../src/main/line-creator');

    const second = await reopenedCreateLineFromSeed(input);
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.reason).toBe('already_connected');
    expect(clone).toHaveBeenCalledTimes(1);
  });

  it('현재 페이지에 같은 프레임 쌍이 없으면 신규 연결을 생성한다', async () => {
    const stub = createFigmaStub();
    vi.stubGlobal('figma', stub);
    const { cloneFromSeed } = mockReadySeedClone();
    const { createLineFromSeed } = await import('../src/main/line-creator');

    const fromN = frameNode('A');
    const toN = frameNode('B', 200);

    const result = await createLineFromSeed({
      fromNode: fromN as unknown as FrameNode,
      toNode: toN as unknown as FrameNode,
      preset: DEFAULT_PRESET,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.lineData.fromNodeId).toBe(fromN.id);
      expect(result.lineData.toNodeId).toBe(toN.id);
      expect(result.connectorId).toBe('connector-created-1');
    }
    expect(cloneFromSeed).toHaveBeenCalledTimes(1);
  });

  it('같은 프레임 쌍을 여러 번 요청해도 최초 1회만 생성한다 (endpoint pluginData index로 막힘)', async () => {
    const stub = createFigmaStub();
    vi.stubGlobal('figma', stub);
    const { cloneFromSeed } = mockReadySeedClone();
    const { createLineFromSeed } = await import('../src/main/line-creator');

    const fromN = frameNode('A');
    const toN = frameNode('B', 200);
    const input = {
      fromNode: fromN as unknown as FrameNode,
      toNode: toN as unknown as FrameNode,
      preset: DEFAULT_PRESET,
    };

    const first = await createLineFromSeed(input);
    const second = await createLineFromSeed(input);
    const third = await createLineFromSeed(input);

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.reason).toBe('already_connected');
    expect(third.ok).toBe(false);
    if (!third.ok) expect(third.reason).toBe('already_connected');
    expect(cloneFromSeed).toHaveBeenCalledTimes(1);
  });
});

// ── PR-5 T-E1~E5: attachedConnectors fallback 관대화 + 오탐 방지 ──────────────

describe('findExistingConnectorByAttachedConnectors — PR-5 fallback 관대화', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.doUnmock('../src/main/seed-manager');
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /**
   * T-E1: fromNode.attachedConnectors만 있을 때 already_connected 감지.
   * toNode에 attachedConnectors가 없어도 fromNode 쪽 배열로 fallback이 동작해야 한다.
   */
  it("T-E1: fromNode attachedConnectors만 있어도 'already_connected' 감지", async () => {
    const stub = createFigmaStub();
    vi.stubGlobal('figma', stub);
    const { createLineFromSeed } = await import('../src/main/line-creator');

    const fromN = frameNode('A');
    const toN = frameNode('B', 200);

    const existingConnector = jamFlowConnector('connector-existing-te1', fromN.id, toN.id);
    Object.assign(existingConnector, {
      connectorStart: { endpointNodeId: fromN.id, magnet: 'AUTO' },
      connectorEnd: { endpointNodeId: toN.id, magnet: 'AUTO' },
    });
    // fromNode에만 attachedConnectors 설정, toNode에는 없음
    (fromN as unknown as Record<string, unknown>).attachedConnectors = [existingConnector];
    // toN에는 attachedConnectors 미설정 (undefined)

    const result = await createLineFromSeed({
      fromNode: fromN as unknown as FrameNode,
      toNode: toN as unknown as FrameNode,
      preset: DEFAULT_PRESET,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('already_connected');
  });

  /**
   * T-E2: toNode.attachedConnectors만 있을 때 already_connected 감지.
   * fromNode에 attachedConnectors가 없어도 toNode 쪽 배열로 fallback이 동작해야 한다.
   */
  it("T-E2: toNode attachedConnectors만 있어도 'already_connected' 감지", async () => {
    const stub = createFigmaStub();
    vi.stubGlobal('figma', stub);
    const { createLineFromSeed } = await import('../src/main/line-creator');

    const fromN = frameNode('A');
    const toN = frameNode('B', 200);

    const existingConnector = jamFlowConnector('connector-existing-te2', fromN.id, toN.id);
    Object.assign(existingConnector, {
      connectorStart: { endpointNodeId: fromN.id, magnet: 'AUTO' },
      connectorEnd: { endpointNodeId: toN.id, magnet: 'AUTO' },
    });
    // toNode에만 attachedConnectors 설정, fromNode에는 없음
    (toN as unknown as Record<string, unknown>).attachedConnectors = [existingConnector];
    // fromN에는 attachedConnectors 미설정 (undefined)

    const result = await createLineFromSeed({
      fromNode: fromN as unknown as FrameNode,
      toNode: toN as unknown as FrameNode,
      preset: DEFAULT_PRESET,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('already_connected');
  });

  /**
   * T-E3: unrelated connector는 isConnectorForPair에서 거부되어 오탐 방지.
   * endpoint pair가 다른 노드를 잇는 connector는 감지하지 않아야 한다.
   */
  it('T-E3: unrelated connector는 감지하지 않음 (오탐 방지)', async () => {
    const stub = createFigmaStub();
    vi.stubGlobal('figma', stub);
    const { cloneFromSeed } = mockReadySeedClone();
    const { createLineFromSeed } = await import('../src/main/line-creator');

    const fromN = frameNode('A');
    const toN = frameNode('B', 200);
    const unrelatedC = frameNode('C', 400);

    // connector는 A-C를 잇는 것 (A-B pair가 아님)
    const unrelatedConnector = jamFlowConnector('connector-unrelated-te3', fromN.id, unrelatedC.id);
    Object.assign(unrelatedConnector, {
      connectorStart: { endpointNodeId: fromN.id, magnet: 'AUTO' },
      connectorEnd: { endpointNodeId: unrelatedC.id, magnet: 'AUTO' },
    });
    // fromNode에 unrelated connector가 attachedConnectors로 붙어있는 상황
    (fromN as unknown as Record<string, unknown>).attachedConnectors = [unrelatedConnector];

    const result = await createLineFromSeed({
      fromNode: fromN as unknown as FrameNode,
      toNode: toN as unknown as FrameNode,
      preset: DEFAULT_PRESET,
    });
    // A-C connector가 있어도 A-B 연결은 새로 생성되어야 함
    expect(result.ok).toBe(true);
    expect(cloneFromSeed).toHaveBeenCalledTimes(1);
  });

  /**
   * T-E4: LineData pair가 맞지 않으면 감지하지 않음.
   * connector endpoint는 A-B를 잇지만 LineData(pluginData)의 fromNodeId/toNodeId가 다른 경우 거부.
   */
  it('T-E4: LineData pair mismatch 시 감지하지 않음 (오탐 방지)', async () => {
    const stub = createFigmaStub();
    vi.stubGlobal('figma', stub);
    const { cloneFromSeed } = mockReadySeedClone();
    const { createLineFromSeed } = await import('../src/main/line-creator');

    const fromN = frameNode('A');
    const toN = frameNode('B', 200);
    const otherFrom = frameNode('X', 600);
    const otherTo = frameNode('Y', 800);

    // endpoint는 A-B를 잇지만 LineData는 X-Y pair를 기록한 stale connector
    const staleConnector = jamFlowConnector('connector-stale-te4', otherFrom.id, otherTo.id);
    Object.assign(staleConnector, {
      connectorStart: { endpointNodeId: fromN.id, magnet: 'AUTO' },
      connectorEnd: { endpointNodeId: toN.id, magnet: 'AUTO' },
    });
    (fromN as unknown as Record<string, unknown>).attachedConnectors = [staleConnector];

    const result = await createLineFromSeed({
      fromNode: fromN as unknown as FrameNode,
      toNode: toN as unknown as FrameNode,
      preset: DEFAULT_PRESET,
    });
    // LineData가 X-Y pair이므로 A-B 연결로 감지하면 안 됨
    expect(result.ok).toBe(true);
    expect(cloneFromSeed).toHaveBeenCalledTimes(1);
  });

  /**
   * T-E5: PR-1 회귀 — alreadyConnected two-frames preset click.
   * 양쪽 attachedConnectors 모두 있는 기존 케이스도 여전히 감지되어야 함.
   */
  it("T-E5 PR-1 회귀: 양쪽 attachedConnectors 모두 있을 때 'already_connected' 유지", async () => {
    const stub = createFigmaStub();
    vi.stubGlobal('figma', stub);
    const { createLineFromSeed } = await import('../src/main/line-creator');

    const fromN = frameNode('A');
    const toN = frameNode('B', 200);

    const existingConnector = jamFlowConnector('connector-existing-te5', fromN.id, toN.id);
    Object.assign(existingConnector, {
      connectorStart: { endpointNodeId: fromN.id, magnet: 'AUTO' },
      connectorEnd: { endpointNodeId: toN.id, magnet: 'AUTO' },
    });
    // 양쪽 모두 attachedConnectors 설정 (PR-1 기존 케이스와 동일)
    (fromN as unknown as Record<string, unknown>).attachedConnectors = [existingConnector];
    (toN as unknown as Record<string, unknown>).attachedConnectors = [existingConnector];

    const result = await createLineFromSeed({
      fromNode: fromN as unknown as FrameNode,
      toNode: toN as unknown as FrameNode,
      preset: DEFAULT_PRESET,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('already_connected');
  });
});
