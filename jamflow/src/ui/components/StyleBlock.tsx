/**
 * StyleBlock — v4.1 전면 재구성
 *
 * 순서 (v4.1 시안 SSOT):
 * 1. 색 row (color-row + ColorPickerPopover 트리거)
 * 2. 마커 row [marker-group: 시작-divider-끝] [line-type-btn]
 * 3. field-label "프리셋 이름" + name-row (이름 인풋)
 * 4. field-label "라벨 입력(선택)" + label-row (라벨 인풋, 아이콘 없음)
 *
 * 변경:
 * - EDIT 뱃지 완전 폐기 (v4.1 결정)
 * - 라벨 토글(switch) 폐기 — 인풋 비어있으면 라벨 없음, 채우면 표시 (v2 IA)
 * - ColorPickerPopover 트리거 추가
 * - LineTypeBtn 추가 (마커 row 우측)
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { DashPattern, MarkerType, Preset } from '@shared/types';
import { normalizeHex, sanitizeHexInput } from '@shared/hex';
import { MarkerChip } from './MarkerChip';
import { ColorPickerPopover } from './ColorPickerPopover';

const LIVE_LABEL_UPDATE_DEBOUNCE_MS = 120;

interface StyleBlockProps {
  preset: Preset;
  /** readonly=true: 사용 모드 — 색·마커·이름 disabled (라벨은 labelEditable로 별도 제어) */
  readonly?: boolean;
  /** 라벨 인풋만 따로 활성화. 미지정 시 !readonly. */
  labelEditable?: boolean;
  /** true면 라벨 인풋 변경을 blur가 아닌 onInput 시점에 즉시 반영 */
  liveLabelUpdate?: boolean;
  /** false면 "선 스타일" 그룹(색·마커) 숨김 (디폴트 프리셋 사용 모드용) */
  showLineStyle?: boolean;
  /** false면 "프리셋 이름" 필드 숨김 (선 편집 / 디폴트 프리셋 사용 모드용) */
  showPresetName?: boolean;
  /** true면 신규 프리셋 추가 흐름 — 색→마커→이름→라벨 순서. false면 라벨이 색 위로. */
  isNewPreset?: boolean;
  /** PR 8 (가이드 §6.6): 라벨이 parent preset 기본값과 다른 상태 — field-label 옆 dot badge 표시. */
  labelOverridden?: boolean;
  onPopoverOpenChange?: (isOpen: boolean) => void;
  onUpdate: (preset: Preset) => void;
}

function usePopoverOpenLifecycle(open: boolean, onPopoverOpenChange?: (isOpen: boolean) => void): void {
  const wasOpenRef = useRef(open);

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
}

/** 실선 SVG for line-type-btn (size: 22 trigger, 24 popover) */
function SolidLineIcon({ size = 22 }: { size?: number } = {}) {
  const h = Math.max(6, Math.round(size * 0.27));
  return (
    <svg width={size} height={h} viewBox="0 0 22 6" fill="none" aria-hidden="true">
      <line x1="2" y1="3" x2="20" y2="3" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" />
    </svg>
  );
}

/** 점선 SVG for line-type-btn (size: 22 trigger, 24 popover) */
function DashedLineIcon({ size = 22 }: { size?: number } = {}) {
  const h = Math.max(6, Math.round(size * 0.27));
  return (
    <svg width={size} height={h} viewBox="0 0 22 6" fill="none" aria-hidden="true">
      <line x1="2" y1="3" x2="6" y2="3" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" />
      <line x1="9" y1="3" x2="13" y2="3" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" />
      <line x1="16" y1="3" x2="20" y2="3" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" />
    </svg>
  );
}

