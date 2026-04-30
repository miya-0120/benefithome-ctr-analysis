import { getHintText } from '../hooks';
import type { LineData, Preset, SeedState, SelectionState } from '../../shared/types';
import type { ToastState } from '../types';
import { DeletePresetDialog } from './DeletePresetDialog';
import { PanelHeader } from './PanelHeader';
import { PresetListView } from './PresetListView';
import { StatusBanners } from './StatusBanners';
import { ToastContainer } from './Toast';
import { MiniPreview } from './MiniPreview';

interface AppViewProps {
  activePresetId: string | null;
  deleteConfirm: string | null;
  onboardingDismissed: boolean;
  orphanCount: number;
  pluginVersion: string;
  presets: Preset[];
  seedState: SeedState | null;
  selectionState: SelectionState;
  selectedLineData: LineData | null;
  toasts: ToastState[];
  presetEditMode: 'use' | 'preset-edit';
  isNewPreset: boolean;
  activePopovers: number;
  onAddPreset: () => void;
  onCleanOrphans: () => void;
  onDeleteCancel: () => void;
  onDeleteConfirm: () => void;
  onDeletePreset: (presetId: string) => void;
  onPresetClick: (presetId: string) => void;
  onUpdatePreset: (preset: Preset) => void;
  onRemoveSeed: () => void;
  onPresetEditModeChange: (mode: 'use' | 'preset-edit') => void;
  onPopoverOpenChange: (isOpen: boolean) => void;
  onLineOverride: (connectorId: string, overrides: NonNullable<LineData['overrides']>, mode: 'replace') => void;
  onToast: (message: string, isError?: boolean) => void;
}

export function AppView({
  activePresetId,
  deleteConfirm,
  onboardingDismissed,
  orphanCount,
  pluginVersion,
  presets,
  seedState,
  selectionState,
  selectedLineData,
  toasts,
  presetEditMode,
  isNewPreset,
  activePopovers,
  onAddPreset,
  onCleanOrphans,
  onDeleteCancel,
  onDeleteConfirm,
  onDeletePreset,
  onPresetClick,
  onUpdatePreset,
  onRemoveSeed,
  onPresetEditModeChange,
  onPopoverOpenChange,
  onLineOverride,
  onToast,
}: AppViewProps) {
  const sortedPresets = [...presets].sort((a, b) => a.order - b.order);
  const activePreset =
    sortedPresets.find((preset) => preset.id === activePresetId) ?? sortedPresets[0] ?? null;
  const singleLineColor =
    selectionState.kind === 'single-line'
      ? sortedPresets.find((preset) => preset.id === selectionState.line.presetId)?.hex ?? '#0D99FF'
      : '#0D99FF';

  const sendConnectorMagnet = (connectorId: string, endpoint: 'start' | 'end', magnet: 'AUTO' | 'TOP' | 'BOTTOM' | 'LEFT' | 'RIGHT' | 'CENTER') => {
    parent.postMessage({
      pluginMessage: { type: 'set-connector-magnet', connectorId, endpoint, magnet },
    }, '*');
  };

  // getHintText는 내부 로직용으로만 잔존 (UI 노출 없음 — v4.1 toolbar 폐기)
  void getHintText(selectionState, seedState);

  return (
    <div class={`panel${activePopovers > 0 ? ' popover-open' : ''}`} data-plugin-version={pluginVersion}>
      <PanelHeader />

      <StatusBanners
        seedState={seedState}
        onboardingDismissed={onboardingDismissed}
        orphanCount={orphanCount}
        onRemoveSeed={onRemoveSeed}
        onCleanOrphans={onCleanOrphans}
      />

      {selectionState.kind === 'two-frames' && activePreset && (
        <MiniPreview
          mode="two-frames"
          fromName={selectionState.fromName}
          toName={selectionState.toName}
          color={activePreset.hex}
          startMagnet={selectionState.startMagnet}
          endMagnet={selectionState.endMagnet}
        />
      )}
      {selectionState.kind === 'single-line' && (
        <MiniPreview
          mode="single-line"
          fromName={selectionState.fromName}
          toName={selectionState.toName}
          color={singleLineColor}
          startMagnet={selectionState.startMagnet}
          endMagnet={selectionState.endMagnet}
          onMagnetChange={(endpoint, magnet) =>
            sendConnectorMagnet(selectionState.line.connectorId, endpoint, magnet)}
        />
      )}

      {deleteConfirm && (
        <DeletePresetDialog
          presetName={presets.find((preset) => preset.id === deleteConfirm)?.name}
          onCancel={onDeleteCancel}
          onConfirm={onDeleteConfirm}
        />
      )}

      <PresetListView
        presets={presets}
        activePresetId={activePresetId}
        selectionState={selectionState}
        selectedLineData={selectedLineData}
        presetEditMode={presetEditMode}
        isNewPreset={isNewPreset}
        onAddPreset={onAddPreset}
        onActivatePreset={onPresetClick}
        onUpdatePreset={onUpdatePreset}
        onDeletePreset={onDeletePreset}
        onPresetEditModeChange={onPresetEditModeChange}
        onPopoverOpenChange={onPopoverOpenChange}
        onLineOverride={onLineOverride}
        onToast={onToast}
      />

      <ToastContainer toasts={toasts} />
    </div>
  );
}
