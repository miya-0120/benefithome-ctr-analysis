/**
 * PresetListView — v5 IA 재구성
 *
 * 카드 A: 프리셋 목록 (칩 + [추가] 버튼) — 항상 표시
 * 카드 B: 선택된 프리셋 / 선택된 선 — 모드 기반 분기
 *
 * 모드:
 * - 사용 모드 (presetEditMode='use', selectionState.kind !== 'single-line'):
 *     헤더 "선택된 프리셋" + [수정], StyleBlock readonly
 * - 프리셋 편집 모드 (presetEditMode='preset-edit'):
 *     헤더 "새 프리셋"/"선택된 프리셋" + [삭제][수정 완료|선택 완료], StyleBlock editable → preset update
 * - 선 편집 모드 (selectionState.kind === 'single-line' 또는 two-frames+alreadyConnected):
 *     헤더 "선택된 선", StyleBlock editable → line override update
 */
import { useEffect, useState } from 'preact/hooks';
import type { LineData, LineOverrides, LineStyle, Preset, SelectionState } from '../../shared/types';
import { SEED_PRESETS, deriveLineOverrides, hasLabelOverride, hasVisualStyleOverrides } from '../../shared/types';
import { COPY } from '@shared/copy';
import { PresetChip } from './PresetChip';
import { StyleBlock } from './StyleBlock';

interface PresetListViewProps {
  presets: Preset[];
  activePresetId: string | null;
  selectionState: SelectionState;
  selectedLineData: LineData | null;
  presetEditMode: 'use' | 'preset-edit';
  isNewPreset: boolean;
  onAddPreset: () => void;
  onActivatePreset: (presetId: string) => void;
  onUpdatePreset: (preset: Preset) => void;
  onDeletePreset: (presetId: string) => void;
  onPresetEditModeChange: (mode: 'use' | 'preset-edit') => void;
  onPopoverOpenChange: (isOpen: boolean) => void;
  onLineOverride: (connectorId: string, overrides: LineOverrides, mode: 'replace') => void;
  onToast: (message: string, isError?: boolean) => void;
}

