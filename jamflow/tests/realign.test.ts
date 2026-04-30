import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFigmaStub, makeStubNode, attachChild, type StubNode } from './__mocks__/figma';
import { PLUGIN_DATA_LINE_V2_KEY, type LineDataV2 } from '../src/shared/types';

type FindableStubNode = StubNode & {
  removed?: boolean;
  findAll?: (predicate: (node: StubNode) => boolean) => StubNode[];
};

function installFindAll(page: StubNode): void {
  (page as FindableStubNode).findAll = vi.fn((predicate) => {
    const matches: StubNode[] = [];

    const visit = (node: StubNode): void => {
      for (const child of node.children ?? []) {
        if (predicate(child)) matches.push(child);
        visit(child);
      }
    };

    visit(page);
    return matches;
  });
}

function lineData(
  fromNodeId: string,
  toNodeId: string,
  connectorId: string,
  labelNodeId: string | null,
): LineDataV2 {
  return {
    pluginId: 'jamflow',
    version: '1.1.0',
    _complete: true,
    presetId: 'default',
    fromNodeId,
    toNodeId,
    label: { enabled: labelNodeId !== null, text: labelNodeId ? 'Label' : '', nodeId: labelNodeId },
    nodeIds: { connector: connectorId, label: labelNodeId },
  };
}

function jamFlowConnector(
  id: string,
  fromNodeId: string,
  toNodeId: string,
  labelNodeId: string | null,
): StubNode {
  const connector = makeStubNode('CONNECTOR', id, id);
  connector.setPluginData(
    PLUGIN_DATA_LINE_V2_KEY,
    JSON.stringify(lineData(fromNodeId, toNodeId, id, labelNodeId)),
  );
  return connector;
}

