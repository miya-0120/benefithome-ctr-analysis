import type { UIToMain, UIToMainMaintenance } from '@shared/types';
import {
  broadcastSeedState,
  handleConnectFrames,
  handleLineOverride,
  handleRequestLineData,
  handleReapplyPresetToLine,
  handleRemoveSeed,
  handleRevealSeedPage,
  handleSetConnectorMagnet,
} from './connect-controller';
import {
  handleDeletePreset,
  handleReorderPresets,
  handleResetToSeeds,
  handleSavePreset,
  handleSetActivePreset,
  handleUpdatePreset,
} from './preset-controller';
import {
  handleCleanOrphans,
  handleDismissOnboarding,
  handleSetUnlocked,
  handleToggleLabel,
} from './stale-controller';
import { handleSelectionDetailRequest } from './selection-controller';
import { runMaintenance } from './maintenance/action-runner';
import { runCurrentRepair } from './maintenance/current-repair';
import { runCurrentMirrorCleanup, runAllPagesMirrorCleanup } from './maintenance/mirror-cleanup';
import { runAllPagesRepair, runAllPagesStaleCleanup } from './maintenance/all-pages-repair';
import { runRefreshSeedCache } from './maintenance/seed-cache-refresh';

export async function routeUIMessage(msg: UIToMain | UIToMainMaintenance): Promise<void> {
  switch (msg.type) {
    case 'resize':
      figma.ui.resize(msg.width, msg.height);
      break;

    // PR-7: 'ui-ready'는 plugin-main.handleUIMessage가 router 진입 전 직접 처리.
    // routeUIMessage는 외부 UI 메시지 dispatch만 담당한다.

    case 'connect-frames':
      await handleConnectFrames(msg);
      break;

    case 'set-active-preset':
      await handleSetActivePreset(msg.presetId);
      break;

    case 'save-preset':
      await handleSavePreset(msg.preset);
      break;

    case 'update-preset':
      await handleUpdatePreset(msg.preset);
      break;

    case 'delete-preset':
      await handleDeletePreset(msg.presetId);
      break;

    case 'reorder-presets':
      await handleReorderPresets(msg.orderedIds);
      break;

    case 'clean-orphans':
      await handleCleanOrphans();
      break;

    case 'set-connector-magnet':
      await handleSetConnectorMagnet(msg.connectorId, msg.endpoint, msg.magnet);
      break;

    case 'toggle-label':
      await handleToggleLabel(msg.enabled);
      break;

    case 'dismiss-onboarding':
      await handleDismissOnboarding();
      break;

    case 'set-unlocked':
      await handleSetUnlocked(msg.unlocked);
      break;

    case 'reset-to-seeds':
      await handleResetToSeeds();
      break;

    case 'close':
      figma.closePlugin();
      break;

    case 'request-seed-status':
      await broadcastSeedState();
      break;

    case 'remove-seed':
      await handleRemoveSeed();
      break;

    case 'reveal-seed-page':
      handleRevealSeedPage();
      break;

    case 'update-line':
      await handleLineOverride(msg.connectorId, msg.overrides, msg.mode);
      break;

    case 'reapply-preset-to-line':
      await handleReapplyPresetToLine(msg.connectorId, msg.presetId);
      break;

    case 'request-line-data':
      await handleRequestLineData(msg.connectorId);
      break;

    case 'request-selection-detail':
      handleSelectionDetailRequest(msg.selectionSeq);
      break;

    // P2-9: maintenance actions
    case 'request-maintenance-current-repair':
      await runMaintenance('current-repair', () => runCurrentRepair());
      break;

    case 'request-maintenance-current-mirror-cleanup':
      await runMaintenance('current-mirror-cleanup', () => runCurrentMirrorCleanup());
      break;

    case 'request-maintenance-all-pages-repair':
      if (!(msg as { type: 'request-maintenance-all-pages-repair'; ack: true }).ack) {
        figma.ui.postMessage({ type: 'maintenance-error', kind: 'all-pages-repair', reason: 'needs-ack', message: '무거운 작업이에요. ack: true를 포함해 요청해 주세요.' });
        break;
      }
      await runMaintenance('all-pages-repair', () => runAllPagesRepair());
      break;

    case 'request-maintenance-all-pages-mirror-cleanup':
      if (!(msg as { type: 'request-maintenance-all-pages-mirror-cleanup'; ack: true }).ack) {
        figma.ui.postMessage({ type: 'maintenance-error', kind: 'all-pages-mirror-cleanup', reason: 'needs-ack', message: '무거운 작업이에요. ack: true를 포함해 요청해 주세요.' });
        break;
      }
      await runMaintenance('all-pages-mirror-cleanup', () => runAllPagesMirrorCleanup());
      break;

    case 'request-maintenance-all-pages-stale-cleanup':
      if (!(msg as { type: 'request-maintenance-all-pages-stale-cleanup'; ack: true }).ack) {
        figma.ui.postMessage({ type: 'maintenance-error', kind: 'all-pages-stale-cleanup', reason: 'needs-ack', message: '무거운 작업이에요. ack: true를 포함해 요청해 주세요.' });
        break;
      }
      await runMaintenance('all-pages-stale-cleanup', () => runAllPagesStaleCleanup());
      break;

    case 'request-maintenance-refresh-seed-cache':
      await runMaintenance('refresh-seed-cache', () => runRefreshSeedCache());
      break;

    default: {
      // PR 6 (가이드 §9.3): unknown 메시지를 silent ignore하지 않음. log + UI 에러 보고.
      const unknownMsg = msg as { type?: string };
      console.error('[JamFlow] routeUIMessage: unknown message type', unknownMsg.type, unknownMsg);
      figma.ui.postMessage({
        type: 'error',
        message: `알 수 없는 메시지 타입: ${unknownMsg.type ?? 'undefined'}`,
      });
      break;
    }
  }
}
