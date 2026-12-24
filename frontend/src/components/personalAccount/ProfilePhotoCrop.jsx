import { ACTION_LABELS } from "../../constants/labels";
import { useEffect, useRef, useState } from "react";

function clampOffset(offset, dimension) {
  const edge = (dimension - 1) / 2;
  return Math.max(-edge, Math.min(edge, offset));
}

export default function ProfilePhotoCrop({ file, onCancel, onSave }) {
  const dialogRef = useRef(null);
  const imageRef = useRef(null);
  const drag = useRef(null);
  const [aspectRatio, setAspectRatio] = useState(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const source = URL.createObjectURL(file);
    const dialog = dialogRef.current;
    imageRef.current.src = source;
    dialog.showModal();
    return () => {
      dialog.close();
      URL.revokeObjectURL(source);
    };
  }, [file]);

  const ratio = aspectRatio ?? 1;
  const width = Math.max(1, ratio) * zoom;
  const height = Math.max(1, 1 / ratio) * zoom;
  const left = (1 - width) / 2 + clampOffset(offset.x, width);
  const top = (1 - height) / 2 + clampOffset(offset.y, height);

  function startDrag(event) {
    if (!aspectRatio || event.button !== 0 || !event.isPrimary) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      x: event.clientX,
      y: event.clientY,
      offsetX: clampOffset(offset.x, width),
      offsetY: clampOffset(offset.y, height),
      size: event.currentTarget.clientWidth,
    };
  }

  function moveDrag(event) {
    const start = drag.current;
    if (!start || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    setOffset({
      x: clampOffset(start.offsetX + (event.clientX - start.x) / start.size, width),
      y: clampOffset(start.offsetY + (event.clientY - start.y) / start.size, height),
    });
  }

  async function saveCrop() {
    const image = imageRef.current;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 512;
    setError("");
    setSaving(true);
    try {
      const context = canvas.getContext("2d");
      if (!context) {
        setError("Не удалось подготовить миниатюру");
        return;
      }
      context.drawImage(image, left * 512, top * 512, width * 512, height * 512);
      const photo = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!photo) {
        setError("Не удалось подготовить миниатюру");
        return;
      }
      await onSave(photo);
    } catch (error) {
      const detail = error.response?.data?.detail;
      setError(typeof detail === "string" ? detail : "Не удалось сохранить фото");
    } finally {
      setSaving(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="profile-photo-crop-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!saving) onCancel();
      }}
      className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-md overflow-auto rounded-2xl bg-white p-5 text-slate-900 shadow-xl backdrop:bg-slate-900/60"
    >
      <h2 id="profile-photo-crop-title" className="mb-4 text-center text-lg font-bold">
        Выбор миниатюры
      </h2>
      <div
        role="group"
        aria-label="Область кадрирования. Используйте стрелки для перемещения фото"
        tabIndex={0}
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onLostPointerCapture={() => { drag.current = null; }}
        onKeyDown={(event) => {
          const delta = {
            ArrowLeft: [-0.025, 0],
            ArrowRight: [0.025, 0],
            ArrowUp: [0, -0.025],
            ArrowDown: [0, 0.025],
          }[event.key];
          if (!delta || !aspectRatio) return;
          event.preventDefault();
          setOffset(({ x, y }) => ({
            x: clampOffset(x + delta[0], width),
            y: clampOffset(y + delta[1], height),
          }));
        }}
        className="relative mx-auto aspect-square w-full max-w-[min(100%,52dvh)] touch-none cursor-move overflow-hidden rounded-xl bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-600"
      >
        <img
          ref={imageRef}
          alt=""
          draggable={false}
          onLoad={(event) => {
            const { naturalWidth, naturalHeight } = event.currentTarget;
            setAspectRatio(naturalWidth / naturalHeight);
          }}
          onError={() => setError("Не удалось открыть выбранное фото")}
          className="pointer-events-none absolute max-w-none select-none"
          style={{ width: `${width * 100}%`, height: `${height * 100}%`, left: `${left * 100}%`, top: `${top * 100}%` }}
        />
        {aspectRatio && (
          <div className="pointer-events-none absolute inset-0 rounded-full border border-white shadow-[0_0_0_400px_#0009]" />
        )}
      </div>
      <label className="mt-4 flex items-center gap-3 text-sm text-slate-700">
        Масштаб
        <input
          type="range"
          min="1"
          max="3"
          step="0.05"
          value={zoom}
          disabled={!aspectRatio || saving}
          onChange={(event) => {
            const nextZoom = Number(event.target.value);
            setZoom(nextZoom);
            setOffset(({ x, y }) => ({
              x: clampOffset(x, Math.max(1, ratio) * nextZoom),
              y: clampOffset(y, Math.max(1, 1 / ratio) * nextZoom),
            }));
          }}
          className="w-full accent-blue-600"
        />
      </label>
      {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" onClick={onCancel} disabled={saving} className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold hover:bg-slate-50 disabled:opacity-60">
          {ACTION_LABELS.cancel}
        </button>
        <button type="button" onClick={saveCrop} disabled={!aspectRatio || saving} className="rounded-lg bg-[#245BC5] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1D4CA8] disabled:opacity-60">
          {saving ? "Сохраняем…" : ACTION_LABELS.save}
        </button>
      </div>
    </dialog>
  );
}