describe('scanStaleLines', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('orphan connector와 참조 label을 실제 제거 노드 기준으로 각각 한 번만 집계한다', async () => {
    const stub = createFigmaStub();
    installFindAll(stub.currentPage);

    const toNode = stub.createFrame();
    const label = stub.createFrame();
    const connector = jamFlowConnector('connector-1', 'missing-from-node', toNode.id, label.id);

    const { PLUGIN_DATA_LABEL_KEY, scanStaleLines } = await import('../src/main/realign');
    label.setPluginData(PLUGIN_DATA_LABEL_KEY, JSON.stringify({ lineId: 'line-1', anchor: { x: 0, y: 0 } }));

    attachChild(stub.currentPage, toNode);
    attachChild(stub.currentPage, connector);
    attachChild(stub.currentPage, label);
    vi.stubGlobal('figma', stub);

    const stale = await scanStaleLines();

    expect(stale).toHaveLength(2);
    expect(stale.filter((item) => item.node.id === connector.id)).toHaveLength(1);
    expect(stale.filter((item) => item.node.id === label.id)).toHaveLength(1);
    expect(stale.filter((item) => item.reason === 'orphan-label' && item.node.id === label.id)).toHaveLength(1);
    expect(stale.find((item) => item.node.id === connector.id)).toMatchObject({
      reason: 'orphan-connector',
      node: connector,
      labelNodeId: null,
    });
  });

  it('이미 removed 된 label node는 orphan-label 후보에서 제외한다', async () => {
    const stub = createFigmaStub();
    installFindAll(stub.currentPage);

    const label = stub.createFrame() as FindableStubNode;
    const { PLUGIN_DATA_LABEL_KEY, scanStaleLines } = await import('../src/main/realign');
    label.setPluginData(PLUGIN_DATA_LABEL_KEY, JSON.stringify({ lineId: 'line-removed', anchor: { x: 0, y: 0 } }));
    label.removed = true;

    attachChild(stub.currentPage, label);
    vi.stubGlobal('figma', stub);

    await expect(scanStaleLines()).resolves.toEqual([]);
  });

  /**
   * P0-6: current-page 범위에서는 capped DFS로 현재 페이지만 스캔한다.
   * page.findAll은 더 이상 호출되지 않음 — otherPage 스캔 0회 검증.
   */
  it('current-page 범위에서는 현재 페이지만 스캔하고 otherPage는 스캔하지 않는다', async () => {
    const stub = createFigmaStub();
    const otherPage = stub.createPage();
    // P0-6: findAll이 호출되는지 감시용 spy (호출되면 안 됨)
    const otherPageFindAllSpy = vi.fn().mockImplementation(() => {
      throw new Error('[P0-6 violation] otherPage.findAll must not be called in current-page scope');
    });
    (otherPage as FindableStubNode).findAll = otherPageFindAllSpy;

    const currentLabel = stub.createFrame();
    const otherLabel = stub.createFrame();
    const { PLUGIN_DATA_LABEL_KEY, scanStaleLines } = await import('../src/main/realign');
    currentLabel.setPluginData(PLUGIN_DATA_LABEL_KEY, JSON.stringify({ lineId: 'line-current' }));
    otherLabel.setPluginData(PLUGIN_DATA_LABEL_KEY, JSON.stringify({ lineId: 'line-other' }));

    attachChild(stub.currentPage, currentLabel);
    attachChild(otherPage, otherLabel);
    vi.stubGlobal('figma', stub);

    const stale = await scanStaleLines({ scope: 'current-page' });

    // currentLabel만 고아로 잡힘 (otherLabel은 다른 페이지이므로 스캔 X)
    expect(stale.map((item) => item.node.id)).toEqual([currentLabel.id]);
    // otherPage.findAll 미호출 확인 (capped DFS는 page.children을 직접 순회하므로 findAll 없음)
    expect(otherPageFindAllSpy).not.toHaveBeenCalled();
  });

  /**
   * P0-6: 기본 scope = current-page (변경 전: all-pages).
   * scanStaleLines() 인자 없이 호출 시 current-page만 스캔.
   * all-pages 스캔은 scanStaleLinesAllPages() 명시 호출 또는 scope: 'all-pages' 옵션 필요.
   */
  it('기본 scope는 current-page — 다른 페이지 라벨은 기본 스캔에 포함되지 않는다', async () => {
    const stub = createFigmaStub();
    const otherPage = stub.createPage();

    const currentLabel = stub.createFrame();
    const otherLabel = stub.createFrame();
    const { PLUGIN_DATA_LABEL_KEY, scanStaleLines } = await import('../src/main/realign');
    currentLabel.setPluginData(PLUGIN_DATA_LABEL_KEY, JSON.stringify({ lineId: 'line-current' }));
    otherLabel.setPluginData(PLUGIN_DATA_LABEL_KEY, JSON.stringify({ lineId: 'line-other' }));

    attachChild(stub.currentPage, currentLabel);
    attachChild(otherPage, otherLabel);
    vi.stubGlobal('figma', stub);

    // 기본 호출 (scope 없음) → current-page만 스캔
    const stale = await scanStaleLines();
    expect(stale.map((item) => item.node.id)).toEqual([currentLabel.id]);
  });

  /**
   * P0-6: all-pages 스캔은 scope: 'all-pages' 명시 시에만 동작.
   * ensureAllPagesLoaded는 maintenance/all-pages-stale.ts에서 보장해야 함.
   * 이 테스트에서는 stub이 이미 두 페이지를 가지므로 로드 상태 시뮬레이션으로 충분.
   */
  it('scope: all-pages 명시 시 전체 페이지 고아를 스캔한다', async () => {
    const stub = createFigmaStub();
    // all-pages 경로: ensureAllPagesLoaded mock (maintenance 모듈)
    vi.doMock('../src/main/maintenance/load-all', () => ({
      ensureAllPagesLoaded: vi.fn(async () => undefined),
    }));

    const otherPage = stub.createPage();

    const currentLabel = stub.createFrame();
    const otherLabel = stub.createFrame();
    const { PLUGIN_DATA_LABEL_KEY, scanStaleLines } = await import('../src/main/realign');
    const { scanStaleLinesAllPagesMaintenance } = await import('../src/main/maintenance/all-pages-stale');
    currentLabel.setPluginData(PLUGIN_DATA_LABEL_KEY, JSON.stringify({ lineId: 'line-current' }));
    otherLabel.setPluginData(PLUGIN_DATA_LABEL_KEY, JSON.stringify({ lineId: 'line-other' }));

    attachChild(stub.currentPage, currentLabel);
    attachChild(otherPage, otherLabel);
    vi.stubGlobal('figma', stub);

    // scope 명시 — 두 페이지 모두 스캔
    const stale = await scanStaleLines({ scope: 'all-pages' });
    expect(stale.map((item) => item.node.id).sort()).toEqual([currentLabel.id, otherLabel.id].sort());

    // scanStaleLinesAllPagesMaintenance 동일 결과 (P2-9: maintenance/all-pages-stale로 이관)
    const { stale: stale2 } = await scanStaleLinesAllPagesMaintenance();
    expect(stale2.map((item) => item.node.id).sort()).toEqual([currentLabel.id, otherLabel.id].sort());
  });

  /**
   * P0-6: capped DFS — page.findAll 미호출 검증.
   * collectScanCandidates는 page.children을 직접 순회하므로 findAll을 throw로 설정해도 통과해야 함.
   */
  it('capped DFS: page.findAll 미호출 — throw spy 설치 후 에러 없이 완료', async () => {
    const stub = createFigmaStub();

    const findAllSpy = vi.fn().mockImplementation(() => {
      throw new Error('[P0-6 violation] page.findAll must not be called in capped DFS');
    });
    (stub.currentPage as FindableStubNode).findAll = findAllSpy;

    const label = stub.createFrame();
    const { PLUGIN_DATA_LABEL_KEY, scanStaleLines } = await import('../src/main/realign');
    label.setPluginData(PLUGIN_DATA_LABEL_KEY, JSON.stringify({ lineId: 'line-dfs-test' }));
    attachChild(stub.currentPage, label);
    vi.stubGlobal('figma', stub);

    // findAll throw임에도 에러 없이 완료 = capped DFS 경로 사용 확인
    await expect(scanStaleLines()).resolves.toHaveLength(1);
    expect(findAllSpy).not.toHaveBeenCalled();
  });

  /**
   * P0-6: capped DFS 한도 검증.
   * maxVisitedNodes 초과 시 truncated (결과 부분적) + console.warn 발생.
   */
  it('capped DFS: maxVisitedNodes 초과 시 truncated — console.warn 발생', async () => {
    const stub = createFigmaStub();
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    // 노드 5개 생성
    for (let i = 0; i < 5; i++) {
      const frame = stub.createFrame();
      attachChild(stub.currentPage, frame);
    }

    const { scanStaleLines } = await import('../src/main/realign');
    vi.stubGlobal('figma', stub);

    // maxVisitedNodes=2로 강제 — 5개 중 2개만 보고 나머지 truncated
    await scanStaleLines({ maxVisitedNodes: 2 });

    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('[JamFlow] scanStaleLines: scan truncated by safety limit'),
      expect.any(Object),
    );

    warnSpy.mockRestore();
  });
});

