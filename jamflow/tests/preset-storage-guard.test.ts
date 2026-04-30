/**
 * Preset / storage / endpoint / shortcut / nodechange 방어 — 가이드 §15
 *
 * 각 항목은 해당 PR 구현 시점에 활성화:
 * - presetExists 검증: PR 6
 * - settings normalize: PR 8 (Phase 8)
 * - endpoint index 양방향: PR 5
 * - shortcut input guard: PR 3 (UI 영역에 통합)
 * - nodeChanges 200+ CREATE 처리: PR 7b (NodeChangePolicy)
 */

import { describe, it } from 'vitest';

describe('Preset / storage / endpoint / shortcut / nodechange 방어', () => {
  it.todo('존재하지 않는 presetId로 setActivePreset 호출 시 storage에 저장하지 않는다');
  it.todo('corrupted settings는 default settings로 normalize된다');
  it.todo('endpoint index가 fromNode 한쪽만 살아있어도 기존 connector를 찾는다');
  it.todo('input focus 중 숫자키 1~9는 preset 활성화를 트리거하지 않는다');
  it.todo('nodeChanges 200+ 에서도 connector CREATE는 seed paste 후보 queue에 들어간다');
});
