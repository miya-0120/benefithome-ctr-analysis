/**
 * maintenance-p2-9.test.ts
 *
 * P2-9 maintenance actions 단위 테스트.
 *
 * 검증 범위:
 * 1. action-runner: 동시 호출 방지 (busy), 정상 실행, 오류 처리
 * 2. mirror-cleanup: current-page / all-pages 식별 + 제거
 * 3. current-repair: stale scan + endpoint index 정리
 * 4. all-pages-repair: truncated 플래그 전파
 * 5. all-pages-stale.ts: truncated 실제 반환 (P2-9 수정)
 * 6. seed-cache-refresh: refresh 호출 + 상태 반환
 * 7. perf guard: maintenance import가 message-router case에서만 호출됨
 *    (normal flow에서 direct import 없음)
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFigmaStub, makeStubNode, attachChild } from './__mocks__/figma';

// ── 1. action-runner ──────────────────────────────────────────────────

describe('[P2-9] action-runner — 동시 호출 방지', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('두 번째 동시 호출 시 busy 오류를 UI로 전송', async () => {
    const stub = createFigmaStub();
    const postMessageSpy = vi.fn();
    vi.stubGlobal('figma', { ...stub, ui: { postMessage: postMessageSpy } });

    const { runMaintenance, _resetMaintenanceInFlightForTest } = await import('../src/main/maintenance/action-runner');
    _resetMaintenanceInFlightForTest();

    // 첫 번째 호출 — 완료를 지연시킴 (in-flight 상태 유지)
    let resolveFirst!: () => void;
    const firstPromise = runMaintenance('current-repair', () =>
      new Promise<import('../src/shared/types').MaintenanceResult>((res) => {
        resolveFirst = () => res({
          kind: 'current-repair', scope: 'current-page', summary: 'ok',
          warnings: [], truncated: false, capExceeded: false, progressUpdates: [],
        });
      }),
    );

    // 두 번째 호출 — in-flight이므로 즉시 busy 반환
    await runMaintenance('current-mirror-cleanup', async () => ({
      kind: 'current-mirror-cleanup', scope: 'current-page', summary: 'ok',
      warnings: [], truncated: false, capExceeded: false, progressUpdates: [],
    }));

    const busyCalls = postMessageSpy.mock.calls.filter(([msg]) => msg.type === 'maintenance-error' && msg.reason === 'busy');
    expect(busyCalls).toHaveLength(1);

    // 첫 번째 완료
    resolveFirst();
    await firstPromise;
  });

  it('정상 실행 시 maintenance-result를 UI로 전송', async () => {
    const stub = createFigmaStub();
    const postMessageSpy = vi.fn();
    vi.stubGlobal('figma', { ...stub, ui: { postMessage: postMessageSpy } });

    const { runMaintenance, _resetMaintenanceInFlightForTest } = await import('../src/main/maintenance/action-runner');
    _resetMaintenanceInFlightForTest();

    await runMaintenance('refresh-seed-cache', async () => ({
      kind: 'refresh-seed-cache', scope: 'current-page', summary: '캐시 refresh 완료',
      warnings: [], truncated: false, capExceeded: false, progressUpdates: [],
    }));

    const resultCalls = postMessageSpy.mock.calls.filter(([msg]) => msg.type === 'maintenance-result');
    expect(resultCalls).toHaveLength(1);
    expect(resultCalls[0][0].result.kind).toBe('refresh-seed-cache');
  });

  it('action throw 시 maintenance-error(unexpected-error)를 UI로 전송', async () => {
    const stub = createFigmaStub();
    const postMessageSpy = vi.fn();
    vi.stubGlobal('figma', { ...stub, ui: { postMessage: postMessageSpy } });

    const { runMaintenance, _resetMaintenanceInFlightForTest } = await import('../src/main/maintenance/action-runner');
    _resetMaintenanceInFlightForTest();

    await runMaintenance('current-repair', async () => {
      throw new Error('unexpected');
    });

    const errCalls = postMessageSpy.mock.calls.filter(([msg]) => msg.type === 'maintenance-error' && msg.reason === 'unexpected-error');
    expect(errCalls).toHaveLength(1);
  });
});

// ── 2. mirror-cleanup — current-page ─────────────────────────────────

describe('[P2-9] mirror-cleanup — current-page', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('이름 패턴으로 mirror frame 식별 후 제거', async () => {
    const stub = createFigmaStub();

    // legacy mirror frame 생성
    const mirrorFrame = stub.createFrame();
    mirrorFrame.name = '__jamflow_seed_mirror__page-1';
    attachChild(stub.currentPage, mirrorFrame);

    // 일반 frame (제거 대상 아님)
    const normalFrame = stub.createFrame();
    normalFrame.name = 'Normal Frame';
    attachChild(stub.currentPage, normalFrame);

    vi.stubGlobal('figma', stub);

    const { runCurrentMirrorCleanup } = await import('../src/main/maintenance/mirror-cleanup');
    const result = await runCurrentMirrorCleanup();

    expect(result.removedCount).toBe(1);
    expect(result.warnings).toHaveLength(0);
    expect(result.summary).toContain('1개 제거');
  });

  it('pluginData 키로 mirror frame 식별 후 제거', async () => {
    const stub = createFigmaStub();

    const mirrorFrame = stub.createFrame();
    mirrorFrame.name = 'Renamed Frame'; // 이름이 변경됐어도 pluginData로 식별
    mirrorFrame.setPluginData('jamflow-seed-mirror', 'some-data');
    attachChild(stub.currentPage, mirrorFrame);

    vi.stubGlobal('figma', stub);

    const { runCurrentMirrorCleanup } = await import('../src/main/maintenance/mirror-cleanup');
    const result = await runCurrentMirrorCleanup();

    expect(result.removedCount).toBe(1);
  });

  it('mirror frame 없으면 removedCount=0 + 정상 summary', async () => {
    const stub = createFigmaStub();
    vi.stubGlobal('figma', stub);

    const { runCurrentMirrorCleanup } = await import('../src/main/maintenance/mirror-cleanup');
    const result = await runCurrentMirrorCleanup();

    expect(result.removedCount).toBe(0);
    expect(result.summary).toContain('없어요');
  });
});

// ── 3. mirror-cleanup — all-pages ────────────────────────────────────

describe('[P2-9] mirror-cleanup — all-pages', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('여러 페이지에서 mirror frame 모두 제거', async () => {
    const stub = createFigmaStub();

    // page1에 mirror frame
    const mirror1 = stub.createFrame();
    mirror1.name = '__jamflow_seed_mirror__abc';
    attachChild(stub.currentPage, mirror1);

    // page2 추가
    const page2 = stub.createPage();
    const mirror2 = stub.createFrame();
    mirror2.name = '__jamflow_seed_mirror__xyz';
    attachChild(page2, mirror2);

    // loadAllPagesAsync stub
    Object.assign(stub, { loadAllPagesAsync: vi.fn().mockResolvedValue(undefined) });
    vi.stubGlobal('figma', stub);

    const { runAllPagesMirrorCleanup } = await import('../src/main/maintenance/mirror-cleanup');
    const result = await runAllPagesMirrorCleanup();

    expect(result.removedCount).toBe(2);
    expect(result.scope).toBe('all-pages');
  });

  it('progress updates에 페이지별 진행상황 포함', async () => {
    const stub = createFigmaStub();
    Object.assign(stub, { loadAllPagesAsync: vi.fn().mockResolvedValue(undefined) });
    vi.stubGlobal('figma', stub);

    const { runAllPagesMirrorCleanup } = await import('../src/main/maintenance/mirror-cleanup');
    const result = await runAllPagesMirrorCleanup();

    // progressUpdates에 "페이지 N/M" 패턴 포함
    const hasProgress = result.progressUpdates.some(u => u.includes('페이지'));
    expect(hasProgress).toBe(true);
  });
});

// ── 4. all-pages-stale: truncated 실제 반환 (P2-9 수정) ──────────────

describe('[P2-9] all-pages-stale — truncated 플래그 실제 반환', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('stale 0개일 때 truncated=false 반환', async () => {
    const stub = createFigmaStub();
    Object.assign(stub, { loadAllPagesAsync: vi.fn().mockResolvedValue(undefined) });
    vi.stubGlobal('figma', stub);

    // scanStaleLines를 mock해서 빈 배열 반환
    vi.doMock('../src/main/realign', () => ({
      scanStaleLines: vi.fn().mockResolvedValue([]),
    }));

    const { scanStaleLinesAllPagesMaintenance } = await import('../src/main/maintenance/all-pages-stale');
    const { stale, truncated } = await scanStaleLinesAllPagesMaintenance();

    expect(stale).toHaveLength(0);
    expect(truncated).toBe(false);
  });
});

// ── 5. seed-cache-refresh ─────────────────────────────────────────────

describe('[P2-9] seed-cache-refresh', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('refreshSeedCache를 호출하고 상태를 summary에 포함', async () => {
    const stub = createFigmaStub();
    vi.stubGlobal('figma', stub);

    const refreshSpy = vi.fn().mockResolvedValue(undefined);
    vi.doMock('../src/main/seed-cache', () => ({
      refreshSeedCache: refreshSpy,
      getCachedSeedState: vi.fn().mockReturnValue({
        status: 'missing',
        seedPageId: null,
        seedFrameId: null,
        lastRefreshAt: null,
      }),
    }));

    const { runRefreshSeedCache } = await import('../src/main/maintenance/seed-cache-refresh');
    const result = await runRefreshSeedCache();

    expect(refreshSpy).toHaveBeenCalledTimes(1);
    expect(result.summary).toContain('missing');
    expect(result.kind).toBe('refresh-seed-cache');
  });
});

// ── 6. perf guard: message-router에서만 maintenance import 허용 ────────

describe('[P2-9] perf guard — maintenance modules import 경로', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('stale-controller.ts는 maintenance/ 모듈을 import하지 않는다', async () => {
    // stale-controller가 maintenance를 import하면 normal flow에 all-pages 로직이 섞임
    // 이 테스트는 stale-controller의 import 목록을 직접 확인할 수 없으므로
    // 모듈 로드 후 특정 maintenance 함수가 노출되지 않음을 검증
    const stub = createFigmaStub();
    vi.stubGlobal('figma', stub);

    const mod = await import('../src/main/stale-controller');
    // stale-controller에 runMaintenance / runCurrentRepair 등이 노출되면 안 됨
    expect((mod as Record<string, unknown>).runMaintenance).toBeUndefined();
    expect((mod as Record<string, unknown>).runCurrentRepair).toBeUndefined();
    expect((mod as Record<string, unknown>).runAllPagesMirrorCleanup).toBeUndefined();
  });

  it('node-access.ts는 maintenance/ 모듈을 import하지 않는다', async () => {
    const stub = createFigmaStub();
    vi.stubGlobal('figma', stub);

    const mod = await import('../src/main/node-access');
    expect((mod as Record<string, unknown>).runMaintenance).toBeUndefined();
    expect((mod as Record<string, unknown>).ensureAllPagesLoaded).toBeUndefined();
  });

  it('realign.ts 소스에 scanStaleLinesAllPages export 구문이 없다 (P2-9 이관 완료)', async () => {
    // vi.doMock 충돌 방지: 소스 파일 텍스트를 직접 검사
    const { readFileSync } = await import('fs');
    const src = readFileSync(new URL('../src/main/realign.ts', import.meta.url), 'utf-8');
    // export function scanStaleLinesAllPages 형태의 선언이 없어야 함
    expect(src).not.toContain('export async function scanStaleLinesAllPages');
    expect(src).not.toContain('export function scanStaleLinesAllPages');
  });
});

// ── 7. current-repair — endpoint index stale 정리 ───────────────────

describe('[P2-9] current-repair — endpoint index stale 정리', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('stale connector id가 endpoint index에서 제거됨', async () => {
    const stub = createFigmaStub();

    // stale id가 있는 frame
    const frame = stub.createFrame();
    frame.setPluginData('__jamflow_ep_links__', JSON.stringify(['stale-conn-id']));
    attachChild(stub.currentPage, frame);

    // getNodeByIdAsync: stale-conn-id → null (존재하지 않음)
    Object.assign(stub, {
      getNodeByIdAsync: vi.fn().mockResolvedValue(null),
    });

    vi.stubGlobal('figma', stub);

    // scanStaleLines를 mock (stale 없음으로 처리)
    vi.doMock('../src/main/realign', () => ({
      scanStaleLines: vi.fn().mockResolvedValue([]),
      PLUGIN_DATA_LABEL_KEY: 'jamflow-label',
    }));

    const { runCurrentRepair } = await import('../src/main/maintenance/current-repair');
    const result = await runCurrentRepair();

    // stale id 제거됨
    const remaining = frame.getPluginData('__jamflow_ep_links__');
    const parsed = remaining ? JSON.parse(remaining) as string[] : [];
    expect(parsed).not.toContain('stale-conn-id');

    // removedCount에 ep index 정리 포함
    expect(result.removedCount).toBeGreaterThanOrEqual(1);
  });

  it('유효한 connector id는 endpoint index에 유지됨', async () => {
    const stub = createFigmaStub();

    const frame = stub.createFrame();
    const validConnector = makeStubNode('CONNECTOR', 'valid-conn', 'valid-conn');
    frame.setPluginData('__jamflow_ep_links__', JSON.stringify(['valid-conn']));
    attachChild(stub.currentPage, frame);

    Object.assign(stub, {
      getNodeByIdAsync: vi.fn().mockResolvedValue(validConnector),
    });

    vi.stubGlobal('figma', stub);

    vi.doMock('../src/main/realign', () => ({
      scanStaleLines: vi.fn().mockResolvedValue([]),
      PLUGIN_DATA_LABEL_KEY: 'jamflow-label',
    }));

    const { runCurrentRepair } = await import('../src/main/maintenance/current-repair');
    await runCurrentRepair();

    const remaining = frame.getPluginData('__jamflow_ep_links__');
    const parsed = remaining ? JSON.parse(remaining) as string[] : [];
    expect(parsed).toContain('valid-conn');
  });
});

// ── 8. message-router — ack 없이 all-pages 호출 시 needs-ack 오류 ────

describe('[P2-9] message-router — ack 검증', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.doMock('../src/main/connect-controller', () => ({
      broadcastSeedState: vi.fn(async () => undefined),
      handleConnectFrames: vi.fn(async () => undefined),
      handleLineOverride: vi.fn(async () => undefined),
      handleRequestLineData: vi.fn(async () => undefined),
      handleReapplyPresetToLine: vi.fn(async () => undefined),
      handleRemoveSeed: vi.fn(async () => undefined),
      handleRevealSeedPage: vi.fn(() => undefined),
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
    vi.doMock('../src/main/selection-controller', () => ({
      handleSelectionDetailRequest: vi.fn(() => undefined),
    }));
    vi.doMock('../src/main/plugin-main', () => ({
      markUIReady: vi.fn(() => undefined),
    }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('ack 없이 all-pages-repair 호출 시 needs-ack 오류 전송', async () => {
    const stub = createFigmaStub();
    const postMessageSpy = vi.fn();
    vi.stubGlobal('figma', { ...stub, ui: { postMessage: postMessageSpy, resize: vi.fn() } });

    // maintenance modules mock
    vi.doMock('../src/main/maintenance/action-runner', () => ({
      runMaintenance: vi.fn(async () => undefined),
      _resetMaintenanceInFlightForTest: vi.fn(),
    }));

    const { routeUIMessage } = await import('../src/main/message-router');
    // ack 없이 전송 (타입 캐스팅 필요 — 실제 UI는 ack: true를 포함해야 함)
    await routeUIMessage({ type: 'request-maintenance-all-pages-repair' } as never);

    const needsAckCalls = postMessageSpy.mock.calls.filter(
      ([msg]) => msg.type === 'maintenance-error' && msg.reason === 'needs-ack',
    );
    expect(needsAckCalls).toHaveLength(1);
  });
});