export function PresetListView({
  presets,
  activePresetId,
  selectionState,
  selectedLineData,
  presetEditMode,
  isNewPreset,
  onAddPreset,
  onActivatePreset,
  onUpdatePreset,
  onDeletePreset,
  onPresetEditModeChange,
  onPopoverOpenChange,
  onLineOverride,
  onToast,
}: PresetListViewProps) {
  const sortedPresets = [...presets].sort((a, b) => a.order - b.order);
  const seedPresets = sortedPresets.filter((preset) => preset.builtin);
  const userPresets = sortedPresets.filter((preset) => !preset.builtin);
  const activePreset =
    sortedPresets.find((preset) => preset.id === activePresetId) ?? sortedPresets[0] ?? null;

  // 선 편집 모드에서 chip 토글 표시:
  // - 선이 사용 중인 preset과 동일하고 visual override(hex/marker/dash)가 없으면 그 preset 토글 활성
  // - visual override가 있으면 모든 토글 해제 (label만 다른 경우는 chip 유지 — 가이드 §6.6)
  // - 그 외(편집 모드 아님)는 글로벌 activePresetId 기준
  // hasVisualStyleOverrides는 @shared/domain/line-style에서 import.

  const connectedLineData = selectionState.kind === 'two-frames'
    ? selectedLineData
    : null;
  const isConnectedTwoFrameLineEdit = selectionState.kind === 'two-frames'
    && selectionState.alreadyConnected
    && Boolean(selectionState.existingConnectorId)
    && Boolean(connectedLineData);
  // 선 편집 모드 여부 — single-line 또는 alreadyConnected two-frames에서 자동 진입
  const isLineEditMode = selectionState.kind === 'single-line' || isConnectedTwoFrameLineEdit;
  const lineData: LineData | null = selectionState.kind === 'single-line'
    ? selectedLineData
    : (isConnectedTwoFrameLineEdit ? connectedLineData : null);
  const connectorId = selectionState.kind === 'single-line'
    ? selectionState.line.connectorId
    : (isConnectedTwoFrameLineEdit ? selectionState.existingConnectorId ?? '' : '');
  const isBuiltinActivePreset = !isLineEditMode && Boolean(activePreset?.builtin);
  const isCustomActivePreset = !isLineEditMode && activePreset !== null && !activePreset.builtin;

  // chip 토글 표시용 활성 id.
  // 선 편집 모드: 선의 presetId (단, style override 있으면 null)
  // 그 외: 글로벌 activePresetId
  const chipActivePresetId: string | null = isLineEditMode
    ? (lineData && !hasVisualStyleOverrides(lineData.overrides) ? lineData.presetId : null)
    : activePresetId;
  // 커스텀 프리셋은 자동 편집 모드 (별도 [수정] 버튼 없이 즉시 편집 가능).
  // 신규 프리셋(isNewPreset)도 preset-edit 모드 그대로.
  const isPresetEditActive = isCustomActivePreset || (!isBuiltinActivePreset && presetEditMode === 'preset-edit');

  // 변경 dirty 추적 — [수정 완료] 버튼 노출 조건.
  // chip 활성 변경 시 자동 리셋.
  const [isDirty, setIsDirty] = useState(false);
  useEffect(() => {
    setIsDirty(false);
  }, [activePresetId]);

  useEffect(() => {
    // builtin 활성 시 preset-edit 잔재가 있으면 use로 정리
    if (!isLineEditMode && isBuiltinActivePreset && presetEditMode === 'preset-edit' && !isNewPreset) {
      onPresetEditModeChange('use');
    }
    // 커스텀 활성 시 자동 preset-edit 모드 진입
    if (isCustomActivePreset && presetEditMode !== 'preset-edit') {
      onPresetEditModeChange('preset-edit');
    }
  }, [isBuiltinActivePreset, isCustomActivePreset, isLineEditMode, isNewPreset, onPresetEditModeChange, presetEditMode]);

  // 카드 B 컨텐츠가 모드 전환으로 줄어드는데 ResizeObserver가 stale로 stuck되는 케이스 보강.
  // 추가 프리셋 → 기본 프리셋 전환 시 plugin window 높이가 안 줄어드는 버그 fix.
  // RAF로 layout settle 후 window resize event를 dispatch해서 panel 재측정 강제.
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      window.dispatchEvent(new Event('resize'));
    });
    return () => cancelAnimationFrame(id);
  }, [activePresetId, presetEditMode, isNewPreset, isLineEditMode]);

  // 카드 B 헤더 타이틀 및 버튼 상태 결정
  let cardBTitle: string;
  let showDeleteBtn: boolean;
  let showDoneBtn: boolean;

  if (isLineEditMode) {
    cardBTitle = '선택된 선';
    showDeleteBtn = false;
    showDoneBtn = false;
  } else if (isNewPreset && presetEditMode === 'preset-edit') {
    // 신규 프리셋: [선택 완료] 항상 표시
    cardBTitle = '새 프리셋';
    showDeleteBtn = true;
    showDoneBtn = true;
  } else if (isCustomActivePreset) {
    // 커스텀 프리셋: [삭제] 항상, [수정 완료]는 dirty일 때만
    cardBTitle = '선택된 프리셋';
    showDeleteBtn = true;
    showDoneBtn = isDirty;
  } else {
    // 디폴트(builtin) 프리셋
    cardBTitle = '선택된 프리셋';
    showDeleteBtn = false;
    showDoneBtn = false;
  }

  const isEditable = isLineEditMode || isPresetEditActive;

  const resolveParentPreset = (targetLineData: LineData | null): Preset | null => {
    if (!targetLineData) return null;
    const fromList = sortedPresets.find((preset) => preset.id === targetLineData.presetId);
    if (fromList) return fromList;

    // 런타임 방어: 완전한 LineData가 아니면 프리셋 기준 비교를 중단한다.
    if ((targetLineData as { _complete?: unknown })._complete !== true) return null;

    const seedPreset = SEED_PRESETS.find((preset) => preset.id === targetLineData.presetId);
    return seedPreset ? { ...seedPreset } : null;
  };

  // 선 편집 모드에서 StyleBlock이 사용할 가상 Preset 구성
  // 오버라이드 값이 있으면 해당 값을, 없으면 프리셋 기본값으로 표시
  let cardBPreset: Preset | null = activePreset;
  if (isLineEditMode && lineData) {
    const ov = lineData.overrides;
    const parentPreset = resolveParentPreset(lineData);
    if (!parentPreset) {
      cardBPreset = null;
    } else {
      cardBPreset = {
        ...parentPreset,
        ...(ov?.hex !== undefined ? { hex: ov.hex } : {}),
        ...(ov?.startMarker !== undefined ? { startMarker: ov.startMarker } : {}),
        ...(ov?.endMarker !== undefined ? { endMarker: ov.endMarker } : {}),
        ...(ov?.dashPattern !== undefined ? { dashPattern: ov.dashPattern } : {}),
        ...(ov?.label !== undefined ? { defaultLabel: ov.label } : {}),
      };
    }
  }

  // 선 편집 모드 update → replace 모델 (PR 3, 가이드 §6.4).
  // parent preset 기준으로 deriveLineOverrides가 차이만 추출.
  // parent 값으로 되돌리면 override key가 자연스럽게 사라짐 (잔류 버그 해결).
  const handleLineStyleUpdate = (updatedPreset: Preset) => {
    if (!isLineEditMode || !lineData || !connectorId) return;
    const parentPreset = resolveParentPreset(lineData);
    if (!parentPreset) {
      onToast('기준 프리셋을 찾을 수 없어요. 선을 다시 선택해 주세요.', true);
      return;
    }
    const nextStyle: LineStyle = {
      hex: updatedPreset.hex,
      startMarker: updatedPreset.startMarker,
      endMarker: updatedPreset.endMarker,
      dashPattern: updatedPreset.dashPattern,
      label: updatedPreset.defaultLabel,
    };
    const nextOverrides = deriveLineOverrides(parentPreset, nextStyle);
    onLineOverride(connectorId, nextOverrides, 'replace');
  };

  return (
    <div class="view-list">
      {/* ── 카드 A: 프리셋 목록 ── */}
      <div class="chips-section">
        <div class="chips-header">
          <span class="chips-header-label">프리셋</span>
          <button
            type="button"
            class="chips-add btn-pill-text"
            onClick={onAddPreset}
            title={COPY.btnAddPreset}
            aria-label={COPY.btnAddPreset}
          >
            추가
          </button>
        </div>
        <div class="chips-row">
          {seedPresets.map((preset) => (
            <PresetChip
              key={preset.id}
              preset={preset}
              active={preset.id === chipActivePresetId}
              onClick={() => onActivatePreset(preset.id)}
            />
          ))}
        </div>
        {userPresets.length > 0 && (
          <>
            <div class="chips-divider" />
            <div class="chips-row">
              {userPresets.map((preset) => (
                <PresetChip
                  key={preset.id}
                  preset={preset}
                  active={preset.id === chipActivePresetId}
                  onClick={() => onActivatePreset(preset.id)}
                />
              ))}
            </div>
          </>
        )}
      </div>

      {/* ── 카드 B: 선택된 프리셋 / 선택된 선 ── */}
      {cardBPreset && (
        <div class="style-block-card">
          <div class="style-block-card-header">
            <span class="style-block-card-title">{cardBTitle}</span>
            {(showDeleteBtn || showDoneBtn) && (
              <div class="style-block-card-actions">
                {showDeleteBtn && (
                  <button
                    type="button"
                    class="style-block-header-btn btn-pill-text"
                    onClick={() => onDeletePreset(cardBPreset.id)}
                    aria-label="프리셋 삭제"
                  >
                    {COPY.btnDelete}
                  </button>
                )}
                {showDoneBtn && (
                  <button
                    type="button"
                    class="style-block-header-btn btn-pill-text-primary"
                    onClick={() => {
                      setIsDirty(false);
                      // 신규 프리셋은 [선택 완료] → use 모드로. 그 외는 dirty 리셋만.
                      if (isNewPreset) onPresetEditModeChange('use');
                    }}
                    aria-label={isNewPreset ? '선택 완료' : '수정 완료'}
                  >
                    {isNewPreset ? '선택 완료' : '수정 완료'}
                  </button>
                )}
              </div>
            )}
          </div>
          {isBuiltinActivePreset && (
            <p class="style-block-card-description">기본 프리셋은 라벨만 바꿀 수 있어요.</p>
          )}
          <StyleBlock
            preset={cardBPreset}
            readonly={!isEditable}
            // 라벨은 builtin 프리셋이든 선 편집 모드든 항상 변경 가능
            labelEditable={true}
            liveLabelUpdate={isLineEditMode}
            // 디폴트(builtin) 사용 모드에선 색·마커 그룹 + 프리셋 이름 둘 다 숨김
            showLineStyle={!isBuiltinActivePreset}
            showPresetName={!isLineEditMode && !isBuiltinActivePreset}
            // 신규 프리셋이면 색→마커→이름→라벨 순서, 기존이면 라벨이 색 위로
            isNewPreset={isNewPreset && !isLineEditMode}
            // PR 8 (가이드 §6.6): 선 편집 모드 + label override 있을 때만 dot badge.
            labelOverridden={isLineEditMode && hasLabelOverride(lineData?.overrides)}
            onPopoverOpenChange={onPopoverOpenChange}
            onUpdate={(updated) => {
              if (isLineEditMode) {
                handleLineStyleUpdate(updated);
              } else {
                setIsDirty(true);
                onUpdatePreset(updated);
              }
            }}
          />
        </div>
      )}
    </div>
  );
}
