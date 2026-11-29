"use client";

import { useEffect, useRef, useState } from "react";
import { Check, RefreshCw } from "lucide-react";
import { DESIGN_PHOTOS_BUCKET } from "@/lib/design-photos";
import { useOwnedPhotoUrls } from "@/lib/photo-urls";
import { DESIGN_STATUSES, DESIGN_STATUS_LABELS, type DesignStatus } from "@/lib/types";

// The top of the design board (GRA-68): the design's name, status and
// thumbnail, each changed in place. Name and status are written straight to
// the design row, so neither waits for the strand's Save; the thumbnail can be
// redrawn from the board without saving the design.

interface Props {
  name: string;
  /** Commits a new name: "saved" once it's on the row, "pending" for a new
   * design (saved with its first Save). Rejects when it couldn't be saved; the
   * field keeps the typed name so it can be retried. */
  onRename: (next: string) => Promise<"saved" | "pending">;
  /** Null for a design that hasn't been saved yet: it has no status to change. */
  status: DesignStatus | null;
  onStatusChange: (next: DesignStatus) => void;
  /** The saved thumbnail (designs.thumbnail_path), if any. */
  thumbnailPath: string | null;
  onRegenerate: () => void;
  regenerating: boolean;
  /** Why regenerate can't run now (empty strand, unsaved design), or null. */
  regenerateBlocked: string | null;
  /** The strand has edits that aren't saved; regenerate draws them anyway. */
  unsavedStrand: boolean;
}

export default function DesignHeader({
  name,
  onRename,
  status,
  onStatusChange,
  thumbnailPath,
  onRegenerate,
  regenerating,
  regenerateBlocked,
  unsavedStrand,
}: Props) {
  // The field edits a copy, committed on blur or Enter; Escape puts it back.
  const [draft, setDraft] = useState(name);
  const editing = useRef(false);
  const cancelled = useRef(false);
  // Shown beside the name, so a rename's outcome is never a guess.
  const [nameState, setNameState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  useEffect(() => {
    if (!editing.current && nameState !== "error") setDraft(name);
  }, [name, nameState]);
  // "Saved" fades back to nothing after a moment.
  useEffect(() => {
    if (nameState !== "saved") return;
    const t = setTimeout(() => setNameState("idle"), 2500);
    return () => clearTimeout(t);
  }, [nameState]);

  const save = async (next: string) => {
    setNameState("saving");
    try {
      setNameState((await onRename(next)) === "saved" ? "saved" : "idle");
    } catch {
      setNameState("error");
    }
  };

  const commit = () => {
    editing.current = false;
    if (cancelled.current) {
      cancelled.current = false;
      setDraft(name);
      setNameState("idle");
      return;
    }
    const next = draft.trim();
    // A design always has a name; an unchanged one has nothing to save.
    if (!next || next === name) {
      setDraft(name);
      if (nameState === "error") setNameState("idle");
      return;
    }
    void save(next);
  };
  const changed = draft.trim() !== "" && draft.trim() !== name;

  // The thumbnail is already small (no .thumb.jpg of its own), so it's asked
  // for at full size.
  const urls = useOwnedPhotoUrls(DESIGN_PHOTOS_BUCKET, [thumbnailPath], "full");
  const thumbUrl = thumbnailPath ? urls?.[thumbnailPath] : undefined;

  return (
    <div className="flex flex-wrap items-center gap-3 sm:gap-4">
      <div className="flex h-16 w-20 shrink-0 items-center justify-center overflow-hidden rounded-md border border-gray-200 bg-gray-100">
        {thumbUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={thumbUrl} alt="Design thumbnail" className="h-full w-full object-contain" />
        ) : (
          <span className="px-1 text-center text-[11px] leading-tight text-gray-400">
            {thumbnailPath ? "" : "No thumbnail yet"}
          </span>
        )}
      </div>

      <div className="flex min-w-0 flex-1 basis-64 flex-col gap-1">
        <input
          type="text"
          value={draft}
          onFocus={() => {
            editing.current = true;
          }}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") {
              cancelled.current = true;
              e.currentTarget.blur();
            }
          }}
          placeholder="Design name"
          aria-label="Design name"
          className="-ml-2 w-full min-w-0 rounded-md border border-transparent bg-transparent px-2 py-1 text-xl font-semibold text-gray-900 hover:border-gray-300 focus:border-purple-500 focus:bg-white focus:outline-none sm:text-2xl"
        />
        {/* The name's save state: a hint while it's being edited, then what
            happened to the write. Always one line tall, so nothing jumps. */}
        <p role="status" className="-mt-1 min-h-5 text-xs">
          {nameState === "saving" ? (
            <span className="text-gray-500">Saving name…</span>
          ) : nameState === "saved" ? (
            <span className="inline-flex items-center gap-1 text-green-700">
              <Check className="h-3.5 w-3.5" /> Name saved
            </span>
          ) : nameState === "error" ? (
            <span className="text-red-700">
              Couldn&apos;t save the name.{" "}
              <button
                type="button"
                onClick={() => save(draft.trim())}
                className="underline hover:text-red-900"
              >
                Retry
              </button>
            </span>
          ) : changed ? (
            <span className="text-gray-500">
              {status ? "Press Enter to save, Escape to cancel" : "Saved with the design"}
            </span>
          ) : null}
        </p>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {status ? (
            <label className="flex items-center gap-2 text-sm text-gray-700">
              Status
              <select
                value={status}
                onChange={(e) => onStatusChange(e.target.value as DesignStatus)}
                className="min-h-9 rounded-md border border-gray-300 bg-white px-2 py-1 text-sm"
              >
                {DESIGN_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {DESIGN_STATUS_LABELS[s]}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <span className="text-sm text-gray-500">Not saved yet</span>
          )}
          <button
            type="button"
            onClick={onRegenerate}
            disabled={regenerating || !!regenerateBlocked}
            title={regenerateBlocked ?? "Redraw the thumbnail from the strand on the board"}
            className="flex min-h-9 items-center gap-1.5 rounded-md px-2 text-sm text-purple-700 hover:bg-purple-50 hover:text-purple-900 disabled:cursor-not-allowed disabled:text-gray-400 disabled:hover:bg-transparent"
          >
            <RefreshCw className={`h-4 w-4 ${regenerating ? "animate-spin" : ""}`} />
            {regenerating ? "Redrawing…" : "Regenerate thumbnail"}
          </button>
          {unsavedStrand && !regenerateBlocked && (
            <span className="text-xs text-gray-500">
              Uses the strand as it is on the board, including unsaved changes.
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
