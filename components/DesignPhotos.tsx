"use client";

import { useEffect, useState } from "react";
import PhotoLightbox from "@/components/PhotoLightbox";
import { designPhotoUrls } from "@/lib/design-photos";

// Signed URLs last an hour; refetch before then, as the face photos do.
const URL_REFRESH_MS = 50 * 60 * 1000;

// The design's photos on the board (GRA-62): a compact row of thumbnails, each
// opening at full size, so the strand can be compared with the real piece.
// Renders nothing when the design has no photos or none could be loaded.
export default function DesignPhotos({ paths }: { paths: string[] }) {
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [zoomed, setZoomed] = useState<number | null>(null);
  const key = paths.join("\n");

  useEffect(() => {
    const wanted = key ? key.split("\n") : [];
    if (wanted.length === 0) {
      setUrls({});
      return;
    }
    let stale = false;
    const load = () => {
      designPhotoUrls(wanted)
        .then((next) => {
          if (!stale) setUrls(next);
        })
        .catch(() => {});
    };
    load();
    const timer = setInterval(load, URL_REFRESH_MS);
    return () => {
      stale = true;
      clearInterval(timer);
    };
  }, [key]);

  // In the design's own order (first is primary), skipping any that are gone.
  const photos = paths.map((p) => urls[p]).filter((u): u is string => !!u);
  if (photos.length === 0) return null;

  return (
    <div className="flex items-center gap-2 overflow-x-auto rounded-lg border border-gray-200 bg-white p-2">
      <span className="shrink-0 text-xs font-medium text-gray-600">Photos</span>
      {photos.map((src, i) => (
        <button
          key={src}
          type="button"
          onClick={() => setZoomed(i)}
          title="View at full size"
          aria-label={`View photo ${i + 1} of ${photos.length} at full size`}
          className="shrink-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={src}
            alt=""
            className="h-14 w-14 rounded-md border border-gray-200 object-cover"
          />
        </button>
      ))}
      {zoomed !== null && <PhotoLightbox photos={photos} index={zoomed} onChange={setZoomed} />}
    </div>
  );
}
