import type { ConnectorMagnet, MarkerType } from '../../shared/types';

export const MAGNET_OPTIONS: { value: ConnectorMagnet; label: string }[] = [
  { value: 'AUTO', label: '자동' },
  { value: 'TOP', label: '위' },
  { value: 'BOTTOM', label: '아래' },
  { value: 'LEFT', label: '왼쪽' },
  { value: 'RIGHT', label: '오른쪽' },
];

export const COLOR_PALETTE = [
  '#888888', '#079171', '#FA342C', '#0D99FF',
  '#FF6B00', '#8B5CF6', '#BBBBBB', '#555555',
];

export const MARKER_OPTIONS: MarkerType[] = [
  'none',
  'line-arrow',
  'triangle-arrow',
  'triangle',
  'diamond',
  'circle',
];

export const MARKER_LABELS: Record<MarkerType, string> = {
  none: '없음',
  'line-arrow': '라인 화살표',
  'triangle-arrow': '삼각 화살표',
  triangle: '삼각형',
  diamond: '다이아',
  circle: '원',
};
