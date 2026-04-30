/**
 * JamFlow — Main Entry (Figma Sandbox)
 *
 * manifest의 menu 제거 — 단일 진입점. plugin 클릭 시 바로 실행.
 */

import { PLUGIN_VERSION } from './constants';
import { initPlugin, handleUIMessage } from './plugin-main';
import type { UIToMain } from '@shared/types';

// UI 크기 — 카드 B 외부 하단 마진(+14px)에 드롭다운 펼침 공간 예약
const UI_WIDTH = 290;
const UI_HEIGHT = 454;

figma.showUI(__html__, {
  width: UI_WIDTH,
  height: UI_HEIGHT,
  title: `JamFlow v${PLUGIN_VERSION}`,
});
console.log(`[JamFlow] Plugin opened. Version: ${PLUGIN_VERSION}`);
initPlugin().catch((e: unknown) => {
  // 진단: Error 객체가 그냥 'Error'로만 찍히는 케이스 → message/stack 명시 출력
  const message = e instanceof Error ? e.message : String(e);
  const stack = e instanceof Error ? e.stack : undefined;
  console.error('[JamFlow] initPlugin failed:', { message, stack, raw: e });
  figma.notify('플러그인 초기화에 실패했어요. 재시작해주세요.', { error: true });
});

// UI로부터 메시지 수신
figma.ui.onmessage = (msg: UIToMain) => {
  if (msg.type === 'close') {
    figma.closePlugin();
    return;
  }

  handleUIMessage(msg).catch((e) => {
    console.error('[JamFlow] handleUIMessage error:', e);
  });
};
