import type { ConnectorMagnet } from '../../shared/types';
import { FrameCard } from './FrameCard';

type MiniPreviewMode = 'two-frames' | 'single-line';
type EdgePosition = 'top' | 'right' | 'bottom' | 'left';

interface FrameMagnetState {
  top: boolean;
  right: boolean;
  bottom: boolean;
  left: boolean;
}

interface MiniPreviewProps {
  mode: MiniPreviewMode;
  fromName: string;
  toName: string;
  color: string;
  startMagnet?: ConnectorMagnet;
  endMagnet?: ConnectorMagnet;
  onMagnetChange?: (endpoint: 'start' | 'end', magnet: ConnectorMagnet) => void;
}

function magnetToState(magnet: ConnectorMagnet | undefined): FrameMagnetState {
  return {
    top: magnet === 'TOP',
    right: magnet === 'RIGHT',
    bottom: magnet === 'BOTTOM',
    left: magnet === 'LEFT',
  };
}

function edgeToMagnet(position: EdgePosition): ConnectorMagnet {
  if (position === 'top') return 'TOP';
  if (position === 'right') return 'RIGHT';
  if (position === 'bottom') return 'BOTTOM';
  return 'LEFT';
}

export function MiniPreview({
  mode,
  fromName,
  toName,
  color,
  startMagnet,
  endMagnet,
  onMagnetChange,
}: MiniPreviewProps) {
  const interactive = mode === 'single-line';
  const fromMagnets = magnetToState(startMagnet);
  const toMagnets = magnetToState(endMagnet);

  return (
    <div class="mini-preview">
      <FrameCard
        name={fromName}
        magnets={fromMagnets}
        interactive={interactive}
        onMagnetClick={(position) => {
          if (!interactive) return;
          onMagnetChange?.('start', edgeToMagnet(position));
        }}
      />

      <div class="mini-arrow" aria-hidden="true">
        <svg width="40" height="60" viewBox="0 0 40 60" fill="none">
          <line x1="4" y1="30" x2="32" y2="30" stroke={color} stroke-width="2" />
          <path d="M30 25L36 30L30 35" stroke={color} stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </div>

      <FrameCard
        name={toName}
        magnets={toMagnets}
        interactive={interactive}
        onMagnetClick={(position) => {
          if (!interactive) return;
          onMagnetChange?.('end', edgeToMagnet(position));
        }}
      />
    </div>
  );
}
