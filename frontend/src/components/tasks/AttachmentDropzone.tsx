import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { ClipboardPaste, ImagePlus, Loader2, Upload, X } from 'lucide-react';
import { useUIStore } from '../../store/ui.store';
import { IMAGE_ACCEPT, isSupportedImageFile, normalizeImageFile } from '../../lib/images';

const MAX_SIZE_BYTES = 5 * 1024 * 1024;
const MAX_FILES = 5;

interface AttachmentDropzoneProps {
  /** Controlled queued files (for Create Task modal) OR omit + provide `onImmediateUpload` (for Task Detail Drawer). */
  files?: File[];
  onFilesChange?: (nextFiles: File[]) => void;
  onImmediateUpload?: (newFiles: File[]) => void;
  uploading?: boolean;
  /** Enable window-level Ctrl+V / Cmd+V screenshot paste while this component is mounted. */
  enableGlobalPaste?: boolean;
  compact?: boolean;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}

export function AttachmentDropzone({
  files = [],
  onFilesChange,
  onImmediateUpload,
  uploading = false,
  enableGlobalPaste = true,
  compact = false,
}: AttachmentDropzoneProps) {
  const pushToast = useUIStore((s) => s.pushToast);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const previews = useMemo(
    () => files.map((file) => ({ file, url: URL.createObjectURL(file) })),
    [files],
  );

  useEffect(() => {
    return () => {
      for (const p of previews) URL.revokeObjectURL(p.url);
    };
  }, [previews]);

  const acceptFiles = useCallback(
    (incoming: File[]) => {
      if (incoming.length === 0) return;

      const valid: File[] = [];
      for (const original of incoming) {
        const file = normalizeImageFile(original);
        if (!file || !isSupportedImageFile(file)) {
          pushToast('error', `"${original.name}" skipped: that image type is not supported.`);
          continue;
        }
        if (file.size > MAX_SIZE_BYTES) {
          pushToast('error', `"${file.name}" exceeds the 5MB per-image limit.`);
          continue;
        }
        valid.push(file);
      }

      if (valid.length === 0) return;

      if (onImmediateUpload) {
        if (valid.length > MAX_FILES) {
          pushToast('info', `Uploading the first ${MAX_FILES} images (max ${MAX_FILES} per batch).`);
        }
        onImmediateUpload(valid.slice(0, MAX_FILES));
        return;
      }

      if (onFilesChange) {
        const remaining = MAX_FILES - files.length;
        if (remaining <= 0) {
          pushToast('error', `Maximum ${MAX_FILES} screenshots can be attached at once.`);
          return;
        }
        if (valid.length > remaining) {
          pushToast('info', `Added ${remaining} image(s) (maximum ${MAX_FILES} per upload).`);
        }
        onFilesChange([...files, ...valid.slice(0, remaining)]);
      }
    },
    [files, onFilesChange, onImmediateUpload, pushToast],
  );

  // Global Ctrl+V / Cmd+V screenshot paste handler
  useEffect(() => {
    if (!enableGlobalPaste) return;
    const onPaste = (event: ClipboardEvent) => {
      const items = event.clipboardData?.items;
      if (!items) return;
      const pastedImages: File[] = [];
      for (const item of Array.from(items)) {
        if (item.kind === 'file' && item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) {
            const ext = blob.type.split('/')[1] || 'png';
            const named = new File([blob], blob.name && blob.name !== 'image.png' ? blob.name : `screenshot-${Date.now()}.${ext}`, {
              type: blob.type,
            });
            pastedImages.push(named);
          }
        }
      }
      if (pastedImages.length > 0) {
        event.preventDefault();
        acceptFiles(pastedImages);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [enableGlobalPaste, acceptFiles]);

  const handleInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    acceptFiles(selected);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const dropped = Array.from(e.dataTransfer.files);
    acceptFiles(dropped);
  };

  const removeQueued = (index: number) => {
    if (!onFilesChange) return;
    onFilesChange(files.filter((_, i) => i !== index));
  };

  return (
    <div className="space-y-2.5">
      <div
        onClick={() => {
          if (!uploading) inputRef.current?.click();
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed text-center transition ${
          compact ? 'px-3 py-3' : 'px-4 py-4'
        } ${
          isDragging
            ? 'border-indigo-500 bg-indigo-50/70 dark:border-indigo-400 dark:bg-indigo-950/40'
            : 'border-slate-300 bg-slate-50/70 hover:border-indigo-400 hover:bg-indigo-50/30 dark:border-slate-700 dark:bg-slate-950/50 dark:hover:border-indigo-500/60'
        } ${uploading ? 'pointer-events-none opacity-65' : ''}`}
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={IMAGE_ACCEPT}
          onChange={handleInputChange}
          className="hidden"
        />
        {uploading ? (
          <div className="flex items-center gap-2 text-xs font-medium text-indigo-600 dark:text-indigo-400">
            <Loader2 className="h-4 w-4 animate-spin" />
            Uploading screenshots...
          </div>
        ) : (
          <>
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
              {compact ? <ImagePlus className="h-4 w-4 text-indigo-500" /> : <Upload className="h-4 w-4 text-indigo-500" />}
              <span>Drop screenshots, click to browse, or press Ctrl+V / Cmd+V</span>
            </div>
            <p className="mt-1 inline-flex items-center gap-1 text-[11px] text-slate-400">
              <ClipboardPaste className="h-3 w-3" />
              JPEG, PNG, WebP, GIF, BMP, AVIF, HEIC, TIFF, ICO · Max 5MB each · Up to 5 images
            </p>
          </>
        )}
      </div>

      {/* Queued Thumbnail Previews (Create Task Modal) */}
      {previews.length > 0 && (
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
          {previews.map((item, idx) => (
            <div
              key={`${item.file.name}-${idx}`}
              className="group relative overflow-hidden rounded-lg border border-slate-200 bg-slate-100 dark:border-slate-700 dark:bg-slate-800"
            >
              <img src={item.url} alt={item.file.name} className="h-18 w-full object-cover" />
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  removeQueued(idx);
                }}
                className="absolute top-1 right-1 flex h-5 w-5 items-center justify-center rounded-full bg-slate-900/75 text-white transition hover:bg-rose-600"
                title="Remove image"
                aria-label={`Remove ${item.file.name}`}
              >
                <X className="h-3 w-3" />
              </button>
              <div className="truncate bg-white/90 px-1.5 py-0.5 text-[10px] text-slate-600 dark:bg-slate-900/90 dark:text-slate-300">
                {formatSize(item.file.size)}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
