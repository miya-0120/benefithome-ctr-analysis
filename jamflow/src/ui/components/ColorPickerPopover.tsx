/**
 * ColorPickerPopover — v4.1 신규 컴포넌트
 *
 * Figma 네이티브 풀 컬러피커 형태:
 * - HSV square (2D saturation × value)
 * - 좌상단 현재색 미리보기 원
 * - Hue slider
 * - 스포이드 (EyeDropper API — 미지원 시 graceful hide)
 * - hex 인풋 (보조)
 *
 * 팝오버 width 288px, z-index 200.
 * 닫힘: 외부 클릭 / Escape / hex commit.
 */
import { useEffect, useRef, useState, useCallback } from 'preact/hooks';
import { normalizeHex, sanitizeHexBodyInput } from '@shared/hex';

interface ColorPickerPopoverProps {
  hex: string;
  onChange: (hex: string) => void;
  onClose: () => void;
}

// ── 색 변환 유틸 ─────────────────────────────────────────────────────

function hexToHsv(hex: string): { h: number; s: number; v: number } {
  const clean = hex.replace(/^#/, '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;

  let h = 0;
  if (delta !== 0) {
    if (max === r) h = ((g - b) / delta) % 6;
    else if (max === g) h = (b - r) / delta + 2;
    else h = (r - g) / delta + 4;
    h = Math.round(h * 60);
    if (h < 0) h += 360;
  }
  const s = max === 0 ? 0 : delta / max;
  const v = max;
  return { h, s, v };
}

function hsvToHex(h: number, s: number, v: number): string {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return v - v * s * Math.max(Math.min(k, 4 - k, 1), 0);
  };
  const r = Math.round(f(5) * 255);
  const g = Math.round(f(3) * 255);
  const b = Math.round(f(1) * 255);
  return `#${[r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}

// ── EyeDropper API 타입 선언 ─────────────────────────────────────────
declare global {
  interface Window {
    EyeDropper?: new () => {
      open: () => Promise<{ sRGBHex: string }>;
    };
  }
}

const supportsEyeDropper = typeof window !== 'undefined' && 'EyeDropper' in window;

// ── 컴포넌트 ─────────────────────────────────────────────────────────

export function ColorPickerPopover({ hex, onChange, onClose }: ColorPickerPopoverProps) {
  const initial = hexToHsv(hex);
  const [hue, setHue] = useState(initial.h);
  const [sat, setSat] = useState(initial.s);
  const [val, setVal] = useState(initial.v);
  const [hexInput, setHexInput] = useState(hex.replace(/^#/, '').toUpperCase());

  const popoverRef = useRef<HTMLDivElement | null>(null);
  const squareRef = useRef<HTMLDivElement | null>(null);
  const hueRef = useRef<HTMLDivElement | null>(null);
  const isDraggingSquare = useRef(false);
  const isDraggingHue = useRef(false);

  // hex → hsv sync when prop changes externally
  useEffect(() => {
    const hsv = hexToHsv(hex);
    setHue(hsv.h);
    setSat(hsv.s);
    setVal(hsv.v);
    setHexInput(hex.replace(/^#/, '').toUpperCase());
  }, [hex]);

  // 외부 클릭 / Escape 닫힘
  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (!popoverRef.current) return;
      if (popoverRef.current.contains(e.target as Node)) return;
      onClose();
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [onClose]);

  const emitColor = useCallback((h: number, s: number, v: number) => {
    const newHex = hsvToHex(h, s, v);
    setHexInput(newHex.replace(/^#/, ''));
    onChange(newHex);
  }, [onChange]);

  // ── HSV square 드래그 ──────────────────────────────────────────────

  const handleSquarePointerDown = (e: PointerEvent) => {
    e.preventDefault();
    isDraggingSquare.current = true;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    updateSquare(e);
  };

  const updateSquare = (e: PointerEvent) => {
    const el = squareRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    const newS = x;
    const newV = 1 - y;
    setSat(newS);
    setVal(newV);
    emitColor(hue, newS, newV);
  };

  const handleSquarePointerMove = (e: PointerEvent) => {
    if (!isDraggingSquare.current) return;
    updateSquare(e);
  };

  const handleSquarePointerUp = () => {
    isDraggingSquare.current = false;
  };

  // ── Hue slider 드래그 ─────────────────────────────────────────────

  const handleHuePointerDown = (e: PointerEvent) => {
    e.preventDefault();
    isDraggingHue.current = true;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    updateHue(e);
  };

  const updateHue = (e: PointerEvent) => {
    const el = hueRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const newH = Math.round(x * 360);
    setHue(newH);
    emitColor(newH, sat, val);
  };

  const handleHuePointerMove = (e: PointerEvent) => {
    if (!isDraggingHue.current) return;
    updateHue(e);
  };

  const handleHuePointerUp = () => {
    isDraggingHue.current = false;
  };

  // ── hex 인풋 commit ───────────────────────────────────────────────

  const commitHexInput = () => {
    const body = sanitizeHexBodyInput(hexInput);
    const normalized = normalizeHex(body);
    if (!normalized) {
      setHexInput(hex.replace(/^#/, '').toUpperCase());
      return;
    }
    const hsv = hexToHsv(normalized);
    setHue(hsv.h);
    setSat(hsv.s);
    setVal(hsv.v);
    setHexInput(normalized.replace(/^#/, ''));
    onChange(normalized);
  };

  // ── EyeDropper ────────────────────────────────────────────────────

  const handleEyeDropper = async () => {
    if (!supportsEyeDropper || !window.EyeDropper) return;
    try {
      const eyeDropper = new window.EyeDropper();
      const result = await eyeDropper.open();
      const picked = result.sRGBHex.toUpperCase();
      const hsv = hexToHsv(picked);
      setHue(hsv.h);
      setSat(hsv.s);
      setVal(hsv.v);
      setHexInput(picked.replace(/^#/, ''));
      onChange(picked);
    } catch {
      // 사용자 취소 또는 미지원 — 무시
    }
  };

  // ── 렌더 계산 ─────────────────────────────────────────────────────

  const hueColor = hsvToHex(hue, 1, 1);
  const cursorLeft = `${(sat * 100).toFixed(1)}%`;
  const cursorTop = `${((1 - val) * 100).toFixed(1)}%`;
  const hueDotLeft = `${(hue / 360 * 100).toFixed(1)}%`;
  const currentHex = hsvToHex(hue, sat, val);

  return (
    <div
      class="color-picker-popover"
      ref={popoverRef}
      onClick={(e) => e.stopPropagation()}
    >
      {/* HSV square */}
      <div style={{ position: 'relative' }}>
        {/* 현재 색 미리보기 원 — 좌상단 */}
        <div style={{
          position: 'absolute',
          top: '8px',
          left: '8px',
          zIndex: 10,
          width: '24px',
          height: '24px',
          borderRadius: '50%',
          background: currentHex,
          border: '2.5px solid rgba(255,255,255,0.8)',
          boxShadow: '0 0 0 1px rgba(0,0,0,0.15), 0 1px 4px rgba(0,0,0,0.2)',
          pointerEvents: 'none',
        }} />

        <div
          class="hsv-square"
          ref={squareRef}
          style={{ background: hueColor }}
          onPointerDown={handleSquarePointerDown as any}
          onPointerMove={handleSquarePointerMove as any}
          onPointerUp={handleSquarePointerUp}
        >
          <div class="hsv-square-white" />
          <div class="hsv-square-black" />
          <div
            class="hsv-cursor"
            style={{ left: cursorLeft, top: cursorTop, background: currentHex }}
          />
        </div>
      </div>

      {/* Hue slider */}
      <div class="hue-slider-wrap">
        <div
          class="hue-track"
          ref={hueRef}
          onPointerDown={handleHuePointerDown as any}
          onPointerMove={handleHuePointerMove as any}
          onPointerUp={handleHuePointerUp}
          style={{ cursor: 'ew-resize' }}
        />
        <div
          class="hue-dot"
          style={{ left: hueDotLeft, background: hueColor }}
        />
      </div>

      {/* 하단: 스포이드 + hex */}
      <div class="picker-bottom-row">
        <button
          type="button"
          class={`eyedropper-btn${supportsEyeDropper ? '' : ' hidden'}`}
          title="색상 스포이드"
          aria-label="색상 스포이드"
          onClick={handleEyeDropper}
        >
          <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path
              d="M11.5 2.5L13.5 4.5L6 12l-2.5.5.5-2.5L11.5 2.5Z"
              stroke="currentColor"
              stroke-width="1.3"
              stroke-linejoin="round"
            />
            <circle cx="3.5" cy="12.5" r="1" fill="currentColor" />
          </svg>
        </button>
        <div class="picker-hex-row">
          <span class="picker-hash">#</span>
          <input
            class="picker-hex-input"
            value={hexInput}
            maxLength={6}
            aria-label="색상 16진수 입력"
            onInput={(e) => setHexInput(sanitizeHexBodyInput((e.target as HTMLInputElement).value))}
            onBlur={commitHexInput}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                commitHexInput();
                onClose();
              }
            }}
          />
        </div>
      </div>
    </div>
  );
}
