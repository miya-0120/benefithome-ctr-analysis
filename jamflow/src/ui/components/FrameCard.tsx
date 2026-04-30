import { MagnetDot } from './MagnetDot';

type EdgePosition = 'top' | 'right' | 'bottom' | 'left';

interface FrameMagnetState {
  top: boolean;
  right: boolean;
  bottom: boolean;
  left: boolean;
}

interface FrameCardProps {
  name: string;
  magnets: FrameMagnetState;
  onMagnetClick?: (pos: EdgePosition) => void;
  interactive: boolean;
}

function truncateFrameName(name: string): string {
  const trimmed = name.trim() || 'Frame';
  if (trimmed.length <= 8) return trimmed;
  return `${trimmed.slice(0, 8)}…`;
}

export function FrameCard({
  name,
  magnets,
  onMagnetClick,
  interactive,
}: FrameCardProps) {
  const fullName = name.trim() || 'Frame';
  const shortName = truncateFrameName(fullName);

  return (
    <div class="mini-preview-frame">
      <span class="frame-name" title={fullName}>{shortName}</span>
      <MagnetDot
        position="top"
        active={magnets.top}
        interactive={interactive}
        onClick={() => onMagnetClick?.('top')}
      />
      <MagnetDot
        position="right"
        active={magnets.right}
        interactive={interactive}
        onClick={() => onMagnetClick?.('right')}
      />
      <MagnetDot
        position="bottom"
        active={magnets.bottom}
        interactive={interactive}
        onClick={() => onMagnetClick?.('bottom')}
      />
      <MagnetDot
        position="left"
        active={magnets.left}
        interactive={interactive}
        onClick={() => onMagnetClick?.('left')}
      />
    </div>
  );
}
