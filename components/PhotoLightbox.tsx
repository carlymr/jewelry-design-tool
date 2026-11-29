"use client";

import { useEffect, useRef } from "react";

// One photo at full size over the page (GRA-62), shared by the import review,
// the design board and the pricing tab. The caller owns which photo is open:
// `index` into `photos` (display URLs), and `onChange` with the next index or
// null to close. Previous/Next and the arrow keys step through the photos and
// wrap; Escape, Close or a click on the backdrop closes.
export default function PhotoLightbox({
  photos,
  index,
  onChange,
}: {
  photos: string[];
  index: number;
  onChange: (index: number | null) => void;
}) {
  const count = photos.length;
  const closeRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  // Focus moves to Close while open and goes back where it was afterwards.
  useEffect(() => {
    const previous = document.activeElement;
    closeRef.current?.focus();
    return () => {
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, []);

  // Keys belong to the lightbox while it's open. The listener captures at the
  // window and stops every keydown there, so the page underneath (the board's
  // shortcuts, a dialog's own Escape) doesn't also act on it. Tab cycles
  // through the lightbox's own buttons so focus can't land behind it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.key === "Escape") {
        onChange(null);
      } else if (count > 1 && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
        e.preventDefault();
        onChange((index + (e.key === "ArrowRight" ? 1 : count - 1)) % count);
      } else if (e.key === "Tab") {
        e.preventDefault();
        const buttons = Array.from(dialogRef.current?.querySelectorAll("button") ?? []);
        if (buttons.length === 0) return;
        const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
        const step = e.shiftKey ? buttons.length - 1 : 1;
        buttons[at < 0 ? 0 : (at + step) % buttons.length].focus();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [index, count, onChange]);

  const src = photos[index];
  if (!src) return null;

  const button =
    "min-h-11 rounded-md bg-white px-4 text-sm text-gray-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-400";
  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={`Photo ${index + 1} of ${count}`}
      className="fixed inset-0 z-[60] flex flex-col items-center justify-center gap-3 bg-black/80 p-4"
      onClick={() => onChange(null)}
    >
      {/* Signed Storage or object URLs, so a plain img. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="" className="max-h-[75dvh] max-w-full rounded-md object-contain" />
      <div
        className="flex flex-wrap items-center justify-center gap-2"
        onClick={(e) => e.stopPropagation()}
      >
        {count > 1 && (
          <>
            <button
              type="button"
              onClick={() => onChange((index + count - 1) % count)}
              className={button}
            >
              Previous
            </button>
            <span className="text-sm text-white">
              {index + 1} of {count}
            </span>
            <button
              type="button"
              onClick={() => onChange((index + 1) % count)}
              className={button}
            >
              Next
            </button>
          </>
        )}
        <button ref={closeRef} type="button" onClick={() => onChange(null)} className={button}>
          Close
        </button>
      </div>
    </div>
  );
}
