import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type { Preset, SelectionState, UIToMain } from '../shared/types';
import { COPY } from '@shared/copy';
import type { ToastState } from './types';

let toastIdCounter = 0;
let connectRequestCounter = 0;
const AUTO_CONNECT_DELAY_MS = 50;

export function useToastQueue() {
  const [toasts, setToasts] = useState<ToastState[]>([]);

  const showToast = useCallback((message: string, isError = false) => {
    const id = ++toastIdCounter;
    setToasts((prev) => [...prev, { message, isError, id }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((toast) => toast.id !== id));
    }, 3000);
  }, []);

  return { toasts, showToast };
}

export function useConnectRequest(
  selectionState: SelectionState,
  activePresetId: string | null,
  onConnectRequest: (requestId: string) => void,
  onReapplyRequest: (connectorId: string, presetId: string) => void,
) {
  const [isConnecting, setIsConnecting] = useState(false);
  const isConnectingRef = useRef(false);
  const activeRequestIdRef = useRef<string | null>(null);
  const autoConnectSchedulerRef = useRef<ReturnType<typeof createAutoConnectScheduler> | null>(null);
  const autoReapplySchedulerRef = useRef<ReturnType<typeof createAutoPresetReapplyScheduler> | null>(null);
  if (!autoConnectSchedulerRef.current) {
    autoConnectSchedulerRef.current = createAutoConnectScheduler();
  }
  if (!autoReapplySchedulerRef.current) {
    autoReapplySchedulerRef.current = createAutoPresetReapplyScheduler();
  }

  const resetConnecting = useCallback((requestId?: string) => {
    const activeRequestId = activeRequestIdRef.current;
    if (requestId && activeRequestId && requestId !== activeRequestId) return;

    activeRequestIdRef.current = null;
    isConnectingRef.current = false;
    setIsConnecting(false);
  }, []);

  const beginConnect = useCallback(() => {
    if (isConnectingRef.current || !canConnectSelection(selectionState)) return false;

    const requestId = `connect-${++connectRequestCounter}`;
    activeRequestIdRef.current = requestId;
    isConnectingRef.current = true;
    setIsConnecting(true);
    onConnectRequest(requestId);
    return true;
  }, [onConnectRequest, selectionState]);

  const startConnect = useCallback(() => {
    autoConnectSchedulerRef.current?.requestNow(selectionState, beginConnect);
  }, [beginConnect, selectionState]);

  useEffect(() => {
    const scheduler = autoConnectSchedulerRef.current;
    if (!scheduler) return;

    scheduler.update(selectionState, isConnecting, beginConnect);
    return () => scheduler.cancel();
  }, [beginConnect, isConnecting, selectionState]);

  useEffect(() => {
    const scheduler = autoReapplySchedulerRef.current;
    if (!scheduler) return;

    scheduler.update(selectionState, activePresetId, onReapplyRequest);
    return () => scheduler.cancel();
  }, [activePresetId, onReapplyRequest, selectionState]);

  return { isConnecting, resetConnecting, startConnect };
}

export function getAutoConnectKey(selectionState: SelectionState): string | null {
  if (selectionState.kind !== 'two-frames' || selectionState.alreadyConnected) return null;
  return `${selectionState.fromId}->${selectionState.toId}`;
}

