/**
 * JamFlow — Plugin Main
 *
 * index.ts에서 case 'open' 시 initPlugin() 호출.
 * 이 파일은 공개 진입점과 Figma 이벤트 등록만 담당하고,
 * 메시지 처리는 controller/router 모듈로 위임한다.
 */

import type { MainToUI, UIToMain } from '@shared/types';
import { PLUGIN_DATA_LINE_V2_KEY, SEED_PRESETS } from '@shared/types';
import { broadcastSeedState, invalidateAndBroadcastSeedState } from './connect-controller';
import { clearConnectorTextFontReady, forgetConnectorTextFontReady } from './label';
import { routeUIMessage } from './message-router';
import { recordSelectionOrder, sendSelectionState, validateSelectionForConnect } from './selection-controller';
import {
  handleConnectorPropertyChangeForLabel,
} from './stale-controller';
import {
  getActivePresetId,
  getPresets,
  setActivePresetId,
  setPresets,
} from './state';
import {
  loadActivePresetId,
  loadPresets,
  loadSettings,
  savePresets,
} from './storage';
import {
  enqueueDetectedConnectorsForSeed,
  registerPasteListener,
  syncSeedPasteWatchState,
  unregisterPasteListener,
} from './seed-manager';
import { getCachedSeedState, refreshSeedCache } from './seed-cache';
import { planNodeChanges } from './runtime/node-change-policy';

let _initPayload: Extract<MainToUI, { type: 'init' }> | null = null;
let _uiReady = false;
let _nodeChangePage: PageNode | null = null;
let _nodeChangeAttached = false;
const LABEL_SYNC_GRACE_MS = 500;
const _labelSyncActiveConnectorExpiry = new Map<string, number>();

function postToUI(msg: MainToUI): void {
  try {
    figma.ui.postMessage(msg);
  } catch (e) {
    console.error('[JamFlow] postToUI failed:', e);
  }
}

function maybeSendInitPayload(): void {
  if (!_uiReady || !_initPayload) return;
  postToUI(_initPayload);
}

export function markUIReady(): void {
  _uiReady = true;
  maybeSendInitPayload();
}

export async function initPlugin(): Promise<void> {
  _initPayload = null;

  setPresets(SEED_PRESETS.map((preset) => ({ ...preset })));
  setActivePresetId(getPresets()[0]?.id ?? null);

  const [presetsLoad, activeLoad, settingsLoad] = await Promise.allSettled([
    loadPresets(),
    loadActivePresetId(),
    loadSettings(),
  ]);

  if (presetsLoad.status === 'fulfilled') {
    const presetsResult = presetsLoad.value;
    if (presetsResult.ok && presetsResult.value.length > 0) {
      setPresets(presetsResult.value);
    } else {
      await savePresets(getPresets());
    }
  } else {
    console.error('[JamFlow] loadPresets threw:', presetsLoad.reason);
    try {
      await savePresets(getPresets());
    } catch {
      // Ignore storage recovery failures; in-memory seed presets are already set.
    }
  }

  if (activeLoad.status === 'fulfilled') {
    const savedActiveId = activeLoad.value.ok ? activeLoad.value.value : null;
    if (savedActiveId && getPresets().some((preset) => preset.id === savedActiveId)) {
      setActivePresetId(savedActiveId);
    }
  } else {
    console.error('[JamFlow] loadActivePresetId threw:', activeLoad.reason);
  }

  let onboardingDismissed = false;
  let unlocked = false;
  if (settingsLoad.status === 'fulfilled') {
    if (settingsLoad.value.ok) {
      onboardingDismissed = settingsLoad.value.value.onboardingDismissed;
      unlocked = settingsLoad.value.value.unlocked === true;
    }
  } else {
    console.error('[JamFlow] loadSettings threw:', settingsLoad.reason);
  }

  _initPayload = {
    type: 'init',
    presets: getPresets(),
    activePresetId: getActivePresetId(),
    onboardingDismissed,
    unlocked,
  };
  maybeSendInitPayload();

  // 진단 — 어느 단계에서 throw 하는지 식별용. 안정화 후 단순화.
  const stepGuard = (name: string, fn: () => void): void => {
    try {
      fn();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      const stack = e instanceof Error ? e.stack : undefined;
      console.error(`[JamFlow] init step "${name}" failed:`, { msg, stack });
      throw e;
    }
  };

  stepGuard('on(selectionchange)', () => figma.on('selectionchange', onSelectionChange));
  stepGuard('on(currentpagechange)', () => figma.on('currentpagechange', onCurrentPageChange));
  stepGuard('on(close)', () => figma.on('close', onClose));

  // figma.root에 마커를 박아 우측 패널에 항상 "JamFlow" 버튼 노출.
  // 한 번 박히면 plugin 닫혀도 영구 저장 — 다음 세션에도 그대로.
  // value는 button 아래 description 텍스트라 빈 string으로 비움 (button name만 노출).
  stepGuard('root.setRelaunchData', () => {
    try {
      figma.root.setRelaunchData({ open: '' });
    } catch (e) {
      console.warn('[JamFlow] root.setRelaunchData skipped:', e instanceof Error ? e.message : String(e));
    }
  });

  // label sync 상태를 먼저 초기화해야 updateNodeChangeListener가 정확한 attach 여부를 판단할 수 있음
  stepGuard('refreshLabelSyncActivityForSelection', () => refreshLabelSyncActivityForSelection());
  stepGuard('updateNodeChangeListener', () => updateNodeChangeListener());

  stepGuard('registerPasteListener', () => registerPasteListener({
    onInjected: (frameId) => {
      postToUI({ type: 'seed-injected', seedFrameId: frameId });
      // P1-8: paste 성공 시 캐시 무효화 → refresh → broadcast
      void invalidateAndBroadcastSeedState('paste');
    },
    onInjectionFailed: (reason) => {
      postToUI({ type: 'seed-injection-failed', reason });
    },
    // dynamic-page 모드에서 init 시점 deep scan 방어 — refreshSeedCache 완료까지는 'unknown'으로 보수적 watch.
    initialCachedState: getCachedSeedState().status,
  }));

  stepGuard('sendSelectionState', () => sendSelectionState({ force: true }));
  void refreshSeedCache().then(() => broadcastSeedState());
}

