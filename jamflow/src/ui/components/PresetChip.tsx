import type { Preset } from '@shared/types';

interface PresetChipProps {
  preset: Preset;
  active: boolean;
  onClick: () => void;
  onContextMenu?: (e: MouseEvent) => void;
}

export function PresetChip({ preset, active, onClick, onContextMenu }: PresetChipProps) {
  return (
    <button
      type="button"
      class={`preset-chip ${active ? 'active' : ''}`.trim()}
      aria-pressed={active}
      onClick={onClick}
      onContextMenu={onContextMenu}
    >
      <span class="preset-chip-dot" style={{ backgroundColor: preset.hex }} />
      <span class="preset-chip-name">{preset.name}</span>
    </button>
  );
}
