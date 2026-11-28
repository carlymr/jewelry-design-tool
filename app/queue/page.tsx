"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ImageIcon, Trash2, Camera } from "lucide-react";
import {
  addToImportQueue,
  identifyQueueItem,
  listImportQueue,
  MAX_QUEUE_PHOTOS,
  queueThumbnailUrls,
  removeImportQueueItem,
  type ImportQueueItem,
} from "@/lib/import-queue";
import { useMaterials } from "@/lib/useMaterials";

// The phone side of the import queue (GRA-54): take or choose photos of a
// finished piece and queue them. Nothing is identified here; the laptop's
// "From queue…" on the design board does the review.

export default function QueuePage() {
  const [items, setItems] = useState<ImportQueueItem[] | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const libraryRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);

  // First-photo thumbnails for the queue rows, keyed by item id.
  const [thumbs, setThumbs] = useState<Record<string, string>>({});

  const load = () =>
    listImportQueue()
      .then(setItems)
      .catch((e) => setError(e instanceof Error ? e.message : "Couldn't load the queue."));
  useEffect(() => {
    load();
  }, []);
  useEffect(() => {
    if (!items?.length) return;
    queueThumbnailUrls(items)
      .then(setThumbs)
      .catch(() => {}); // rows still work without thumbnails
  }, [items]);

  // Identify ahead of time (GRA-54): while this page is open, queued sets
  // that haven't been identified are run one at a time, so the review opens
  // with its matches already in place. A set that fails is not retried until
  // the page is reloaded.
  const { materials, loading: materialsLoading } = useMaterials();
  const [identifying, setIdentifying] = useState<string | null>(null);
  const failedIds = useRef(new Set<string>());
  useEffect(() => {
    if (!items || materialsLoading || identifying) return;
    const next = items.find((i) => !i.identified_at && !failedIds.current.has(i.id));
    if (!next) return;
    setIdentifying(next.id);
    identifyQueueItem(next, materials)
      .then(() => load())
      .catch((e) => {
        failedIds.current.add(next.id);
        setError(
          `Couldn't identify a queued set: ${e instanceof Error ? e.message : "unknown error"}. It will be tried again when you reload.`
        );
      })
      .finally(() => setIdentifying(null));
  }, [items, materials, materialsLoading, identifying]);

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
      setNotice("Added to the queue. Review it on your laptop.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't add to the queue.");
    } finally {
      setBusy(false);
    }
  };

  const discard = async (item: ImportQueueItem) => {
    if (!confirm("Discard these queued photos?")) return;
    setError("");
    try {
      await removeImportQueueItem(item);
      setItems((prev) => prev?.filter((i) => i.id !== item.id) ?? null);
    } catch {
      setError("Couldn't discard. Check your connection and try again.");
    }
  };

  return (
    <main className="max-w-xl mx-auto p-4 sm:p-6">
      <h1 className="text-2xl font-bold text-gray-900 mb-1">Import queue</h1>
      <p className="text-gray-600 text-sm mb-6">
        Take photos of a finished piece and queue them. Review them on your laptop.
      </p>

      <section className="space-y-4 p-4 border border-gray-200 rounded-lg">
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
          <ul className="flex gap-2 overflow-x-auto p-1">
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
          <p className="text-xs text-gray-600">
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
          className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm"
        />

        <button
          type="button"
          onClick={add}
          disabled={busy || files.length === 0}
          className="w-full px-4 py-3 rounded-md bg-purple-700 text-white text-sm font-medium disabled:opacity-50"
        >
          {busy ? "Adding…" : `Add to queue${files.length ? ` (${files.length} photo${files.length === 1 ? "" : "s"})` : ""}`}
        </button>

        {notice && <p role="status" className="text-sm text-gray-700">{notice}</p>}
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      </section>

      <section className="mt-8">
        <h2 className="font-semibold text-gray-900 mb-2">Waiting for review</h2>
        {items === null && !error && <p className="text-sm text-gray-500">Loading…</p>}
        {items?.length === 0 && <p className="text-sm text-gray-500">Nothing queued.</p>}
        <ul className="divide-y divide-gray-200 border border-gray-200 rounded-lg">
          {items?.map((item) => (
            <li key={item.id} className="flex items-center gap-3 p-3">
              {/* Opens the review page, where the set's matches are checked. */}
              <Link
                href={`/import?queue=${item.id}`}
                title="Review this set"
                className="flex flex-1 min-w-0 items-center gap-3"
              >
                {thumbs[item.id] ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={thumbs[item.id]}
                    alt=""
                    className="w-14 h-14 shrink-0 object-cover rounded-md bg-gray-100"
                  />
                ) : (
                  <div className="w-14 h-14 shrink-0 rounded-md bg-gray-100" />
                )}
                <div className="flex-1 min-w-0">
                  <p className="text-sm text-gray-900 truncate">
                    {item.description || "No description"}
                  </p>
                  <p className="text-xs text-gray-500">
                    {item.photo_paths.length} photo{item.photo_paths.length === 1 ? "" : "s"} ·{" "}
                    {new Date(item.created_at).toLocaleString()}
                  </p>
                  <p className="text-xs text-gray-600">
                    {item.identified_at
                      ? "Ready to review"
                      : identifying === item.id
                        ? "Identifying…"
                        : "Waiting to identify"}
                  </p>
                </div>
              </Link>
              <button
                type="button"
                onClick={() => discard(item)}
                className="p-2 text-gray-400 hover:text-red-700"
                aria-label={`Discard ${item.description || "queued item"}, ${item.photo_paths.length} photos`}
                title="Discard"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
