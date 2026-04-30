/**
 * JamFlow — Font Loader (Phase 1 Day 5)
 *
 * PRD Part 6.4.4 — Apple SD Gothic Neo → SF Pro Display → Inter fallback 체인.
 * Figma loadFontAsync 호출 실패 시 다음 후보로 넘어감.
 * 모두 실패 시 throw — 호출부에서 라벨 생략 + 토스트 처리.
 *
 * N-06: loadFontAsync는 sync block 이전에 완료되어야 함.
 * Q-06: 폰트 fallback 체인 구현.
 */

import { FONT_CANDIDATES } from './constants';

export interface LoadedFont {
  family: string;
  style: string;
}

/** 모듈 캐시: 한 번 로드된 폰트는 재로드 불필요 */
let cachedFont: LoadedFont | null = null;

/**
 * 폰트 fallback 체인으로 최초 사용 가능한 폰트를 로드.
 * 이미 로드됐으면 캐시 반환.
 * 모두 실패 시 Error 던짐 (호출부에서 catch → 라벨 생략 처리).
 */
export async function loadFontWithFallback(): Promise<LoadedFont> {
  if (cachedFont !== null) return cachedFont;

  for (const candidate of FONT_CANDIDATES) {
    try {
      await figma.loadFontAsync(candidate);
      cachedFont = { family: candidate.family, style: candidate.style };
      console.log(`[JamFlow] Font loaded: ${candidate.family} ${candidate.style}`);
      return cachedFont;
    } catch {
      console.warn(`[JamFlow] Font load failed: ${candidate.family} ${candidate.style}, trying next...`);
    }
  }

  // 모두 실패 → 라벨 생성 포기
  figma.notify('폰트 로딩에 실패했어요. 라벨이 생성되지 않아요.', { error: true });
  throw new Error('FONT_FALLBACK_FAILED');
}

/** 캐시 무효화 (테스트 목적) */
export function resetFontCache(): void {
  cachedFont = null;
}