export async function handleUIMessage(msg: UIToMain): Promise<void> {
  // PR-7: ui-ready는 plugin-main 내부 상태(_uiReady) 변경이라 router로 위임하지 않고
  // 여기서 직접 처리해 plugin-main ↔ message-router 직접 cycle을 제거한다.
  if (msg.type === 'ui-ready') {
    markUIReady();
    return;
  }
  await routeUIMessage(msg);
}

function onSelectionChange(): void {
  recordSelectionOrder();
  sendSelectionState();
  refreshLabelSyncActivityForSelection();
  // P1-8: selectionchange 경로에서는 캐시 읽기 전용 — deep scan 금지
  syncSeedPasteWatchState(getCachedSeedState().status);
  // label sync 대상 변화에 따라 listener attach/detach 재평가
  updateNodeChangeListener();
}

/**
 * nodechange listener를 seed 상태 + label sync 필요 여부에 따라 attach/detach.
 *
 * attach 조건 (둘 중 하나라도 true):
 *   a. seed missing / corrupt / unknown — paste detection 필요
 *   b. JamFlow connector가 선택 중이고 label sync TTL이 활성 상태
 *
 * seed ready + label sync 대상 없음 → detach (paste detection 불필요)
 */
function shouldAttachNodeChangeListener(): boolean {
  // paste detection: seed가 ready 아닌 모든 상태에서 필요
  if (getCachedSeedState().status !== 'ready') return true;
  // label sync: 활성 JamFlow connector 선택 중
  if (_labelSyncActiveConnectorExpiry.size > 0) return true;
  return false;
}

/**
 * page.off 안전 호출. 옛 page가 이미 삭제됐으면 Figma가
 * "node with id X does not exist" throw — silent skip으로 방어.
 */
function safePageOff(page: PageNode | null): void {
  if (!page) return;
  const offFn = (page as unknown as { off?: unknown }).off;
  if (typeof offFn !== 'function') return;
  try {
    page.off('nodechange', onCurrentPageNodeChange);
  } catch (e) {
    console.warn('[JamFlow] safePageOff (nodechange) skipped:', e instanceof Error ? e.message : String(e));
  }
}

