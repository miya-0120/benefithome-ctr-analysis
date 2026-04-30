import { LABEL_COLOR } from './constants';
import { loadFontWithFallback } from './loadFont';
import { sanitizeText } from './validate';

export const PLUGIN_DATA_LABEL_KEY = 'jamflow-label' as const;
export const LEGACY_LABEL_NAME_PREFIX = 'jamflow-label' as const;
const _connectorFontReady = new Set<string>();

export function forgetConnectorTextFontReady(connectorId: string): void {
  _connectorFontReady.delete(connectorId);
}

export function clearConnectorTextFontReady(): void {
  _connectorFontReady.clear();
}

function hexToRgb(hex: string): RGB {
  const normalized = hex.replace('#', '');
  return {
    r: parseInt(normalized.slice(0, 2), 16) / 255,
    g: parseInt(normalized.slice(2, 4), 16) / 255,
    b: parseInt(normalized.slice(4, 6), 16) / 255,
  };
}

function solidPaint(hex: string): SolidPaint {
  return {
    type: 'SOLID',
    color: hexToRgb(hex),
    opacity: 1,
  };
}

export function isLegacyLabelNode(node: SceneNode): boolean {
  if (node.type !== 'TEXT' && node.type !== 'FRAME') return false;

  if (node.getPluginData(PLUGIN_DATA_LABEL_KEY)) return true;
  return node.name.startsWith(LEGACY_LABEL_NAME_PREFIX);
}

export async function ensureConnectorTextFontLoaded(connector: ConnectorNode): Promise<boolean> {
  if (_connectorFontReady.has(connector.id)) return true;

  const text = connector.text;

  // 1. 텍스트에 실제로 박혀있는 모든 폰트를 수집 (text.fontName 만 보면 mixed 케이스 누락)
  const usedFonts = new Set<string>();
  const charLen = text.characters.length;

  if (charLen > 0) {
    try {
      const rangeFont = text.getRangeFontName(0, charLen);
      if (rangeFont !== figma.mixed) {
        usedFonts.add(JSON.stringify(rangeFont));
      } else {
        // mixed → 문자 단위 순회
        for (let i = 0; i < charLen; i++) {
          try {
            const f = text.getRangeFontName(i, i + 1);
            if (f !== figma.mixed) usedFonts.add(JSON.stringify(f));
          } catch { /* skip */ }
        }
      }
    } catch { /* skip */ }
  } else {
    // 빈 텍스트 — fontName 속성으로 fallback
    const fontName = text.fontName;
    if (fontName !== figma.mixed) usedFonts.add(JSON.stringify(fontName));
  }

  // 2. 수집한 폰트를 모두 로드 (실패해도 계속 — characters setter 만 보장하면 됨)
  for (const fontJson of usedFonts) {
    try {
      await figma.loadFontAsync(JSON.parse(fontJson) as FontName);
    } catch (e) {
      console.warn('[JamFlow] ensureConnectorTextFontLoaded: skip unloadable font', fontJson, e);
    }
  }

  // 3. 우리 fallback 폰트도 로드 (새 characters 가 이 폰트로 박힐 수 있도록)
  try {
    await loadFontWithFallback();
    _connectorFontReady.add(connector.id);
    return true;
  } catch (e) {
    console.warn('[JamFlow] ensureConnectorTextFontLoaded: fallback load failed', e);
    return false;
  }
}

export async function setConnectorLabelText(
  connector: ConnectorNode,
  rawText: string,
): Promise<boolean> {
  const loaded = await ensureConnectorTextFontLoaded(connector);
  if (!loaded) return false;

  try {
    connector.text.characters = sanitizeText(rawText);
    return true;
  } catch (e) {
    // 폰트가 외부 편집으로 바뀐 경우 캐시가 stale일 수 있다. 1회 재로딩 후 재시도.
    forgetConnectorTextFontReady(connector.id);
    const reloaded = await ensureConnectorTextFontLoaded(connector);
    if (!reloaded) {
      console.error('[JamFlow] setConnectorLabelText: characters setter failed (reload failed)', e);
      return false;
    }

    try {
      connector.text.characters = sanitizeText(rawText);
      return true;
    } catch (retryError) {
      console.error('[JamFlow] setConnectorLabelText: characters setter failed', retryError);
      return false;
    }
  }
}

export function setConnectorLabelColors(
  connector: ConnectorNode,
  lineHex: string = LABEL_COLOR,
  textHexOverride?: string,
): void {
  // ben 결정: 배경 = 선 색, 텍스트 = 흰색
  const textColor = textHexOverride ?? '#FFFFFF';
  const backgroundColor = lineHex || LABEL_COLOR;

  try {
    connector.text.fills = [solidPaint(textColor)];
  } catch (e) {
    console.warn('[JamFlow] setConnectorLabelColors: text fills failed', e);
  }

  try {
    connector.textBackground.fills = [solidPaint(backgroundColor)];
  } catch (e) {
    console.warn('[JamFlow] setConnectorLabelColors: textBackground fills failed', e);
  }
}

export function readConnectorLabelText(connector: ConnectorNode): string {
  return connector.text.characters;
}

// Legacy compatibility no-op: old frame/text label system removed.
export function repositionLabel(_labelNode: TextNode | FrameNode): void {
  // no-op
}
