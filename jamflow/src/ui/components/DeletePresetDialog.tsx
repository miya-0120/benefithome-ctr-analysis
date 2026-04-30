interface DeletePresetDialogProps {
  presetName?: string;
  onCancel: () => void;
  onConfirm: () => void;
}

export function DeletePresetDialog({ presetName, onCancel, onConfirm }: DeletePresetDialogProps) {
  return (
    <div class="dialog-overlay" onClick={onCancel}>
      <div class="dialog" onClick={(e) => e.stopPropagation()}>
        <div class="dialog-title">
          "{presetName}" 프리셋을 지울까요?
        </div>
        <div class="dialog-body">지우면 되돌릴 수 없어요.</div>
        <div class="dialog-actions">
          <button class="btn-secondary" onClick={onCancel}>취소</button>
          <button class="btn-danger" onClick={onConfirm}>지우기</button>
        </div>
      </div>
    </div>
  );
}
