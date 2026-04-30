import { COPY } from '@shared/copy';
import type { SeedState } from '../../shared/types';
import { SeedBanner } from './SeedBanner';

interface StatusBannersProps {
  seedState: SeedState | null;
  onboardingDismissed: boolean;
  orphanCount: number;
  onRemoveSeed: () => void;
  onCleanOrphans: () => void;
}

export function StatusBanners({
  seedState,
  onboardingDismissed,
  orphanCount,
  onRemoveSeed,
  onCleanOrphans,
}: StatusBannersProps) {
  if (seedState === 'missing' || seedState === 'corrupt') {
    return <SeedBanner seedState={seedState} onRemoveSeed={onRemoveSeed} />;
  }

  if (seedState !== 'ready') return null;

  if (!onboardingDismissed) {
    return (
      <div class="banner banner-onboarding">
        <div class="banner-content">
          <div class="banner-title">이제 세팅이 끝났어요!</div>
          <div class="banner-desc">원하는 프리셋을 선택 후, Shift키를 누르고 연결할 프레임을 선택하면 돼요.</div>
        </div>
      </div>
    );
  }

  if (orphanCount > 0) {
    return (
      <div class="banner banner-warning">
        <div class="banner-content">
          <div class="banner-title">{COPY.staleBannerTitle(orphanCount)}</div>
          <div>{COPY.staleBannerBody}</div>
        </div>
        <div class="banner-actions">
          <button class="btn-text" onClick={onCleanOrphans}>{COPY.staleBtnCleanup}</button>
        </div>
      </div>
    );
  }

  return null;
}
