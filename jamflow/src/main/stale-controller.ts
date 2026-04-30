import type { MainToUI } from '@shared/types';
import { PLUGIN_DATA_LINE_V2_KEY } from '@shared/types';
import { readConnectorLabelText, setConnectorLabelColors } from './label';
import { parseLineData } from './migrate';
import { getNodeByIdSafe } from './node-access';
import { scanStaleLines } from './realign';
import { loadSettings, saveSettings } from './storage';
import { sanitizeText } from './validate';

/**
 * P0-6: _fullStaleScanTimer 및 scheduleFullStaleScan은 normal flow에서 all-pages 스캔을 예약하던
 * 로직. P0-6에서 all-pages cleanup은 advanced maintenance action으로만 제공하므로
 * normal flow 예약 타이머는 완전 제거.
 *
 * all-pages 진입점: maintenance/all-pages-stale.ts (P2-9에서 노출 예정).
 */

function channelToHex(value: number): string {
  const n = Math.round(Math.max(0, Math.min(1, value)) * 255);
  return n.toString(16).padStart(2, '0').toUpperCase();
}

function readConnectorStrokeHex(connector: ConnectorNode): string {
  const [firstPaint] = connector.strokes as Paint[];
  if (!firstPaint || firstPaint.type !== 'SOLID') return '#888888';
  return `#${channelToHex(firstPaint.color.r)}${channelToHex(firstPaint.color.g)}${channelToHex(firstPaint.color.b)}`;
}

function postToUI(msg: MainToUI): void {
  try {
    figma.ui.postMessage(msg);
  } catch (e) {
    console.error('[JamFlow] postToUI failed:', e);
  }
}

function shouldRefreshSelectionForConnectorChange(
  connectorId: string,
  fromNodeId: string,
  toNodeId: string,
): boolean {
  const selection = figma.currentPage.selection;
  if (selection.length === 0) return false;
  if (selection.some((node) => node.id === connectorId)) return true;
  if (selection.length !== 2) return false;

  const selectedIds = new Set(selection.map((node) => node.id));
  return selectedIds.has(fromNodeId) && selectedIds.has(toNodeId);
}

export async function scanAndNotifyStale(options?: Parameters<typeof scanStaleLines>[0]): Promise<void> {
  try {
    const stale = await scanStaleLines(options);
    const orphanCount = stale.length;
    if (orphanCount > 0) {
      postToUI({
        type: 'stale-lines-found',
        count: orphanCount,
        orphanCount,
      });
    }
  } catch (e) {
    console.warn('[JamFlow] scanStaleLines error:', e);
  }
}

export function handleConnectorPropertyChangeForLabel(
  node: ConnectorNode,
  properties: readonly string[],
): boolean {
  const relevant = properties.some(
    (property) => property === 'text' || property === 'characters' || property === 'fontName',
  );
  if (!relevant) return false;

  const raw = node.getPluginData(PLUGIN_DATA_LINE_V2_KEY);
  if (!raw) return false;
  const parsed = parseLineData(raw);
  if (!parsed) return false;

  const nextLabelText = sanitizeText(readConnectorLabelText(node));
  const nextLabelEnabled = nextLabelText.length > 0;
  const prev = parsed.lineData;
  if (
    prev.label.text === nextLabelText
    && prev.label.enabled === nextLabelEnabled
    && prev.label.nodeId === null
    && prev.nodeIds.label === undefined
    && prev.overrides?.label === nextLabelText
  ) {
    return false;
  }

  // PR-6: prev.overrides는 parseLineData → normalizeLineDataOverrides 통과 후 값.
  // hex/dashPattern/marker 모두 already normalized. invalid 값 재저장 불가 계약 성립.
  const updated = {
    ...prev,
    nodeIds: { connector: prev.nodeIds.connector },
    label: {
      ...prev.label,
      enabled: nextLabelEnabled,
      text: nextLabelText,
      nodeId: null,
    },
    overrides: {
      ...(prev.overrides ?? {}),
      label: nextLabelText,
    },
  };

  node.setPluginData(PLUGIN_DATA_LINE_V2_KEY, JSON.stringify(updated));

  if (nextLabelEnabled) {
    setConnectorLabelColors(node, readConnectorStrokeHex(node));
  }

  return shouldRefreshSelectionForConnectorChange(node.id, prev.fromNodeId, prev.toNodeId);
}

/**
 * 현재 페이지의 고아 선/라벨 정리.
 *
 * P0-6: scope를 'current-page'로 명시. 변경 전에는 scope 없이 호출 → all-pages 기본값 적용 → 대형
 * 파일에서 freeze.
 *
 * all-pages cleanup이 필요한 경우: maintenance/all-pages-stale.ts의
 * cleanOrphansAllPagesMaintenance()를 advanced maintenance action(P2-9)에서만 호출.
 */
export async function handleCleanOrphans(): Promise<void> {
  const stale = await scanStaleLines({ scope: 'current-page' });
  if (stale.length === 0) {
    postToUI({ type: 'toast', message: '정리할 선이 없어요' });
    return;
  }

  let removed = 0;
  for (const item of stale) {
    try {
      item.node.remove();
      if (item.labelNodeId) {
        const labelResult = await getNodeByIdSafe(item.labelNodeId);
        if ('found' in labelResult) {
          const label = labelResult.found;
          if (label.type !== 'DOCUMENT' && label.type !== 'PAGE') {
            label.remove();
          }
        }
      }
      removed++;
    } catch (e) {
      console.error('[JamFlow] clean-orphans remove failed:', e);
    }
  }
  postToUI({ type: 'toast', message: `${removed}개 고아 선을 정리했어요` });
}

export async function handleToggleLabel(enabled: boolean): Promise<void> {
  const settingsResult = await loadSettings();
  const settings = settingsResult.ok
    ? settingsResult.value
    : { onboardingDismissed: false };
  (settings as Record<string, unknown>).labelsEnabled = enabled;
  await saveSettings(settings);
  postToUI({ type: 'toast', message: enabled ? '라벨 켜짐' : '라벨 꺼짐' });
}

export async function handleDismissOnboarding(): Promise<void> {
  const settingsResult = await loadSettings();
  const settings = settingsResult.ok
    ? settingsResult.value
    : { onboardingDismissed: false };
  settings.onboardingDismissed = true;
  await saveSettings(settings);
}

export async function handleSetUnlocked(unlocked: boolean): Promise<void> {
  const settingsResult = await loadSettings();
  const settings = settingsResult.ok
    ? settingsResult.value
    : { onboardingDismissed: false };
  settings.unlocked = unlocked;
  await saveSettings(settings);
}
