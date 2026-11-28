"use client";

import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import {
  listImportQueue,
  queueThumbnailUrls,
  removeImportQueueItem,
  type ImportQueueItem,
} from "@/lib/import-queue";

// Chooses a queued set of phone photos to review on the laptop (GRA-54). The
// queue is read on open; the choice opens the photo import with those photos.

interface Props {
  onPick: (item: ImportQueueItem) => void;
  onClose: () => void;
}

export default function ImportQueueModal({ onPick, onClose }: Props) {
  const [items, setItems] = useState<ImportQueueItem[] | null>(null);
  const [error, setError] = useState("");
  // First-photo thumbnails, keyed by item id, so sets can be told apart.
  const [thumbs, setThumbs] = useState<Record<string, string>>({});

  useEffect(() => {
    listImportQueue()
      .then(setItems)
      .catch((e) => setError(e instanceof Error ? e.message : "Couldn't load the queue."));
  }, []);
  useEffect(() => {
    if (!items?.length) return;
    queueThumbnailUrls(items)
      .then(setThumbs)
      .catch(() => {}); // rows still work without thumbnails
  }, [items]);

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
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => {
        // Keys stay inside the picker so the design board's shortcuts don't fire.
        e.stopPropagation();
        if (e.key === "Escape") onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Import queue"
        className="w-full max-w-lg bg-white rounded-lg shadow-xl flex flex-col max-h-[80vh]"
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-gray-200">
          <h2 className="font-semibold text-gray-900">From the import queue</h2>
          <button type="button" onClick={onClose} className="text-sm text-gray-500 hover:text-gray-800">
            Close
          </button>
        </div>
        <div className="flex-1 overflow-y-auto">
          {error && <p role="alert" className="px-4 py-3 text-sm text-red-700">{error}</p>}
          {items === null && !error && (
            <p className="px-4 py-3 text-sm text-gray-500">Loading the queue…</p>
          )}
          {items?.length === 0 && (
            <p className="px-4 py-3 text-sm text-gray-600">
              Nothing is queued. Add photos from the Add photos page on your phone.
            </p>
          )}
          <ul>
            {items?.map((item) => (
              <li key={item.id} className="flex items-center gap-2 border-b border-gray-100 last:border-0">
                <button
                  type="button"
                  onClick={() => onPick(item)}
                  className="flex flex-1 min-w-0 items-center gap-3 text-left px-4 py-3 hover:bg-purple-50"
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
                    <span className="block text-sm text-gray-900 truncate">
                      {item.description || "No description"}
                    </span>
                    <span className="block text-xs text-gray-500">
                      {item.photo_paths.length} photo{item.photo_paths.length === 1 ? "" : "s"} ·{" "}
                      {new Date(item.created_at).toLocaleDateString()}
                    </span>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => discard(item)}
                  className="p-2 mr-2 text-gray-400 hover:text-red-700"
                  aria-label={`Discard ${item.description || "queued item"}, ${item.photo_paths.length} photos`}
                  title="Discard"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
