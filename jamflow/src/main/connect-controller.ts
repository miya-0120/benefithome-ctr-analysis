import type { ConnectorMagnet, LineData, MainToUI, Preset, UIToMain } from '@shared/types';
import { PLUGIN_DATA_LINE_V2_KEY, SEED_PRESETS, isEmptyLineOverrides, resolveLineStyle } from '@shared/types';
import { applyLineStyleToConnector } from './line-style-service';
import { COPY } from '@shared/copy';
import { createLineFromSeed } from './line-creator';
import {
  isLegacyLabelNode,
  readConnectorLabelText,
} from './label';
import { parseLineData, type ParsedLineData } from './migrate';
import { getNodeByIdSafe } from './node-access';
import { normalizeHex, sanitizeText } from './validate';
import {
  ensureConnectorOnPage,
  getCurrentSeedFrame,
  getSeedState,
  prepareSeedPageAccess,
  removeSeed,
  revealSeedPage,
} from './seed-manager';
import { invalidateSeedCache, refreshSeedCache } from './seed-cache';
import { getActivePreset, getIsConnecting, getPresets, setIsConnecting } from './state';
import { sendSelectionState, validateSelectionForConnect } from './selection-controller';

function postToUI(msg: MainToUI): void {
  try {
    figma.ui.postMessage(msg);
  } catch (e) {
    console.error('[JamFlow] postToUI failed:', e);
  }
}

const NODE_UNLOADED_RETRY_MESSAGE = '페이지를 아직 불러오지 못했어요. 잠시 후 다시 시도해 주세요';

function findPresetById(presetId: string): Preset | null {
  const inState = getPresets().find((preset) => preset.id === presetId);
  if (inState) return inState;
  const seedPreset = SEED_PRESETS.find((preset) => preset.id === presetId);
  return seedPreset ? { ...seedPreset } : null;
}

async function removeLegacyLabelNodeIfPresent(
  legacyLabelNodeId: string | null,
  connectorId: string,
): Promise<void> {
  if (!legacyLabelNodeId || legacyLabelNodeId === connectorId) return;
  const legacyNodeResult = await getNodeByIdSafe(legacyLabelNodeId);
  if ('error' in legacyNodeResult) return;
  const legacyNode = legacyNodeResult.found;
  if (
    legacyNode.type === 'DOCUMENT'
    || legacyNode.type === 'PAGE'
    || legacyNode.type === 'CONNECTOR'
    || legacyNode.removed
  ) {
    return;
  }
  if (!isLegacyLabelNode(legacyNode as SceneNode)) {
    return;
  }
  try {
    legacyNode.remove();
  } catch (e) {
    console.warn('[JamFlow] removeLegacyLabelNodeIfPresent failed:', e);
  }
}

async function migrateLegacyLineDataIfNeeded(
  connector: ConnectorNode,
  parsed: ParsedLineData,
): Promise<LineData> {
  if (!parsed.migrated) return parsed.lineData;

  const syncedLabelText = sanitizeText(parsed.lineData.overrides?.label ?? parsed.lineData.label.text);
  // PR 3 (CTO 추가 발견): 기존에 label override가 있었던 경우만 sync 후 유지.
  // 신규로 추가하면 모든 migrated 선이 label override를 가져 잔류 버그 발생.
  //
  // PR-6: parsed.lineData.overrides는 normalizeLineDataOverrides 통과 후 값.
  // hex/dashPattern/marker already normalized. spread로 invalid 값 재저장 불가.
  const newOverrides: NonNullable<LineData['overrides']> = {
    ...(parsed.lineData.overrides ?? {}),
  };
  if (parsed.lineData.overrides?.label !== undefined) {
    newOverrides.label = syncedLabelText;
  }
  const migratedLineData: LineData = {
    ...parsed.lineData,
    nodeIds: { connector: parsed.lineData.nodeIds.connector },
    label: {
      ...parsed.lineData.label,
      enabled: syncedLabelText.length > 0,
      text: syncedLabelText,
      nodeId: null,
    },
    overrides: isEmptyLineOverrides(newOverrides) ? undefined : newOverrides,
  };

  try {
    connector.setPluginData(PLUGIN_DATA_LINE_V2_KEY, JSON.stringify(migratedLineData));
  } catch (e) {
    console.warn('[JamFlow] migrateLegacyLineDataIfNeeded: pluginData update failed', e);
  }
  await removeLegacyLabelNodeIfPresent(parsed.legacyLabelNodeId, connector.id);
  return migratedLineData;
}

