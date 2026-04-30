/**
 * Message contract — Phase 4 회귀 방지 (가이드 §15)
 *
 * PR 6 (message contract / runtime validation) 구현 시점에 활성화.
 * 현재는 it.todo로 방향만 고정.
 */

import { describe, it } from 'vitest';

describe('Message contract — Phase 4 회귀 방지', () => {
  it.todo('unknown UI message type은 silent ignore되지 않고 error로 처리된다');
  it.todo('all-pages maintenance message는 ack:true 없으면 실행되지 않는다');
  it.todo('update-line message는 mode:"replace" 필드를 검증한다');
});
