/**
 * JamFlow — SeedRuntimeCache (P1-8)
 *
 * ## 목적
 * selectionchange마다 발생하던 getSeedState() deep scan(figma.root.children 순회)을
 * 캐시 레이어로 차단한다.
 *
 * ## 설계 원칙
 * - 메모리 캐시만. 영속화 X (plugin runtime 종료 시 자동 GC).
 * - plugin open 후 async refresh 1회 (초기 측정).
 * - paste 성공 / remove / connect 시점에 invalidate + refresh 트리거.
 * - selectionchange에서는 getCachedSeedState만 사용 (refresh 호출 X, deep scan X).
 *
 * ## 동시성 처리
 * - _refreshInFlight flag: refresh 진행 중 중복 refresh 방지.
 * - invalidate 중 refresh가 진행 중이면 _invalidatedDuringRefresh = true 마킹.
 * - refresh 완료 후 _invalidatedDuringRefresh = true면 한 번 더 refresh 수행.
 * - 이 패턴으로 "refresh 완료가 stale 상태를 덮어쓰는" race를 방지한다.
 */

import type { SeedState } from '@shared/types';
import { getSeedState, findSeedPage, getCurrentSeedFrame, prepareSeedPageAccess } from './seed-manager';

// ── 캐시 상태 ─────────────────────────────────────────────────────────

export interface CachedSeedSnapshot {
  /** 씨앗 상태 (ready / missing / corrupt / unknown) */
  status: SeedState;
  /** 씨앗 페이지 id (status === 'ready' | 'corrupt' 일 때만 유효) */
  seedPageId: string | null;
  /** 씨앗 Frame id (status === 'ready' | 'corrupt' 일 때만 유효) */
  seedFrameId: string | null;
  /** 마지막 refresh 완료 시각 (ms epoch). 디버깅·skew 감지용. */
  lastRefreshAt: number | null;
}

const INITIAL_SNAPSHOT: CachedSeedSnapshot = {
  status: 'unknown',
  seedPageId: null,
  seedFrameId: null,
  lastRefreshAt: null,
};

let _cache: CachedSeedSnapshot = { ...INITIAL_SNAPSHOT };
let _refreshInFlight = false;
let _invalidatedDuringRefresh = false;

// ── 공개 API ──────────────────────────────────────────────────────────

/**
 * 캐시에서 씨앗 상태를 동기로 읽는다.
 * deep scan 없음. selectionchange 경로에서 유일하게 허용된 조회.
 *
 * 초기 상태(아직 refresh 미완료)이면 status = 'unknown'을 반환한다.
 */
export function getCachedSeedState(): CachedSeedSnapshot {
  return _cache;
}

/**
 * 캐시를 즉시 무효화한다.
 * status → 'unknown'으로 리셋하고, 다음 refresh 예약을 표시한다.
 *
 * @param reason 무효화 사유 (디버깅용)
 */
export function invalidateSeedCache(reason: 'paste' | 'remove' | 'connect' | 'manual'): void {
  void reason; // 현재는 로그 생략. P2-9에서 디버그 액션 노출 시 사용.
  _cache = { ...INITIAL_SNAPSHOT };
  if (_refreshInFlight) {
    _invalidatedDuringRefresh = true;
  }
}

/**
 * 씨앗 상태를 deep scan으로 확인하고 캐시를 갱신한다.
 * async. plugin open 1회 + paste 성공 / remove / connect 시점에만 호출.
 * selectionchange에서 호출 금지.
 *
 * 동시성: 이미 refresh 진행 중이면 _invalidatedDuringRefresh를 true로 마킹하고
 * 현재 refresh 완료 후 한 번 더 수행하는 방식으로 race를 처리한다.
 */
export async function refreshSeedCache(): Promise<void> {
  if (_refreshInFlight) {
    // 동시 refresh 방지 — 완료 후 재시도 표시
    _invalidatedDuringRefresh = true;
    return;
  }

  _refreshInFlight = true;
  _invalidatedDuringRefresh = false;

  try {
    // dynamic-page 모드: seed page가 currentPage가 아니면 children 접근 전 loadAsync 필요.
    // prepareSeedPageAccess가 currentPage 일치 시 no-op이라 안전하게 매번 호출.
    await prepareSeedPageAccess();
    // deep scan: getSeedState()는 figma.root.children + page.children 순회
    const status = getSeedState();
    const page = findSeedPage();
    const frame = getCurrentSeedFrame();

    _cache = {
      status,
      seedPageId: page?.id ?? null,
      seedFrameId: frame?.id ?? null,
      lastRefreshAt: Date.now(),
    };
  } catch (e) {
    // Figma API 오류 시 unknown 상태로 폴백 (partial stale 방지)
    const msg = e instanceof Error ? e.message : String(e);
    const stack = e instanceof Error ? e.stack : undefined;
    console.error('[JamFlow] refreshSeedCache failed — message:', msg, 'stack:', stack);
    _cache = { ...INITIAL_SNAPSHOT, lastRefreshAt: Date.now() };
  } finally {
    _refreshInFlight = false;
  }

  // refresh 완료 후 invalidate가 중간에 발생했으면 한 번 더 refresh
  if (_invalidatedDuringRefresh) {
    _invalidatedDuringRefresh = false;
    await refreshSeedCache();
  }
}

/**
 * 테스트 격리용. 캐시 상태를 초기화한다.
 * 프로덕션 코드에서 호출 금지.
 *
 * @internal
 */
export function _resetSeedCacheForTest(): void {
  _cache = { ...INITIAL_SNAPSHOT };
  _refreshInFlight = false;
  _invalidatedDuringRefresh = false;
}
