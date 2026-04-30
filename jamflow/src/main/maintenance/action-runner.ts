/**
 * maintenance/action-runner.ts
 *
 * P2-9: maintenance action 공통 실행 컨텍스트.
 *
 * 역할:
 * - 동시 호출 방지 (_maintenanceInFlight flag)
 * - MaintenanceResult 초기화 헬퍼
 * - UI로 결과 전송 (postMessage)
 *
 * ⛔ normal flow에서 import 금지.
 * ✅ 허용: message-router.ts (maintenance case 한정)
 */

import type { MaintenanceKind, MaintenanceResult } from '@shared/types';

let _maintenanceInFlight = false;

/** 현재 maintenance action이 진행 중인지 반환. */
export function isMaintenanceInFlight(): boolean {
  return _maintenanceInFlight;
}

/**
 * maintenance action을 단일 진입으로 실행한다.
 * 이미 진행 중이면 즉시 'busy'를 UI로 전송하고 반환.
 *
 * @param kind    action 종류 (오류 응답에 포함)
 * @param run     실제 action 구현 — MaintenanceResult를 반환해야 함
 */
export async function runMaintenance(
  kind: MaintenanceKind,
  run: () => Promise<MaintenanceResult>,
): Promise<void> {
  if (_maintenanceInFlight) {
    figma.ui.postMessage({
      type: 'maintenance-error',
      kind,
      reason: 'busy',
      message: '다른 정리 작업이 진행 중이에요. 잠시 후 다시 시도해 주세요.',
    });
    return;
  }

  _maintenanceInFlight = true;
  try {
    const result = await run();
    figma.ui.postMessage({ type: 'maintenance-result', result });
  } catch (e) {
    console.error('[JamFlow] maintenance action error:', e);
    figma.ui.postMessage({
      type: 'maintenance-error',
      kind,
      reason: 'unexpected-error',
      message: e instanceof Error ? e.message : String(e),
    });
  } finally {
    _maintenanceInFlight = false;
  }
}

/** MaintenanceResult 기본값 생성 헬퍼. */
export function makeResult(
  kind: MaintenanceKind,
  scope: 'current-page' | 'all-pages',
): MaintenanceResult {
  return {
    kind,
    scope,
    summary: '',
    warnings: [],
    truncated: false,
    capExceeded: false,
    progressUpdates: [],
  };
}

/**
 * 테스트 격리용 — in-flight 플래그 강제 해제.
 * @internal
 */
export function _resetMaintenanceInFlightForTest(): void {
  _maintenanceInFlight = false;
}
