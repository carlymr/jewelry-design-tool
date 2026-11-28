"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, Gem } from "lucide-react";
import BeadSwatch from "@/components/BeadSwatch";
import QueueForm from "@/components/QueueForm";
import { CAB_OUTLINE_LABELS, formatSizeMm } from "@/lib/bead-visual";
import { useMaterials } from "@/lib/useMaterials";
import { replaceMaterialFace } from "@/lib/materials";
import { isGeneric } from "@/lib/generic-catalog";
import { isLot } from "@/lib/lots";
import { listOrders, receiptUrl } from "@/lib/orders";
import type { Material, Order } from "@/lib/types";

// The phone page for adding pictures (GRA-57): queue photos for a new design,
// and photograph the cabochons that don't have a face photo yet. Nothing here
// is identified or reviewed; the design list identifies and reviews queued sets.

/** Cabochons the owner has in stock that still need a face photo. Lots and
 * generic catalog rows are not single stones, so they're left out. */
const cabochonsNeedingFace = (materials: Material[]) =>
  materials.filter(
    (m) =>
      m.category === "Cabochons" &&
      m.quantity > 0 &&
      !m.face_path &&
      !isLot(m) &&
      !isGeneric(m)
  );

export default function AddPage() {
  const { materials, loading, loadError, refresh } = useMaterials();
  const needing = cabochonsNeedingFace(materials);
  // An empty list only means "all done" when the list actually loaded.
  const loaded = !loading && !loadError;

  // Orders give each stone its seller and receipt. The rows work without
  // them, so a failed load only leaves those details out.
  const [orders, setOrders] = useState<Map<string, Order>>(new Map());
  useEffect(() => {
    listOrders()
      .then((list) => setOrders(new Map(list.map((o) => [o.id, o]))))
      .catch(() => {});
  }, []);

  return (
    <main className="max-w-xl mx-auto p-4 sm:p-6">
      <h1 className="text-2xl font-bold text-gray-900 mb-1">Add photos</h1>
      <p className="text-gray-600 text-sm mb-6">Take pictures of pieces and stones from your phone.</p>

      {loadError && (
        <div role="alert" className="mb-4 flex items-center justify-between gap-3 text-sm text-red-700">
          <span>Couldn&apos;t load your materials. {loadError}</span>
          <button type="button" onClick={refresh} className="shrink-0 underline">
            Try again
          </button>
        </div>
      )}

      <section>
        <h2 className="font-semibold text-gray-900 mb-2">New design from photos</h2>
        <QueueForm />
      </section>

      <section className="mt-8">
        <h2 className="font-semibold text-gray-900 mb-1">Cabochons without a face photo</h2>
        <p role="status" className="text-sm text-gray-600 mb-3">
          {loading && "Loading…"}
          {loaded && needing.length === 0 && "Every cabochon has a face photo."}
          {loaded &&
            needing.length > 0 &&
            `${needing.length} still need${needing.length === 1 ? "s" : ""} one.`}
        </p>
        <ul className="divide-y divide-gray-200 border border-gray-200 rounded-lg">
          {needing.map((m) => (
            <FaceRow
              key={m.id}
              material={m}
              order={m.order_id ? orders.get(m.order_id) ?? null : null}
              onDone={refresh}
            />
          ))}
        </ul>
      </section>
    </main>
  );
}

function FaceRow({
  material,
  order,
  onDone,
}: {
  material: Material;
  order: Order | null;
  onDone: () => Promise<void>;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // What tells one stone from another: its size and face shape, who sold it,
  // and the listing's own selection text (often the stone's code and size).
  const visual = material.visual;
  const size = formatSizeMm(visual);
  // A missing outline means the shape isn't known, so nothing is claimed.
  const shape = visual?.outline ? CAB_OUTLINE_LABELS[visual.outline] : null;
  const seller = order?.seller || material.supplier || null;
  const variation = material.source?.variation ?? null;

  // The receipt link is signed for a few minutes, so it's made on tap. The tab
  // is opened first: phones block a tab opened after waiting.
  const [opening, setOpening] = useState(false);
  const openReceipt = async () => {
    if (!order?.receipt_path || opening) return;
    setError("");
    const tab = window.open("", "_blank");
    if (!tab) {
      // Leaving this page for the receipt would lose the owner's place.
      setError("Your browser blocked the new tab. Allow pop-ups for this site, then tap Receipt again.");
      return;
    }
    setOpening(true);
    try {
      const url = await receiptUrl(order.receipt_path, material.source?.page);
      tab.location.href = url;
    } catch {
      tab.close();
      setError("Couldn't open the receipt. Check your connection and tap Receipt to try again.");
    } finally {
      setOpening(false);
    }
  };

  const attach = async (file: File) => {
    setBusy(true);
    setError("");
    try {
      await replaceMaterialFace(material, file);
      await onDone();
    } catch (e) {
      setError(
        `Couldn't save the photo. Check your connection and tap Photo to try again${
          e instanceof Error && e.message ? ` (${e.message})` : ""
        }.`
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className="flex items-center gap-3 p-3">
      {visual ? (
        <span className="shrink-0" aria-hidden>
          <BeadSwatch visual={visual} size={36} seed={material.id} />
        </span>
      ) : (
        <Gem className="w-5 h-5 shrink-0 text-gray-400" aria-hidden />
      )}
      <div className="flex-1 min-w-0">
        <p className="text-sm text-gray-900">{material.name}</p>
        {(size || shape) && (
          <p className="text-xs text-gray-700">{[size, shape].filter(Boolean).join(" · ")}</p>
        )}
        {variation && (
          <p className="text-xs text-gray-700 break-words">
            <span className="text-gray-500">Listing: </span>
            {variation}
          </p>
        )}
        {(seller || order?.receipt_path) && (
          <p className="text-xs text-gray-600">
            {seller}
            {seller && order?.receipt_path && " · "}
            {order?.receipt_path && (
              <button
                type="button"
                onClick={openReceipt}
                disabled={opening}
                aria-label={`Open the receipt for ${material.name} in a new tab`}
                className="inline-flex min-h-11 items-center px-1 text-purple-700 underline disabled:opacity-50"
              >
                {opening ? "Opening…" : "Receipt"}
              </button>
            )}
          </p>
        )}
        {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
      </div>
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={busy}
        aria-label={`Photograph ${material.name}`}
        className="flex min-h-11 items-center gap-1 px-4 py-3 border border-gray-300 rounded-md text-sm bg-white disabled:opacity-50"
      >
        <Camera className="w-4 h-4" /> {busy ? "Saving…" : "Photo"}
      </button>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) attach(file);
        }}
      />
    </li>
  );
}
