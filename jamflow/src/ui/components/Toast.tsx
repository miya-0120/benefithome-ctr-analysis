import type { ToastState } from '../types';

interface ToastProps {
  toast: ToastState;
}

interface ToastContainerProps {
  toasts: ToastState[];
}

export function Toast({ toast }: ToastProps) {
  return (
    <div class={`toast ${toast.isError ? 'toast-error' : 'toast-success'}`}>
      {toast.message}
    </div>
  );
}

export function ToastContainer({ toasts }: ToastContainerProps) {
  return (
    <div class="toast-container">
      {toasts.map((toast) => (
        <Toast key={toast.id} toast={toast} />
      ))}
    </div>
  );
}