export function createAutoConnectScheduler({
  delayMs = AUTO_CONNECT_DELAY_MS,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
}: {
  delayMs?: number;
  setTimer?: typeof setTimeout;
  clearTimer?: typeof clearTimeout;
} = {}) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let currentSelectionKey: string | null = null;
  let requestedSelectionKey: string | null = null;
  // 자동 연결 휴리스틱용: 직전 selection kind 추적.
  // single-frame → two-frames 트랜지션만 "클릭 누적"으로 간주해 자동 트리거.
  // 박스 드래그(empty → two-frames 또는 two-frames → 다른 two-frames)는 자동 트리거 skip.
  let prevSelectionKind: SelectionState['kind'] = 'empty';

  function cancel() {
    if (!timer) return;
    clearTimer(timer);
    timer = null;
  }

  function trackSelection(key: string | null) {
    if (currentSelectionKey === key) return;
    currentSelectionKey = key;
    requestedSelectionKey = null;
  }

  return {
    update(
      selectionState: SelectionState,
      isConnecting: boolean,
      startConnect: () => boolean,
    ) {
      const wasClickAccumulation =
        prevSelectionKind === 'single-frame' && selectionState.kind === 'two-frames';
      prevSelectionKind = selectionState.kind;

      const selectionKey = getAutoConnectKey(selectionState);
      cancel();
      trackSelection(selectionKey);

      if (!selectionKey || isConnecting || requestedSelectionKey === selectionKey) return;

      // 드래그 박스 선택은 자동 트리거 skip. 명시 "연결" 버튼은 requestNow가 처리.
      if (!wasClickAccumulation) return;

      timer = setTimer(() => {
        timer = null;
        if (currentSelectionKey !== selectionKey || requestedSelectionKey === selectionKey) return;
        if (startConnect()) requestedSelectionKey = selectionKey;
      }, delayMs);
    },
    requestNow(selectionState: SelectionState, startConnect: () => boolean) {
      const selectionKey = getAutoConnectKey(selectionState);
      cancel();
      trackSelection(selectionKey);

      if (!selectionKey) return false;
      const didStart = startConnect();
      if (didStart) requestedSelectionKey = selectionKey;
      return didStart;
    },
    cancel,
  };
}

export function getAutoReapplyTarget(
  selectionState: SelectionState,
  activePresetId: string | null,
): { connectorId: string; presetId: string } | null {
  if (
    selectionState.kind !== 'two-frames'
    || !selectionState.alreadyConnected
    || !selectionState.existingConnectorId
    || !activePresetId
  ) {
    return null;
  }
  if (selectionState.existingPresetId === activePresetId) return null;
  return {
    connectorId: selectionState.existingConnectorId,
    presetId: activePresetId,
  };
}

/**
 * preset chip 클릭 시 발송할 메시지를 결정하는 순수 함수.
 *
 * - single-line 선택: reapply-preset-to-line (connectorId 없으면 null)
 * - two-frames && alreadyConnected && existingConnectorId: reapply-preset-to-line (신규)
 * - 그 외: set-active-preset
 */
export function resolvePresetClickAction(
  selectionState: SelectionState,
  presetId: string,
):
  | { type: 'reapply-preset-to-line'; connectorId: string; presetId: string }
  | { type: 'set-active-preset'; presetId: string }
  | null {
  if (selectionState.kind === 'single-line') {
    const connectorId = selectionState.line.connectorId;
    if (!connectorId) return null;
    return { type: 'reapply-preset-to-line', connectorId, presetId };
  }

  if (
    selectionState.kind === 'two-frames'
    && selectionState.alreadyConnected
    && selectionState.existingConnectorId
  ) {
    return {
      type: 'reapply-preset-to-line',
      connectorId: selectionState.existingConnectorId,
      presetId,
    };
  }

  return { type: 'set-active-preset', presetId };
}


