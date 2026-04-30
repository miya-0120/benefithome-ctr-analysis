/**
 * MarkerChip — v4.1
 *
 * 변경:
 * - SVG 22px + caret만 (텍스트 라벨 폐기)
 * - aria-label "시작 마커" / "끝 마커"
 * - hover 시 CSS tooltip "시작 마커" / "끝 마커"
 * - popover 옵션에도 텍스트 잔존 (접근성)
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { MarkerType } from '@shared/types';
import { COPY } from '@shared/copy';

interface MarkerChipProps {
  kind: 'start' | 'end';
  value: MarkerType;
  color: string;
  disabled?: boolean;
  onPopoverOpenChange?: (isOpen: boolean) => void;
  onChange: (value: MarkerType) => void;
}

const OPTIONS: MarkerType[] = ['circle', 'line-arrow', 'triangle', 'none'];

function markerLabel(value: MarkerType): string {
  if (value === 'none') return COPY.markerNone;
  if (value === 'line-arrow') return COPY.markerLineArrow;
  if (value === 'triangle-arrow') return COPY.markerTriangleArrow;
  if (value === 'triangle') return COPY.markerTriangle;
  if (value === 'diamond') return COPY.markerDiamond;
  return COPY.markerCircle;
}

function renderMarkerGlyph(value: MarkerType, direction: 'left' | 'right', color: string) {
  // 가운데(7,7) 기준 큰 글리프. line 제거, 마커만 강조.
  if (value === 'none') {
    return (
      <g stroke={color} stroke-width="2" stroke-linecap="round">
        <line x1="3.5" y1="3.5" x2="10.5" y2="10.5" />
        <line x1="10.5" y1="3.5" x2="3.5" y2="10.5" />
      </g>
    );
  }

  if (value === 'line-arrow') {
    return direction === 'left'
      ? (
        <polyline
          points="9,3 3,7 9,11"
          stroke={color}
          fill="none"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      )
      : (
        <polyline
          points="5,3 11,7 5,11"
          stroke={color}
          fill="none"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      );
  }

  if (value === 'triangle-arrow') {
    return direction === 'left'
      ? (
        <polygon
          points="2,7 9,3 9,11"
          stroke={color}
          fill="none"
          stroke-width="1.5"
          stroke-linejoin="round"
        />
      )
      : (
        <polygon
          points="12,7 5,3 5,11"
          stroke={color}
          fill="none"
          stroke-width="1.5"
          stroke-linejoin="round"
        />
      );
  }

  if (value === 'triangle') {
    // ARROW_EQUILATERAL과 동일하게 apex가 흐름 방향(외향)으로 향함.
    return direction === 'left'
      ? <polygon points="3,7 10,3 10,11" fill={color} />
      : <polygon points="11,7 4,3 4,11" fill={color} />;
  }

  if (value === 'diamond') {
    return <polygon points="7,3 11,7 7,11 3,7" fill={color} />;
  }

  return <circle cx="7" cy="7" r="3.5" fill={color} />;
}

function renderConnectorPreview(kind: 'start' | 'end', value: MarkerType, color: string, size = 28) {
  // 마커 글리프 only (line 제거). 시작/끝 구분은 chip 위치로.
  const direction = kind === 'start' ? 'left' : 'right';
  return (
    <svg width={size} height={size} viewBox="0 0 14 14" aria-hidden="true">
      {renderMarkerGlyph(value, direction, color)}
    </svg>
  );
}

export function MarkerChip({
  kind,
  value,
  color,
  disabled = false,
  onPopoverOpenChange,
  onChange,
}: MarkerChipProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const wasOpenRef = useRef(open);
  const ariaLabel = kind === 'start' ? '시작 마커' : '끝 마커';

  useEffect(() => {
    if (!onPopoverOpenChange) {
      wasOpenRef.current = open;
      return;
    }
    if (wasOpenRef.current === open) return;
    wasOpenRef.current = open;
    onPopoverOpenChange(open);
  }, [open, onPopoverOpenChange]);

  useEffect(() => () => {
    if (wasOpenRef.current && onPopoverOpenChange) {
      onPopoverOpenChange(false);
    }
  }, [onPopoverOpenChange]);

  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);

  useEffect(() => {
    if (!open) return;

    const handleOutside = (e: MouseEvent) => {
      if (!rootRef.current) return;
      if (rootRef.current.contains(e.target as Node)) return;
      setOpen(false);
    };

    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };

    // mousedown으로 통일 — trigger button의 onClick stopPropagation이 click 이벤트만 막음.
    // 다른 popover trigger 클릭해도 mousedown은 document에 도달 → 자기 popover 닫힘.
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEscape);

    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [open]);

  return (
    <div ref={rootRef} style={{ position: 'relative' }}>
      <button
        type="button"
        class="marker-chip"
        aria-label={ariaLabel}
        aria-haspopup="true"
        aria-expanded={open}
        title={ariaLabel}
        disabled={disabled}
        onClick={(e) => {
          if (disabled) return;
          e.stopPropagation();
          setOpen((prev) => !prev);
        }}
      >
        {renderConnectorPreview(kind, value, color, 18)}
        <span class="marker-chip-caret">▾</span>
      </button>

      {open && !disabled && (
        <div
          class={`marker-chip-popover popover-${kind}`}
          onClick={(e) => e.stopPropagation()}
        >
          {OPTIONS.map((option) => (
            <button
              key={option}
              type="button"
              class={`marker-chip-option ${option === value ? 'active' : ''}`.trim()}
              title={markerLabel(option)}
              aria-label={markerLabel(option)}
              onClick={() => {
                onChange(option);
                setOpen(false);
              }}
            >
              {renderConnectorPreview(kind, option, color, 14)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
