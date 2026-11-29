"use client";

import { useState } from "react";
import PhotoLightbox from "@/components/PhotoLightbox";
import { DESIGN_PHOTOS_BUCKET } from "@/lib/design-photos";
import { useOwnedPhotoUrls } from "@/lib/photo-urls";

// The design's photos on the board (GRA-62): a compact row of thumbnails, each
// opening at full size, so the strand can be compared with the real piece.
// Renders nothing when the design has no photos or none could be loaded; while
// the URLs load, each photo holds its place so the strand doesn't shift.
export default function DesignPhotos({ paths }: { paths: string[] }) {
  // Thumbnails for the row, the originals for the lightbox (signed now, but
  // only downloaded when one is opened). Null until the first load settles.
  const urls = useOwnedPhotoUrls(DESIGN_PHOTOS_BUCKET, paths, "thumb");
  const fullUrls = useOwnedPhotoUrls(DESIGN_PHOTOS_BUCKET, paths, "full");
  const [zoomed, setZoomed] = useState<number | null>(null);

  // In the design's own order (first is primary), skipping any that are gone.
  const shown = urls ? paths.filter((p) => urls[p]) : paths;
  const photos = urls ? shown.map((p) => fullUrls?.[p] ?? urls[p]) : [];
  if (shown.length === 0) return null;

  return (
    <div className="flex items-center gap-2 overflow-x-auto rounded-lg border border-gray-200 bg-white p-2">
      <span className="shrink-0 text-xs font-medium text-gray-600">Photos</span>
      {shown.map((path, i) =>
        urls ? (
          <button
            key={path}
            type="button"
            onClick={() => setZoomed(i)}
            title="View at full size"
            aria-label={`View photo ${i + 1} of ${shown.length} at full size`}
            className="shrink-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={urls[path]}
              alt=""
              className="h-14 w-14 rounded-md border border-gray-200 object-cover"
            />
          </button>
        ) : (
          <span
            key={path}
            className="h-14 w-14 shrink-0 rounded-md border border-gray-200 bg-gray-100"
          />
        )
      )}
      {zoomed !== null && photos[zoomed] && (
        <PhotoLightbox photos={photos} index={zoomed} onChange={setZoomed} />
      )}
    </div>
  );
}
