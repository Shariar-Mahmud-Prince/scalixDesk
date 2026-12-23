import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Download, Trash2, X } from 'lucide-react';
import type { TaskAttachmentDTO } from '../../types';
import { resolveMediaUrl } from '../../lib/api';
import { formatRelativeTime } from '../../lib/format';
import { Avatar } from './Avatar';
import { useDialogFocus } from '../../lib/useDialogFocus';

interface ImageLightboxProps {
  attachments: TaskAttachmentDTO[];
  activeIndex: number | null;
  onClose: () => void;
  onChangeIndex: (nextIndex: number) => void;
  onDelete?: (attachment: TaskAttachmentDTO) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function ImageLightbox({
  attachments,
  activeIndex,
  onClose,
  onChangeIndex,
  onDelete,
}: ImageLightboxProps) {
  const isOpen = activeIndex !== null && activeIndex >= 0 && activeIndex < attachments.length;
  const dialogRef = useDialogFocus(isOpen, onClose);
  const current = isOpen ? attachments[activeIndex] : null;

  useEffect(() => {
    if (!isOpen || activeIndex === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' && attachments.length > 1) {
        onChangeIndex((activeIndex - 1 + attachments.length) % attachments.length);
      } else if (e.key === 'ArrowRight' && attachments.length > 1) {
        onChangeIndex((activeIndex + 1) % attachments.length);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, activeIndex, attachments.length, onClose, onChangeIndex]);

  if (!isOpen || !current || activeIndex === null) return null;

  const hasMultiple = attachments.length > 1;
  const goPrev = () => onChangeIndex((activeIndex - 1 + attachments.length) % attachments.length);
  const goNext = () => onChangeIndex((activeIndex + 1) % attachments.length);

  return createPortal(
    <div
      ref={dialogRef}
      tabIndex={-1}
      className="fixed inset-0 z-[100] flex flex-col bg-slate-950/90 backdrop-blur-md"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label={`Image preview: ${current.fileName}`}
    >
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-4 border-b border-white/10 px-5 py-3.5 text-white">
        <div className="flex min-w-0 items-center gap-3">
          <Avatar
            name={current.uploadedBy.name}
            color={current.uploadedBy.avatarColor}
            avatarUrl={current.uploadedBy.avatarUrl}
            size="sm"
          />
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{current.fileName}</p>
            <p className="text-[11px] text-slate-300">
              Uploaded by {current.uploadedBy.name} · {formatRelativeTime(current.createdAt)} ·{' '}
              {formatBytes(current.fileSize)}
              {hasMultiple ? ` · ${activeIndex + 1} of ${attachments.length}` : ''}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <a
            href={resolveMediaUrl(current.fileUrl) ?? current.fileUrl}
            download={current.fileName}
            className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-white/20"
          >
            <Download className="h-3.5 w-3.5" />
            Download
          </a>
          {current.canDelete && onDelete && (
            <button
              type="button"
              onClick={() => onDelete(current)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-rose-500/20 px-3 py-1.5 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/35"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-white/10 p-2 text-white transition hover:bg-white/20"
            aria-label="Close lightbox"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Center Image Canvas */}
      <div
        className="relative flex flex-1 items-center justify-center overflow-hidden p-6"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        {hasMultiple && (
          <button
            type="button"
            onClick={goPrev}
            className="absolute left-4 z-10 flex h-11 w-11 items-center justify-center rounded-full bg-white/12 text-white backdrop-blur-md transition hover:bg-white/25"
            aria-label="Previous image"
          >
            <ChevronLeft className="h-6 w-6" />
          </button>
        )}

        <img
          src={resolveMediaUrl(current.fileUrl) ?? ''}
          alt={current.fileName}
          className="max-h-[82vh] max-w-[90vw] rounded-xl object-contain shadow-2xl"
        />

        {hasMultiple && (
          <button
            type="button"
            onClick={goNext}
            className="absolute right-4 z-10 flex h-11 w-11 items-center justify-center rounded-full bg-white/12 text-white backdrop-blur-md transition hover:bg-white/25"
            aria-label="Next image"
          >
            <ChevronRight className="h-6 w-6" />
          </button>
        )}
      </div>

      {/* Bottom Thumbnail Strip */}
      {hasMultiple && (
        <div className="flex items-center justify-center gap-2 border-t border-white/10 px-4 py-3">
          {attachments.map((att, idx) => (
            <button
              key={att.id}
              type="button"
              onClick={() => onChangeIndex(idx)}
              className={`h-12 w-12 overflow-hidden rounded-lg border-2 transition ${
                idx === activeIndex ? 'border-indigo-400 opacity-100 scale-105' : 'border-transparent opacity-55 hover:opacity-90'
              }`}
            >
              <img src={resolveMediaUrl(att.fileUrl) ?? ''} alt={att.fileName} className="h-full w-full object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>,
    document.body,
  );
}