export async function broadcastSeedState(): Promise<void> {
  await prepareSeedPageAccess();
  const state = getSeedState();
  const frame = getCurrentSeedFrame();
  postToUI({
    type: 'seed-state',
    state,
    seedFrameId: frame?.id ?? null,
  });
}

/**
 * 씨앗 상태 변경 이벤트 (paste/remove/connect) 후 캐시를 갱신하고 UI에 broadcast한다.
 * invalidate → refresh → broadcastSeedState 순서를 보장한다.
 */
export async function invalidateAndBroadcastSeedState(
  reason: 'paste' | 'remove' | 'connect',
): Promise<void> {
  invalidateSeedCache(reason);
  await refreshSeedCache();
  await broadcastSeedState();
}

export async function handleRemoveSeed(): Promise<void> {
  await prepareSeedPageAccess();
  if (await removeSeed()) {
    postToUI({ type: 'toast', message: COPY.toastSeedRemoved });
  } else {
    postToUI({ type: 'toast', message: COPY.toastSeedMissing, isError: true });
  }
  // P1-8: remove 시점에 캐시 무효화 + refresh
  await invalidateAndBroadcastSeedState('remove');
}

export function handleRevealSeedPage(): void {
  void revealSeedPage();
}

export async function handleConnectFrames(
  msg: Extract<UIToMain, { type: 'connect-frames' }>,
): Promise<void> {
  if (getIsConnecting()) {
    postToUI({
      type: 'connect-frames-result',
      ok: false,
      requestId: msg.requestId,
      reason: 'busy',
    });
    return;
  }

  setIsConnecting(true);
  let ack: MainToUI = {
    type: 'connect-frames-result',
    ok: false,
    requestId: msg.requestId,
    reason: 'unexpected-error',
  };

  try {
    const validation = validateSelectionForConnect();
    if (!validation.ok) {
      ack = {
        type: 'connect-frames-result',
        ok: false,
        requestId: msg.requestId,
        reason: 'validation-failed',
      };
      postToUI({ type: 'toast', message: validation.message, isError: true });
      return;
    }

    const preset = getActivePreset();
    if (!preset) {
      ack = {
        type: 'connect-frames-result',
        ok: false,
        requestId: msg.requestId,
        reason: 'missing-preset',
      };
      postToUI({ type: 'toast', message: COPY.toastNeedPreset, isError: true });
      return;
    }

    const result = await createLineFromSeed({
      fromNode: validation.from,
      toNode: validation.to,
      preset,
    });
    if (result.ok) {
      ack = { type: 'connect-frames-result', ok: true, requestId: msg.requestId };
      // P1-8: connect 성공 시 캐시 무효화 (seed가 소비됨 — 상태 변경 없지만 TTL/skew 방지)
      invalidateSeedCache('connect');
      void refreshSeedCache();

      // 연결 직후 프레임 선택 해제하고 새 connector 만 선택
      const newConnectorResult = await getNodeByIdSafe(result.connectorId);
      if ('found' in newConnectorResult && newConnectorResult.found.type === 'CONNECTOR') {
        figma.currentPage.selection = [newConnectorResult.found];
      }

      sendSelectionState({ force: true });
    } else {
      ack = {
        type: 'connect-frames-result',
        ok: false,
        requestId: msg.requestId,
        reason: 'create-failed',
      };
      if (
        result.reason === 'seed_missing'
        || result.reason === 'seed_corrupt'
        || result.reason === 'page_changed'
      ) {
        void broadcastSeedState();
      }
      if (result.reason === 'page_changed') {
        sendSelectionState({ force: true });
      }
      postToUI({ type: 'toast', message: result.message, isError: true });
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const stack = e instanceof Error ? e.stack : undefined;
    console.error(`[JamFlow] connect-frames failed: ${msg}\n${stack ?? '(no stack)'}`);
    postToUI({ type: 'toast', message: COPY.toastConnectRetry, isError: true });
  } finally {
    setIsConnecting(false);
    postToUI(ack);
  }
}

export async function handleSetConnectorMagnet(
  connectorId: string,
  endpoint: 'start' | 'end',
  magnet: ConnectorMagnet,
): Promise<void> {
  const nodeResult = await getNodeByIdSafe(connectorId);
  if ('error' in nodeResult) {
    postToUI({
      type: 'toast',
      message: nodeResult.error === 'unloaded' ? NODE_UNLOADED_RETRY_MESSAGE : COPY.toastLineNotFound,
      isError: true,
    });
    return;
  }
  const node = nodeResult.found;
  if (node.type !== 'CONNECTOR') {
    postToUI({ type: 'toast', message: COPY.toastLineNotFound, isError: true });
    return;
  }

  const connector = node as ConnectorNode;
  try {
    if (endpoint === 'start') {
      const existing = connector.connectorStart;
      if (!('endpointNodeId' in existing)) {
        postToUI({ type: 'toast', message: COPY.toastNoConnectedFrame, isError: true });
        return;
      }
      connector.connectorStart = { endpointNodeId: existing.endpointNodeId, magnet };
      ensureConnectorOnPage(connector, figma.currentPage);
    } else {
      const existing = connector.connectorEnd;
      if (!('endpointNodeId' in existing)) {
        postToUI({ type: 'toast', message: COPY.toastNoConnectedFrame, isError: true });
        return;
      }
      connector.connectorEnd = { endpointNodeId: existing.endpointNodeId, magnet };
      ensureConnectorOnPage(connector, figma.currentPage);
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error('[JamFlow] set-connector-magnet failed:', msg);
    postToUI({ type: 'toast', message: COPY.toastCannotSwapDirection, isError: true });
    return;
  }

  sendSelectionState({ force: true });
}

export async function handleRequestLineData(connectorId: string): Promise<void> {
  const nodeResult = await getNodeByIdSafe(connectorId);
  if ('error' in nodeResult) {
    if (nodeResult.error === 'unloaded') {
      postToUI({ type: 'toast', message: NODE_UNLOADED_RETRY_MESSAGE, isError: true });
    }
    postToUI({ type: 'line-data', connectorId, lineData: null });
    return;
  }
  const node = nodeResult.found;
  if (node.type !== 'CONNECTOR') {
    postToUI({ type: 'line-data', connectorId, lineData: null });
    return;
  }

  const raw = node.getPluginData(PLUGIN_DATA_LINE_V2_KEY);
  if (!raw) {
    postToUI({ type: 'line-data', connectorId, lineData: null });
    return;
  }

  const parsed = parseLineData(raw);
  if (!parsed) {
    postToUI({ type: 'line-data', connectorId, lineData: null });
    return;
  }
  const parsedLineData = await migrateLegacyLineDataIfNeeded(node, parsed);

  const syncedLabelText = sanitizeText(
    parsedLineData.overrides?.label ?? parsedLineData.label.text,
  );
  const lineData: LineData = {
    ...parsedLineData,
    nodeIds: { connector: parsedLineData.nodeIds.connector },
    label: {
      ...parsedLineData.label,
      enabled: syncedLabelText.length > 0,
      text: syncedLabelText,
      nodeId: null,
    },
    overrides: {
      ...(parsedLineData.overrides ?? {}),
      label: syncedLabelText,
    },
  };

  postToUI({ type: 'line-data', connectorId, lineData });
}

// ── v5: 선 편집 모드 오버라이드 ──────────────────────────────────────

/**
 * 선 편집 모드에서 특정 Connector 노드의 스타일을 직접 업데이트한다.
 * - Connector의 색·마커·dashPattern·라벨을 즉시 변경
 * - LineData.overrides를 pluginData에 저장 (프리셋은 변경하지 않음)
 */
export async function handleLineOverride(
  connectorId: string,
  overrides: NonNullable<LineData['overrides']>,
  mode: 'replace' = 'replace',
): Promise<void> {
  if (mode !== 'replace') {
    console.warn(`[JamFlow] handleLineOverride: unsupported mode "${mode}", treating as 'replace'`);
  }
  const nodeResult = await getNodeByIdSafe(connectorId);
  if ('error' in nodeResult) {
    postToUI({
      type: 'toast',
      message: nodeResult.error === 'unloaded' ? NODE_UNLOADED_RETRY_MESSAGE : COPY.toastLineNotFound,
      isError: true,
    });
    return;
  }
  const node = nodeResult.found;
  if (node.type !== 'CONNECTOR') {
    postToUI({ type: 'toast', message: COPY.toastLineNotFound, isError: true });
    return;
  }
  const connector = node as ConnectorNode;

  // PR 4 (가이드 §7.3): lineData/parent preset 없으면 setter·pluginData 모두 거부.
  // 시각만 적용하고 데이터 어긋난 상태를 만드는 게 더 위험.
  const raw = connector.getPluginData(PLUGIN_DATA_LINE_V2_KEY);
  const parsed = raw ? parseLineData(raw) : null;
  if (!parsed) {
    postToUI({ type: 'toast', message: COPY.toastLineNotFound, isError: true });
    return;
  }
  const lineData = await migrateLegacyLineDataIfNeeded(connector, parsed);
  const parentPreset = findPresetById(lineData.presetId);
  if (!parentPreset) {
    postToUI({ type: 'toast', message: '기준 프리셋을 찾을 수 없어요. 선을 다시 선택해 주세요', isError: true });
    return;
  }

  // overrides sanitize + hex 정규화
  const normalizedOverrides: NonNullable<LineData['overrides']> = { ...overrides };
  if (overrides.label !== undefined) {
    normalizedOverrides.label = sanitizeText(overrides.label);
  }
  if (overrides.hex !== undefined) {
    const normalizedHex = normalizeHex(overrides.hex);
    if (normalizedHex === null) {
      // PR-2: invalid hex — 기존 overrides 보존. style apply 및 pluginData 저장 금지.
      // sendSelectionState로 UI/main 상태 동기화 후 즉시 return.
      postToUI({ type: 'toast', message: '잘못된 색상 코드예요', isError: true });
      sendSelectionState({ force: true });
      return;
    }
    normalizedOverrides.hex = normalizedHex;
  }

  // PR 4: parent + overrides → final LineStyle → LineStyleService로 통합 적용.
  // 부분 실패 추적은 ApplyStyleResult로.
  const finalStyle = resolveLineStyle(parentPreset, normalizedOverrides);
  const applyResult = await applyLineStyleToConnector(connector, finalStyle);

  // PR 4 (가이드 §7.3.4): 일부 실패 시 pluginData 거짓 저장 금지 → early return.
  if (!applyResult.ok) {
    postToUI({
      type: 'toast',
      message: '일부 설정이 적용되지 않았어요. 선을 다시 선택해 주세요',
      isError: true,
    });
    sendSelectionState({ force: true });
    return;
  }

  // pluginData overrides 갱신 (모든 setter 성공 시에만)
  try {
    const finalOverrides = isEmptyLineOverrides(normalizedOverrides) ? undefined : normalizedOverrides;
    const updated: LineData = {
      ...lineData,
      overrides: finalOverrides,
      nodeIds: { connector: lineData.nodeIds.connector },
      label: {
        ...lineData.label,
        enabled: finalStyle.label.length > 0,
        text: finalStyle.label,
        nodeId: null,
      },
    };
    connector.setPluginData(PLUGIN_DATA_LINE_V2_KEY, JSON.stringify(updated));
  } catch (e) {
    console.error('[JamFlow] handleLineOverride: pluginData update failed', e);
  }

  // 선택 상태 재전송 (UI에 업데이트된 LineData 반영)
  sendSelectionState({ force: true });
}

/**
 * 선 편집 모드에서 특정 프리셋을 해당 선에 다시 적용한다.
 * - Connector 시각(style) 즉시 갱신
 * - LineData.presetId 변경
 * - LineData.overrides 제거(초기화)
 */
export async function handleReapplyPresetToLine(connectorId: string, presetId: string): Promise<void> {
  const nodeResult = await getNodeByIdSafe(connectorId);
  if ('error' in nodeResult) {
    postToUI({
      type: 'toast',
      message: nodeResult.error === 'unloaded' ? NODE_UNLOADED_RETRY_MESSAGE : COPY.toastLineNotFound,
      isError: true,
    });
    return;
  }
  const node = nodeResult.found;
  if (node.type !== 'CONNECTOR') {
    postToUI({ type: 'toast', message: COPY.toastLineNotFound, isError: true });
    return;
  }

  const preset = findPresetById(presetId);
  if (!preset) {
    postToUI({ type: 'toast', message: '프리셋을 찾을 수 없어요', isError: true });
    return;
  }

  const connector = node as ConnectorNode;
  const raw = connector.getPluginData(PLUGIN_DATA_LINE_V2_KEY);
  if (!raw) {
    postToUI({ type: 'toast', message: COPY.toastLineNotFound, isError: true });
    return;
  }
  const parsed = parseLineData(raw);
  if (!parsed) {
    postToUI({ type: 'toast', message: COPY.toastLineNotFound, isError: true });
    return;
  }
  const lineData = await migrateLegacyLineDataIfNeeded(connector, parsed);

  const normalizedHex = normalizeHex(preset.hex);
  if (!normalizedHex) {
    postToUI({ type: 'toast', message: '잘못된 색상 코드예요', isError: true });
    return;
  }

  // PR 4: applyLineStyleToConnector 사용. label은 라이브 라벨 유지 (preset.defaultLabel로 덮어쓰지 않음).
  const liveLabelText = sanitizeText(readConnectorLabelText(connector));
  const finalStyle = resolveLineStyle(preset, { label: liveLabelText });
  const applyResult = await applyLineStyleToConnector(connector, finalStyle);

  // PR 3+4 (가이드 §7.3): style apply 일부 실패 시 presetId를 변경하지 않음.
  // 시각 상태와 LineData.presetId 불일치 방지. early return으로 pluginData 저장 자체를 건너뜀.
  if (!applyResult.ok) {
    postToUI({
      type: 'toast',
      message: '프리셋을 완전히 적용하지 못했어요. 선 상태를 유지합니다',
      isError: true,
    });
    sendSelectionState({ force: true });
    return;
  }

  try {
    const updatedLineData: LineData = {
      ...lineData,
      presetId: preset.id,
      nodeIds: { connector: lineData.nodeIds.connector },
      label: {
        ...lineData.label,
        enabled: liveLabelText.length > 0,
        text: liveLabelText,
        nodeId: null,
      },
    };
    delete updatedLineData.overrides;
    connector.setPluginData(PLUGIN_DATA_LINE_V2_KEY, JSON.stringify(updatedLineData));
  } catch (e) {
    console.error('[JamFlow] handleReapplyPresetToLine: pluginData update failed', e);
  }

  sendSelectionState({ force: true });
}