function updateNodeChangeListener(): void {
  const page = figma.currentPage;
  const pageHasOn = typeof (page as unknown as { on?: unknown }).on === 'function';

  if (!pageHasOn) {
    // Figma 환경이 page.on을 지원하지 않는 경우 (test stub 또는 FigJam 일부 뷰)
    _nodeChangePage = page;
    _nodeChangeAttached = false;
    return;
  }

  const wantAttach = shouldAttachNodeChangeListener();

  if (_nodeChangePage && _nodeChangePage.id !== page.id) {
    // 페이지 전환 — 이전 페이지 listener 해제 후 재평가 (옛 page 삭제됐을 수 있어 safe)
    if (_nodeChangeAttached) {
      safePageOff(_nodeChangePage);
    }
    _nodeChangePage = null;
    _nodeChangeAttached = false;
  }

  if (!_nodeChangePage) {
    _nodeChangePage = page;
  }

  if (wantAttach && !_nodeChangeAttached) {
    try {
      _nodeChangePage.on('nodechange', onCurrentPageNodeChange);
      _nodeChangeAttached = true;
    } catch (e) {
      console.warn('[JamFlow] page.on(nodechange) failed:', e instanceof Error ? e.message : String(e));
    }
  } else if (!wantAttach && _nodeChangeAttached) {
    safePageOff(_nodeChangePage);
    _nodeChangeAttached = false;
  }
}

function onCurrentPageChange(): void {
  updateNodeChangeListener();
  // Seed page에서의 수동 변경은 현재 페이지 nodechange로 잡히지 않으므로 페이지 전환 시 재평가.
  syncSeedPasteWatchState();
}

function onCurrentPageNodeChange(event: NodeChangeEvent): void {
  // PR 7b (가이드 §10.3): 대량 nodeChanges에서도 connector CREATE/DELETE/PROPERTY_CHANGE는 처리.
  // 기존 200+ early return은 paste 감지·label sync 누락 위험 → planNodeChanges로 분류 후 핵심 이벤트만 처리.
  const plan = planNodeChanges(event);

  // DELETE: font cache cleanup
  for (const connectorId of plan.deletedConnectorIds) {
    forgetConnectorTextFontReady(connectorId);
  }

  // CREATE: seed paste 후보로 등록
  if (plan.createdConnectors.length > 0) {
    enqueueDetectedConnectorsForSeed(plan.createdConnectors);
  }

  // PROPERTY_CHANGE: 선택된 JamFlow connector에만 label sync
  let shouldRefreshSelection = false;
  for (const { node, properties } of plan.propertyChangedConnectors) {
    refreshLabelSyncActivityForSelectedConnector(node);
    if (isLabelSyncActiveForConnector(node.id) && properties.length > 0) {
      const shouldRefresh = handleConnectorPropertyChangeForLabel(node, properties);
      if (shouldRefresh) shouldRefreshSelection = true;
    }
  }

  if (shouldRefreshSelection) {
    sendSelectionState({ force: true });
  }
}

async function onClose(): Promise<void> {
  _labelSyncActiveConnectorExpiry.clear();
  clearConnectorTextFontReady();
  try { figma.off('selectionchange', onSelectionChange); } catch { /* close 중 throw 무시 */ }
  try { figma.off('currentpagechange', onCurrentPageChange); } catch { /* close 중 throw 무시 */ }
  if (_nodeChangePage && _nodeChangeAttached) {
    safePageOff(_nodeChangePage);
  }
  _nodeChangePage = null;
  _nodeChangeAttached = false;
  await unregisterPasteListener();
}

function pruneExpiredLabelSyncActivity(now = Date.now()): void {
  for (const [connectorId, expiresAt] of _labelSyncActiveConnectorExpiry) {
    if (expiresAt <= now) {
      _labelSyncActiveConnectorExpiry.delete(connectorId);
    }
  }
}

function refreshLabelSyncActivityForSelection(): void {
  const selection = figma.currentPage.selection;
  if (selection.length !== 1) return;
  const [node] = selection;
  if (!node || node.type !== 'CONNECTOR') return;
  refreshLabelSyncActivityForSelectedConnector(node as ConnectorNode);
}

function refreshLabelSyncActivityForSelectedConnector(node: ConnectorNode): void {
  const now = Date.now();
  pruneExpiredLabelSyncActivity(now);

  const selection = figma.currentPage.selection;
  if (selection.length !== 1) return;
  const [selected] = selection;
  if (!selected || selected.type !== 'CONNECTOR' || selected.id !== node.id) return;
  if (!node.getPluginData(PLUGIN_DATA_LINE_V2_KEY)) return;
  _labelSyncActiveConnectorExpiry.set(node.id, now + LABEL_SYNC_GRACE_MS);
}

function isLabelSyncActiveForConnector(connectorId: string): boolean {
  const now = Date.now();
  pruneExpiredLabelSyncActivity(now);
  const expiresAt = _labelSyncActiveConnectorExpiry.get(connectorId);
  if (!expiresAt) return false;
  if (expiresAt <= now) {
    _labelSyncActiveConnectorExpiry.delete(connectorId);
    return false;
  }
  return true;
}

export { validateSelectionForConnect };