/**
 * P0-6 perf guard: scanStaleLines 기본 호출에서 page.findAll / loadAllPagesAsync 0회 검증.
 */
describe('[P0-6] perf guard — scanStaleLines 기본 호출 금지 API 미호출', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('기본 scanStaleLines() 호출 시 loadAllPagesAsync 0회', async () => {
    const stub = createFigmaStub();
    const loadAllPagesSpy = vi.fn().mockRejectedValue(
      new Error('[P0-6 violation] loadAllPagesAsync must not be called in normal flow'),
    );
    Object.assign(stub, { loadAllPagesAsync: loadAllPagesSpy });
    vi.stubGlobal('figma', stub);

    const { scanStaleLines } = await import('../src/main/realign');
    // scope 없음 → current-page → loadAllPagesAsync 호출 없어야 함
    await scanStaleLines();

    expect(loadAllPagesSpy).not.toHaveBeenCalled();
  });

  it('기본 scanStaleLines() 호출 시 currentPage.findAll 0회', async () => {
    const stub = createFigmaStub();
    const findAllSpy = vi.fn().mockImplementation(() => {
      throw new Error('[P0-6 violation] currentPage.findAll must not be called');
    });
    (stub.currentPage as FindableStubNode).findAll = findAllSpy;
    vi.stubGlobal('figma', stub);

    const { scanStaleLines } = await import('../src/main/realign');
    await expect(scanStaleLines()).resolves.not.toThrow();
    expect(findAllSpy).not.toHaveBeenCalled();
  });

  it('handleCleanOrphans 호출 시 loadAllPagesAsync 0회', async () => {
    const stub = createFigmaStub();
    const loadAllPagesSpy = vi.fn().mockRejectedValue(
      new Error('[P0-6 violation] loadAllPagesAsync in handleCleanOrphans'),
    );
    Object.assign(stub, {
      loadAllPagesAsync: loadAllPagesSpy,
      ui: { postMessage: vi.fn() },
    });
    vi.stubGlobal('figma', stub);

    const { handleCleanOrphans } = await import('../src/main/stale-controller');
    await handleCleanOrphans();

    expect(loadAllPagesSpy).not.toHaveBeenCalled();
  });
});