export function createAutoPresetReapplyScheduler({
  delayMs = AUTO_CONNECT_DELAY_MS,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
}: {
  delayMs?: number;
  setTimer?: typeof setTimeout;
  clearTimer?: typeof clearTimeout;
} = {}) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let currentReapplyKey: string | null = null;
  let requestedReapplyKey: string | null = null;

  function cancel() {
    if (!timer) return;
    clearTimer(timer);
    timer = null;
  }

  function trackReapplyKey(key: string | null) {
    if (currentReapplyKey === key) return;
    currentReapplyKey = key;
    requestedReapplyKey = null;
  }

  return {
    update(
      selectionState: SelectionState,
      activePresetId: string | null,
      requestReapply: (connectorId: string, presetId: string) => void,
    ) {
      const target = getAutoReapplyTarget(selectionState, activePresetId);
      const reapplyKey = target ? `${target.connectorId}->${target.presetId}` : null;
      cancel();
      trackReapplyKey(reapplyKey);

      if (!target || !reapplyKey || requestedReapplyKey === reapplyKey) return;

      timer = setTimer(() => {
        timer = null;
        if (currentReapplyKey !== reapplyKey || requestedReapplyKey === reapplyKey) return;
        requestReapply(target.connectorId, target.presetId);
        requestedReapplyKey = reapplyKey;
      }, delayMs);
    },
    cancel,
  };
}

interface KeyboardShortcutsOptions {
  enabled: boolean; presets: Preset[];
  onActivatePreset: (presetId: string) => void; onConnect: () => void;
}

/**
 * PR 3 가이드 §12.1: input/textarea/contenteditable focus 중 숫자키 단축키 차단.
 * 프리셋 이름·라벨 입력 중 숫자 입력 시 preset 전환되는 버그 방지.
 */
function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
  return target.isContentEditable;
}

export function useKeyboardShortcuts({
  enabled,
  presets,
  onActivatePreset,
  onConnect,
}: KeyboardShortcutsOptions) {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!enabled) return;
      if (isEditableTarget(e.target)) return;

      if (e.key >= '1' && e.key <= '9' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const idx = parseInt(e.key) - 1;
        const sorted = [...presets].sort((a, b) => a.order - b.order);
        if (idx < sorted.length) onActivatePreset(sorted[idx].id);
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        onConnect();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [enabled, presets, onActivatePreset, onConnect]);
}

export function getHintText(selectionState: SelectionState, seedState?: 'ready' | 'missing' | 'corrupt' | 'unknown' | null): string {
  if (seedState === 'missing' || seedState === 'corrupt') return COPY.hintNoSeed;

  switch (selectionState.kind) {
    case 'empty': return COPY.hintNoSelection;
    case 'single-frame': return COPY.hintOneFrame;
    case 'two-frames':
      return COPY.hintTwoFrames;
    case 'single-line': return COPY.hintLineSelected;
    case 'multi-lines': return COPY.hintLineSelected;
    case 'editing-label': return COPY.hintLineSelected;
    case 'multi-frames': return COPY.hintMultiFrames;
    case 'mixed': return COPY.hintMixed;
    case 'unsupported': return COPY.hintUnsupported;
    default: return COPY.hintNoSelection;
  }
}

export function canConnectSelection(selectionState: SelectionState): boolean {
  return selectionState.kind === 'two-frames' && !selectionState.alreadyConnected;
}

export function usePresetEditing(
  sendMessage: (message: UIToMain) => void,
) {
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);

  const handleAddPreset = useCallback(() => {
    sendMessage({
      type: 'save-preset',
      preset: {
        name: '새 프리셋',
        hex: '#888888',
        startMarker: 'circle',
        endMarker: 'line-arrow',
        defaultLabel: '',
        labelOnByDefault: false,
        builtin: false,
        dashPattern: 'solid',
      },
    });
  }, [sendMessage]);

  const handleDeletePreset = useCallback((presetId: string) => {
    setDeleteConfirm(presetId);
  }, []);

  const handleDeleteCancel = useCallback(() => {
    setDeleteConfirm(null);
  }, []);

  const handleDeleteConfirm = useCallback(() => {
    if (!deleteConfirm) return;
    sendMessage({ type: 'delete-preset', presetId: deleteConfirm });
    setDeleteConfirm(null);
  }, [deleteConfirm, sendMessage]);

  return {
    deleteConfirm,
    handleAddPreset,
    handleDeleteCancel,
    handleDeleteConfirm,
    handleDeletePreset,
  };
}
