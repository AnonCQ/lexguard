import { useEffect } from 'react';
import { AlertTriangle, X } from 'lucide-react';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  loading?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = '确认删除',
  cancelLabel = '取消',
  loading = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !loading) {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, loading, onCancel]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#141413]/45 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={() => {
        if (!loading) onCancel();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div
        className="bg-[#FAF9F5] border border-[#E5E2D7] rounded-xl max-w-md w-full p-6 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#FBF1F0] border border-[#ECC8C4] text-[#B42318] flex items-center justify-center shrink-0">
              <AlertTriangle className="w-4 h-4" />
            </div>
            <div>
              <h3
                id="confirm-dialog-title"
                className="font-editorial text-base font-semibold text-[#141413]"
              >
                {title}
              </h3>
              <p className="text-xs text-[#3D3D3A] mt-1.5 leading-relaxed">{description}</p>
            </div>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={onCancel}
            className="p-1 text-[#5E5C55] hover:text-[#141413] rounded-lg hover:bg-[#EFECE3] cursor-pointer disabled:opacity-50"
            aria-label="关闭确认弹窗"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex justify-end gap-2.5 pt-3 border-t border-[#E5E2D7]">
          <button
            type="button"
            disabled={loading}
            onClick={onCancel}
            className="px-4 py-2 text-xs font-medium text-[#3D3D3A] bg-[#FAF9F5] border border-[#D4D0C3] rounded-lg hover:bg-[#EFECE3] transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => void onConfirm()}
            className="px-4 py-2 text-xs font-medium text-[#FAF9F5] bg-[#B42318] rounded-lg hover:bg-[#961D14] transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            {loading ? '正在处理...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
