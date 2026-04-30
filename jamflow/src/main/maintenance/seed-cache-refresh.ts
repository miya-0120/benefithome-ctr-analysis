/**
 * maintenance/seed-cache-refresh.ts
 *
 * P2-9: seed-cache manual refresh — maintenance debug entry.
 *
 * P1-8에서 SeedRuntimeCache가 도입됐으나 직접 refresh 진입점이 없었음.
 * 이 모듈은 디버그/maintenance 목적의 manual refresh를 제공한다.
 *
 * ⛔ normal flow에서 import 금지.
 * ✅ 허용: message-router.ts (maintenance case 한정)
 */

import { makeResult } from './action-runner';
import { refreshSeedCache, getCachedSeedState } from '../seed-cache';
import type { MaintenanceResult } from '@shared/types';

/** seed cache를 강제 refresh 후 현재 상태를 MaintenanceResult로 반환. */
export async function runRefreshSeedCache(): Promise<MaintenanceResult> {
  const result = makeResult('refresh-seed-cache', 'current-page');

  const before = getCachedSeedState();
  result.progressUpdates.push(
    `refresh 전 상태: ${before.status} (lastRefreshAt: ${before.lastRefreshAt ?? 'never'})`,
  );

  await refreshSeedCache();

  const after = getCachedSeedState();
  result.progressUpdates.push(
    `refresh 후 상태: ${after.status} (seedFrameId: ${after.seedFrameId ?? 'null'})`,
  );

  result.summary = `seed cache refresh 완료. 현재 상태: ${after.status}`;
  return result;
}
