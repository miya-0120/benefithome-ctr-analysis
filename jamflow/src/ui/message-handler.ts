/**
 * JamFlow — UI MainToUI message handler (pure function layer)
 *
 * PR-4 v2: dual maintenance 제거 — index.tsx가 이 함수를 실제로 호출.
 *
 * 반환값:
 *   - 'handled': 알려진 message로 정상 처리
 *   - 'ignored':  의도적으로 무시하는 message (명시 케이스)
 *   - 'unknown': 알 수 없는 type → console.warn 발화
 */

import { COPY } from '@shared/copy';
import type { LineData, MainToUI, Preset, SeedState, SelectionState, UIToMain } from '../shared/types';

/** connector ID → LineData 캐시 형태 (mutable, 참조 전달) */
export type LineDataCache = Record<string, LineData>;

export type HandleResult = 'handled' | 'ignored' | 'unknown';

/**
 * index.tsx App 컴포넌트가 applyMainToUIMessage에 주입하는 콜백 컨텍스트.
 * 각 콜백은 Preact useState setter 또는 래핑 함수.
 * 테스트 시 mock 객체를 주입해 상태 변경 경로를 검증한다.
 */
export interface MainToUIContext {
  postMsg: (msg: UIToMain) => void;
  setPresets: (presets: Preset[]) => void;
  setActivePresetId: (id: string | null) => void;
  setOnboardingDismissed: (v: boolean) => void;
  setUnlocked: (v: boolean) => void;
  setSelectionState: (s: SelectionState) => void;
  setPresetEditMode: (mode: 'use' | 'preset-edit') => void;
  setIsNewPreset: (v: boolean) => void;
  setLineDataByConnector: (updater: (prev: Record<string, LineData>) => Record<string, LineData>) => void;
  setOrphanCount: (n: number) => void;
  setSeedState: (s: SeedState | null) => void;
  showToast: (message: string, isError?: boolean) => void;
  resetConnecting: (requestId?: string) => void;
  handleDismissOnboarding: () => void;
}

/**
 * MainToUI message 전체를 처리하는 단일 진입점.
 *
 * index.tsx useEffect handler에서 호출된다. 모든 케이스를 이 함수에서
 * 처리하므로 index.tsx 내부에 별도 switch를 유지하지 않는다.
 *
 * line-data cache 변경 외 setState도 ctx를 통해 발화한다.
 */
export function applyMainToUIMessage(
  msg: MainToUI,
  ctx: MainToUIContext,
): HandleResult {
  switch (msg.type) {
    case 'init':
      ctx.setPresets(msg.presets);
      ctx.setActivePresetId(msg.activePresetId);
      ctx.setOnboardingDismissed(msg.onboardingDismissed);
      ctx.setUnlocked(msg.unlocked);
      ctx.postMsg({ type: 'request-seed-status' });
      return 'handled';

    case 'presets-updated':
      ctx.setPresets(msg.presets);
      ctx.setActivePresetId(msg.activePresetId);
      return 'handled';

    case 'selection-changed':
      ctx.setSelectionState(msg.selectionState);
      if (msg.selectionState.kind === 'single-line') {
        ctx.postMsg({ type: 'request-line-data', connectorId: msg.selectionState.line.connectorId });
      } else if (
        msg.selectionState.kind === 'two-frames'
        && msg.selectionState.alreadyConnected
        && msg.selectionState.existingConnectorId
      ) {
        ctx.postMsg({ type: 'request-line-data', connectorId: msg.selectionState.existingConnectorId });
      }
      // single-line 아닌 선택으로 바뀌면 use 모드로 복귀
      if (msg.selectionState.kind !== 'single-line') {
        ctx.setPresetEditMode('use');
        ctx.setIsNewPreset(false);
      }
      return 'handled';

    case 'line-data':
      if (msg.lineData === null) {
        // stale cache 삭제: null 수신 시 connector 항목 제거
        ctx.setLineDataByConnector((prev) => {
          const next = { ...prev };
          delete next[msg.connectorId];
          return next;
        });
      } else {
        ctx.setLineDataByConnector((prev) => ({ ...prev, [msg.connectorId]: msg.lineData as LineData }));
      }
      return 'handled';

    case 'connect-frames-result':
      ctx.resetConnecting(msg.requestId);
      // 첫 연결 성공 시 onboarding 배너 자동 dismiss
      if (msg.ok) ctx.handleDismissOnboarding();
      return 'handled';

    case 'stale-lines-found':
      ctx.setOrphanCount(msg.orphanCount ?? msg.count);
      return 'handled';

    case 'toast':
      ctx.showToast(msg.message, msg.isError);
      return 'handled';

    case 'seed-state':
      ctx.setSeedState(msg.state);
      return 'handled';

    case 'seed-injected':
      ctx.showToast(COPY.toastSeedInjected);
      return 'handled';

    case 'seed-injection-failed':
      ctx.showToast(COPY.toastSeedInjectionFailed(msg.reason), true);
      return 'handled';

    // ── 의도적으로 무시하는 message ──────────────────────────────────
    case 'selection-detail':
      // P1-7: on-demand selection detail. UI 패널이 직접 소비하지 않음.
      // 상세 패널 도입 전까지 의도적으로 무시.
      return 'ignored';

    case 'error':
      // 현재 UI에서 error message를 별도 처리하지 않음 (toast로 충분).
      // 의도적 무시.
      return 'ignored';

    case 'maintenance-result':
    case 'maintenance-error':
      // P2-9: maintenance 결과는 현재 UI 패널에서 표시하지 않음.
      // 의도적 무시.
      return 'ignored';

    // ── unknown: 알 수 없는 message type ────────────────────────────
    default: {
      const exhaustive = msg as { type: string };
      console.warn(
        `[JamFlow] UI received unhandled MainToUI message: "${exhaustive.type}"`,
        msg,
      );
      return 'unknown';
    }
  }
}