/** LineTypeBtn — 마커 row 우측. 클릭 시 실선/점선 토글 드롭다운. */
function LineTypeBtn({
  value,
  disabled = false,
  onChange,
  onPopoverOpenChange,
}: {
  value: DashPattern;
  disabled?: boolean;
  onChange: (v: DashPattern) => void;
  onPopoverOpenChange?: (isOpen: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  usePopoverOpenLifecycle(open, onPopoverOpenChange);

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
    // mousedown 통일 (popover 간 트리거 클릭 시 다른 popover 자동 닫힘)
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
        class="marker-chip line-type-btn"
        aria-label="선 타입"
        aria-haspopup="true"
        aria-expanded={open}
        disabled={disabled}
        onClick={(e) => {
          if (disabled) return;
          e.stopPropagation();
          setOpen((prev) => !prev);
        }}
        title={value === 'solid' ? '선 타입 (실선)' : '선 타입 (점선)'}
      >
        {value === 'solid' ? <SolidLineIcon /> : <DashedLineIcon />}
        <span class="marker-chip-caret">▾</span>
      </button>

      {open && !disabled && (
        <div class="line-type-popover" onClick={(e) => e.stopPropagation()}>
          {(['solid', 'dashed'] as DashPattern[]).map((opt) => (
            <button
              key={opt}
              type="button"
              class={`line-type-option ${opt === value ? 'active' : ''}`.trim()}
              title={opt === 'solid' ? '실선' : '점선'}
              aria-label={opt === 'solid' ? '실선' : '점선'}
              onClick={() => {
                onChange(opt);
                setOpen(false);
              }}
            >
              {opt === 'solid' ? <SolidLineIcon size={24} /> : <DashedLineIcon size={24} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function StyleBlock({
  preset,
  readonly = false,
  labelEditable,
  liveLabelUpdate = false,
  showLineStyle = true,
  showPresetName = true,
  isNewPreset = false,
  labelOverridden = false,
  onPopoverOpenChange,
  onUpdate,
}: StyleBlockProps) {
  // 라벨 input은 별도 활성 제어. 미지정 시 readonly와 동일.
  const labelDisabled = labelEditable !== undefined ? !labelEditable : readonly;
  const [name, setName] = useState(preset.name);
  const [hex, setHex] = useState(preset.hex.toUpperCase());
  const [label, setLabel] = useState(preset.defaultLabel);
  const [pickerOpen, setPickerOpen] = useState(false);
  const liveLabelTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // 한글 IME composition 보호 — uncontrolled input + ref 동기화 패턴.
  // value prop 제거로 re-render에 의한 cursor reset / composition 깨짐 원천 차단.
  const nameInputRef = useRef<HTMLInputElement>(null);
  const labelInputRef = useRef<HTMLInputElement>(null);
  usePopoverOpenLifecycle(pickerOpen, onPopoverOpenChange);

  const clearLiveLabelTimer = () => {
    if (!liveLabelTimerRef.current) return;
    clearTimeout(liveLabelTimerRef.current);
    liveLabelTimerRef.current = null;
  };

  const emitLiveLabelUpdate = (nextLabel: string) => {
    const labelOnByDefault = nextLabel.trim().length > 0;
    onUpdate({ ...preset, defaultLabel: nextLabel, labelOnByDefault });
  };

  useEffect(() => {
    setName(preset.name);
    // 외부 갱신 → input 값 동기화. 단 focus 중일 땐 사용자 입력 보호 위해 건드리지 않음.
    if (nameInputRef.current && document.activeElement !== nameInputRef.current) {
      nameInputRef.current.value = preset.name;
    }
  }, [preset.id, preset.name]);

  useEffect(() => {
    setHex(preset.hex.toUpperCase());
  }, [preset.id, preset.hex]);

  useEffect(() => {
    setLabel(preset.defaultLabel);
    clearLiveLabelTimer();
    if (labelInputRef.current && document.activeElement !== labelInputRef.current) {
      labelInputRef.current.value = preset.defaultLabel;
    }
  }, [preset.id, preset.defaultLabel]);

  useEffect(() => () => {
    clearLiveLabelTimer();
  }, []);

  const commitName = () => {
    const next = name.trim();
    if (next.length === 0) {
      setName(preset.name);
      return;
    }
    if (next !== preset.name) {
      onUpdate({ ...preset, name: next });
    }
  };

  const commitHex = (newHex: string) => {
    const normalizedHex = normalizeHex(newHex);
    if (!normalizedHex) {
      setHex(preset.hex.toUpperCase());
      return;
    }
    setHex(normalizedHex);
    if (normalizedHex !== preset.hex) {
      onUpdate({ ...preset, hex: normalizedHex });
    }
  };

  const handleHexInputBlur = () => {
    commitHex(hex);
  };

  const commitLabel = () => {
    if (label !== preset.defaultLabel) {
      // v2 IA: 인풋 비어있으면 labelOnByDefault=false, 채우면 true 자동 결정
      const labelOnByDefault = label.trim().length > 0;
      onUpdate({ ...preset, defaultLabel: label, labelOnByDefault });
    }
  };

  const changeMarker = (kind: 'start' | 'end', value: MarkerType) => {
    if (kind === 'start') {
      if (value !== preset.startMarker) onUpdate({ ...preset, startMarker: value });
      return;
    }
    if (value !== preset.endMarker) onUpdate({ ...preset, endMarker: value });
  };

  const changeDashPattern = (value: DashPattern) => {
    if (value !== preset.dashPattern) {
      onUpdate({ ...preset, dashPattern: value });
    }
  };

  // 라벨 영역 — 기존 프리셋(isNewPreset=false)이면 색 위로, 신규면 가장 아래로 배치.
  const labelSection = (
    <>
      <span class="field-label">
        라벨 입력(선택)
        {labelOverridden && (
          <span
            role="img"
            aria-label="라벨이 프리셋 기본값과 다릅니다"
            title="프리셋 기본 라벨과 달라요"
            style={{
              display: 'inline-block',
              width: 6,
              height: 6,
              borderRadius: '50%',
              background: '#0D99FF',
              marginLeft: 6,
              verticalAlign: 'middle',
            }}
          />
        )}
      </span>
      <div class="label-row">
        <input
          ref={labelInputRef}
          class="label-input"
          defaultValue={preset.defaultLabel}
          placeholder="내용을 넣으면 선 위에 표시돼요."
          disabled={labelDisabled}
          onInput={(e) => {
            const nextLabel = (e.target as HTMLInputElement).value;
            setLabel(nextLabel);
            if (!labelDisabled && liveLabelUpdate) {
              clearLiveLabelTimer();
              liveLabelTimerRef.current = setTimeout(() => {
                liveLabelTimerRef.current = null;
                emitLiveLabelUpdate(nextLabel);
              }, LIVE_LABEL_UPDATE_DEBOUNCE_MS);
            }
          }}
          onBlur={() => {
            if (liveLabelUpdate) {
              clearLiveLabelTimer();
              if (!labelDisabled && label !== preset.defaultLabel) {
                emitLiveLabelUpdate(label);
              }
              return;
            }
            commitLabel();
          }}
          onKeyDown={(e) => {
            // IME composition 중인 Enter는 한글 입력 확정용 — blur 트리거 X.
            const native = e as unknown as { isComposing?: boolean; keyCode?: number };
            if (e.key === 'Enter' && !native.isComposing && native.keyCode !== 229) {
              (e.currentTarget as HTMLInputElement).blur();
            }
          }}
          aria-label="라벨"
        />
      </div>
    </>
  );

  return (
    <div class="style-block">
      {/* 기존 프리셋: 라벨이 위 */}
      {!isNewPreset && labelSection}

      {/* 선 스타일 그룹 (색 + 마커) — 디폴트 프리셋 사용 모드에선 숨김 */}
      {showLineStyle && (<>
      <span class="field-label">선 스타일</span>

      {/* 1. 색 row */}
      <div class="color-row">
        <button
          type="button"
          class="color-swatch"
          title="색상 선택"
          aria-label="색상 선택"
          disabled={readonly}
          style={{ backgroundColor: hex }}
          onClick={(e) => {
            if (readonly) return;
            e.stopPropagation();
            setPickerOpen((prev) => !prev);
          }}
        >
          <div class="color-swatch-inner" style={{ backgroundColor: hex }} />
        </button>
        <input
          class="hex-text"
          value={hex}
          disabled={readonly}
          onInput={(e) => setHex(sanitizeHexInput((e.target as HTMLInputElement).value))}
          onBlur={handleHexInputBlur}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
          }}
          maxLength={7}
          aria-label="색상 16진수 코드"
        />

        {pickerOpen && (
          <ColorPickerPopover
            hex={hex}
            onChange={(newHex) => {
              // PR 3: short-form / 대소문자 정규화 보장. deriveLineOverrides 비교 시 오판 방지.
              const normalized = normalizeHex(newHex) ?? newHex;
              setHex(normalized);
              onUpdate({ ...preset, hex: normalized });
            }}
            onClose={() => setPickerOpen(false)}
          />
        )}
      </div>

      {/* 2. 마커 row */}
      <div class="marker-row">
        <div class="marker-group">
          <MarkerChip
            kind="start"
            value={preset.startMarker}
            color={preset.hex}
            disabled={readonly}
            onPopoverOpenChange={onPopoverOpenChange}
            onChange={readonly ? () => {} : (value) => changeMarker('start', value)}
          />
          <div class="marker-divider" style={{ background: preset.hex }} />
          <MarkerChip
            kind="end"
            value={preset.endMarker}
            color={preset.hex}
            disabled={readonly}
            onPopoverOpenChange={onPopoverOpenChange}
            onChange={readonly ? () => {} : (value) => changeMarker('end', value)}
          />
        </div>
        <LineTypeBtn
          value={preset.dashPattern}
          disabled={readonly}
          onPopoverOpenChange={onPopoverOpenChange}
          onChange={readonly ? () => {} : changeDashPattern}
        />
      </div>
      </>)}

      {/* 3. 프리셋 이름 — 선 편집 / 디폴트 사용 모드에서는 숨김 */}
      {showPresetName && (
        <>
          <span class="field-label">프리셋 이름</span>
          <div class="name-row">
            <input
              ref={nameInputRef}
              class="preset-name-input"
              defaultValue={preset.name}
              placeholder="프리셋 이름"
              disabled={readonly}
              onInput={(e) => setName((e.target as HTMLInputElement).value)}
              onBlur={commitName}
              onKeyDown={(e) => {
                // IME composition 중인 Enter는 한글 입력 확정용 — blur 트리거 X.
                // composition 끝난 후 Enter만 blur (commit) 트리거.
                const native = e as unknown as { isComposing?: boolean; keyCode?: number };
                if (e.key === 'Enter' && !native.isComposing && native.keyCode !== 229) {
                  (e.currentTarget as HTMLInputElement).blur();
                }
              }}
              aria-label="프리셋 이름"
            />
          </div>
        </>
      )}

      {/* 신규 프리셋: 라벨이 아래 */}
      {isNewPreset && labelSection}

    </div>
  );
}
