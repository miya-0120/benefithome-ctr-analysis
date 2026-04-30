type EdgePosition = 'top' | 'right' | 'bottom' | 'left';

interface MagnetDotProps {
  position: EdgePosition;
  active: boolean;
  interactive: boolean;
  onClick?: () => void;
}

export function MagnetDot({
  position,
  active,
  interactive,
  onClick,
}: MagnetDotProps) {
  const handleClick = interactive ? onClick : undefined;
  return (
    <span
      class={`magnet-dot-edge ${position}${active ? ' active' : ''}${interactive ? ' interactive' : ''}`}
      onClick={handleClick}
    />
  );
}
