"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Camera, ImageIcon } from "lucide-react";
import { addToImportQueue, MAX_QUEUE_PHOTOS } from "@/lib/import-queue";

// Take or choose photos of a finished piece and queue them for review (GRA-54).
// Nothing is identified here: the design list identifies queued sets while it
// is open, and the review opens from its To review rows.

export default function QueueForm() {
  const [files, setFiles] = useState<File[]>([]);
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const libraryRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);

  // Thumbnails for the photos about to be queued; revoked as they change.
  const previews = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews]);

  const addFiles = (picked: File[]) => {
    const room = Math.max(MAX_QUEUE_PHOTOS - files.length, 0);
    setNotice(
      picked.length > room
        ? `An item holds ${MAX_QUEUE_PHOTOS} photos, so ${picked.length - room} were left out.`
        : ""
    );
    setFiles([...files, ...picked.slice(0, room)]);
  };

  const add = async () => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await addToImportQueue(description.trim() || null, files);
      setFiles([]);
      setDescription("");
      setNotice("Added. It shows under To review on the designs page.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't add to the queue.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4 p-4 border border-gray-200 rounded-lg bg-white">
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => cameraRef.current?.click()}
          disabled={busy || files.length >= MAX_QUEUE_PHOTOS}
          className="flex-1 flex items-center justify-center gap-2 px-3 py-3 border border-gray-300 rounded-md text-sm bg-white disabled:opacity-50"
        >
          <Camera className="w-4 h-4" /> Take photo
        </button>
        <button
          type="button"
          onClick={() => libraryRef.current?.click()}
          disabled={busy || files.length >= MAX_QUEUE_PHOTOS}
          className="flex-1 flex items-center justify-center gap-2 px-3 py-3 border border-gray-300 rounded-md text-sm bg-white disabled:opacity-50"
        >
          <ImageIcon className="w-4 h-4" /> Choose photos
        </button>
        <input
          ref={cameraRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => {
            addFiles(Array.from(e.target.files ?? []));
            e.target.value = "";
          }}
        />
        <input
          ref={libraryRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            addFiles(Array.from(e.target.files ?? []));
            e.target.value = "";
          }}
        />
      </div>

      {files.length > 0 && (
        <ul className="flex gap-2 overflow-x-auto p-3">
          {previews.map((url, i) => (
            <li key={url} className="relative shrink-0">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={url} alt={`Photo ${i + 1}`} className="w-20 h-20 object-cover rounded-md" />
              <button
                type="button"
                onClick={() => {
                  setNotice("");
                  setFiles((prev) => prev.filter((_, j) => j !== i));
                }}
                className="absolute -top-2 -right-2 flex items-center justify-center bg-white border border-gray-300 rounded-full w-8 h-8 text-sm leading-none"
                aria-label={`Remove photo ${i + 1}`}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      {files.length >= MAX_QUEUE_PHOTOS && (
        <p role="status" className="text-xs text-gray-600">
          {MAX_QUEUE_PHOTOS} of {MAX_QUEUE_PHOTOS} photos. Remove one to add another.
        </p>
      )}

      <input
        type="text"
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        maxLength={300}
        placeholder="Optional: e.g. 18-inch amethyst and silver strand"
        aria-label="Description"
        className="w-full min-h-11 px-3 py-2 border border-gray-300 rounded-md text-base"
      />

      <button
        type="button"
        onClick={add}
        disabled={busy || files.length === 0}
        className="w-full px-4 py-3 rounded-md bg-purple-700 text-white text-sm font-medium disabled:opacity-50"
      >
        {busy
          ? "Adding…"
          : `Add to queue${files.length ? ` (${files.length} photo${files.length === 1 ? "" : "s"})` : ""}`}
      </button>

      {notice && <p role="status" className="text-sm text-gray-700">{notice}</p>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    </div>
  );
}
