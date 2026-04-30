/**
 * JamFlow — UI Entry (Preact)
 * App-level state + main/plugin message bridge.
 */

import { render } from 'preact';
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { version as PACKAGE_VERSION } from '../../package.json';
import type { LineData, MainToUI, Preset, SeedState, SelectionState, UIToMain } from '../shared/types';
import { applyMainToUIMessage } from './message-handler';
import type { MainToUIContext } from './message-handler';
import { AppView, PasswordGate } from './components';
import { resolvePresetClickAction, useConnectRequest, useKeyboardShortcuts, usePresetEditing, useToastQueue } from './hooks';

declare const __PLUGIN_VERSION__: string;

const PLUGIN_VERSION =
  typeof __PLUGIN_VERSION__ === 'undefined' ? PACKAGE_VERSION : __PLUGIN_VERSION__;
const UI_WIDTH = 290;
const UI_MIN_HEIGHT = 150;
const UI_MAX_HEIGHT = 900;

function clampHeight(height: number): number {
  return Math.max(UI_MIN_HEIGHT, Math.min(UI_MAX_HEIGHT, Math.round(height)));
}

function postMsg(msg: UIToMain): void {
  parent.postMessage({ pluginMessage: msg }, '*');
}

function App() {
  const [presets, setPresets] = useState<Preset[]>([]);
  const [activePresetId, setActivePresetId] = useState<string | null>(null);
  const [selectionState, setSelectionState] = useState<SelectionState>({ kind: 'empty' });
  const [lineDataByConnector, setLineDataByConnector] = useState<Record<string, LineData>>({});
  const [onboardingDismissed, setOnboardingDismissed] = useState(true);
  // password gate: init 메시지 받기 전엔 false. 받아서 true면 본 panel, false면 PasswordGate.
  // null 단계(init 미수신) 동안 잠깐 빈 화면 — 깜박임 방지 위해 false로 시작.
  const [unlocked, setUnlocked] = useState(false);
  const handleUnlock = useCallback(() => {
    setUnlocked(true);
    postMsg({ type: 'set-unlocked', unlocked: true });
  }, []);
  const [orphanCount, setOrphanCount] = useState(0);
  const [seedState, setSeedState] = useState<SeedState | null>(null);
  const [presetEditMode, setPresetEditMode] = useState<'use' | 'preset-edit'>('use');
  const [isNewPreset, setIsNewPreset] = useState(false);
  const [pluginVersion] = useState(PLUGIN_VERSION);
  const [activePopovers, setActivePopovers] = useState(0);
  const lastResizeHeightRef = useRef<number | null>(null);
  const scheduleResizeMeasureRef = useRef<() => void>(() => {});
  const { toasts, showToast } = useToastQueue();
  const {
    deleteConfirm, handleAddPreset, handleDeleteCancel, handleDeleteConfirm, handleDeletePreset,
  } = usePresetEditing(postMsg);
  const handlePresetEditModeChange = useCallback((mode: 'use' | 'preset-edit') => {
    setPresetEditMode(mode);
    setIsNewPreset(false);
  }, []);
  const handleAddPresetAndEdit = useCallback(() => {
    setPresetEditMode('preset-edit');
    setIsNewPreset(true);
    handleAddPreset();
  }, [handleAddPreset]);

  const sendConnectRequest = useCallback((requestId: string) => {
    postMsg({ type: 'connect-frames', requestId });
  }, []);
  const sendReapplyRequest = useCallback((connectorId: string, presetId: string) => {
    postMsg({ type: 'reapply-preset-to-line', connectorId, presetId });
  }, []);
  const { resetConnecting, startConnect } = useConnectRequest(
    selectionState,
    activePresetId,
    sendConnectRequest,
    sendReapplyRequest,
  );

  const handlePresetClick = useCallback((presetId: string) => {
    const action = resolvePresetClickAction(selectionState, presetId);
    if (!action) return;
    if (action.type === 'set-active-preset') {
      setIsNewPreset(false);
      setActivePresetId(action.presetId);
    }
    postMsg(action);
  }, [selectionState]);

  const handleUpdatePreset = useCallback((preset: Preset) => {
    postMsg({ type: 'update-preset', preset });
  }, []);

  const handleLineOverrideUpdate = useCallback((connectorId: string, overrides: NonNullable<LineData['overrides']>, mode: 'replace' = 'replace') => {
    postMsg({ type: 'update-line', connectorId, overrides, mode });
  }, []);

  const handleDismissOnboarding = useCallback(() => {
    setOnboardingDismissed(true);
    postMsg({ type: 'dismiss-onboarding' });
  }, []);

  const handleCleanOrphans = useCallback(() => {
    postMsg({ type: 'clean-orphans' });
    setOrphanCount(0);
  }, []);

  const handlePopoverOpenChange = useCallback((isOpen: boolean) => {
    setActivePopovers((prev) => Math.max(0, prev + (isOpen ? 1 : -1)));
  }, []);

  useKeyboardShortcuts({ enabled: true, presets, onActivatePreset: handlePresetClick, onConnect: startConnect });

  useEffect(() => {
    let rafId = 0;
    const measureAndPost = () => {
      rafId = 0;
      const panel = document.querySelector('.panel') as HTMLElement | null;
      const rawHeight = panel?.scrollHeight ?? document.documentElement.scrollHeight;
      const nextHeight = clampHeight(rawHeight);
      if (lastResizeHeightRef.current === nextHeight) return;
      lastResizeHeightRef.current = nextHeight;
      postMsg({ type: 'resize', width: UI_WIDTH, height: nextHeight });
    };
    const scheduleMeasure = () => {
      if (rafId) return;
      rafId = requestAnimationFrame(measureAndPost);
    };
    scheduleResizeMeasureRef.current = scheduleMeasure;

    scheduleMeasure();

    const resizeObserver = new ResizeObserver(() => {
      scheduleMeasure();
    });
    const panel = document.querySelector('.panel') as HTMLElement | null;
    if (panel) resizeObserver.observe(panel);
    resizeObserver.observe(document.body);

    window.addEventListener('resize', scheduleMeasure);

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      scheduleResizeMeasureRef.current = () => {};
      resizeObserver.disconnect();
      window.removeEventListener('resize', scheduleMeasure);
    };
  }, []);

  useEffect(() => {
    if (!presets.length) return;
    if (activePresetId && presets.some((preset) => preset.id === activePresetId)) return;
    postMsg({ type: 'set-active-preset', presetId: presets[0].id });
  }, [activePresetId, presets]);

  useEffect(() => {
    const msgCtx: MainToUIContext = {
      postMsg,
      setPresets,
      setActivePresetId,
      setOnboardingDismissed,
      setUnlocked,
      setSelectionState,
      setPresetEditMode,
      setIsNewPreset,
      setLineDataByConnector,
      setOrphanCount,
      setSeedState,
      showToast,
      resetConnecting,
      handleDismissOnboarding,
    };

    const handler = (event: MessageEvent) => {
      const msg: MainToUI = event.data?.pluginMessage;
      if (!msg) return;
      applyMainToUIMessage(msg, msgCtx);
    };

    window.addEventListener('message', handler);
    postMsg({ type: 'ui-ready' });
    return () => window.removeEventListener('message', handler);
  }, [resetConnecting, showToast, handleDismissOnboarding]);

  const selectedLineConnectorId = selectionState.kind === 'single-line'
    ? selectionState.line.connectorId
    : (
      selectionState.kind === 'two-frames'
        && selectionState.alreadyConnected
        && selectionState.existingConnectorId
        ? selectionState.existingConnectorId
        : null
    );
  const selectedLineData = selectedLineConnectorId
    ? (lineDataByConnector[selectedLineConnectorId] ?? null)
    : null;

  const appViewProps = {
    activePresetId, deleteConfirm, onboardingDismissed, orphanCount,
    pluginVersion, presets, seedState, selectionState, toasts,
    selectedLineData,
    presetEditMode, isNewPreset, activePopovers,
    onAddPreset: handleAddPresetAndEdit, onCleanOrphans: handleCleanOrphans,
    onDeleteCancel: handleDeleteCancel, onDeleteConfirm: handleDeleteConfirm, onDeletePreset: handleDeletePreset,
    onPresetClick: handlePresetClick, onUpdatePreset: handleUpdatePreset,
    onRemoveSeed: () => postMsg({ type: 'remove-seed' }),
    onPresetEditModeChange: handlePresetEditModeChange,
    onPopoverOpenChange: handlePopoverOpenChange,
    onLineOverride: handleLineOverrideUpdate,
    onToast: showToast,
  };

  if (!unlocked) {
    return <PasswordGate onUnlock={handleUnlock} />;
  }

  return <AppView {...appViewProps} />;
}

const root = document.getElementById('root');
if (root) {
  render(<App />, root);
}
