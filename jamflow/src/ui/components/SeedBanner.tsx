import { COPY } from '@shared/copy';
import type { SeedState } from '../../shared/types';

interface SeedBannerProps {
  seedState: SeedState | null;
  onRemoveSeed: () => void;
}

export function SeedBanner({ seedState, onRemoveSeed }: SeedBannerProps) {
  if (seedState === 'missing') {
    return (
      <div class="banner banner-warning">
        <div class="banner-body">
          <div class="banner-content">
            <div class="banner-title">{COPY.seedBannerTitle}</div>
            <div class="banner-desc">
              <span style={{ color: '#ECAC20' }}>{COPY.seedBannerBodyCta}</span>{' '}
              {COPY.seedBannerBodyLead}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (seedState === 'corrupt') {
    return (
      <div class="banner banner-danger">
        <div class="banner-body">
          <div class="banner-content">
            <div class="banner-title">{COPY.seedBannerCorruptTitle}</div>
            <div class="banner-desc">{COPY.seedBannerCorruptBody}</div>
          </div>
          <div class="banner-actions">
            <button class="btn-text" onClick={onRemoveSeed}>
              {COPY.btnReset}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return null;
}
