"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { Camera, Gem, Plus } from "lucide-react";
import { useMaterials } from "@/lib/useMaterials";
import { replaceMaterialFace } from "@/lib/materials";
import { isGeneric } from "@/lib/generic-catalog";
import { isLot } from "@/lib/lots";
import type { Material } from "@/lib/types";

// The phone page for adding pictures (GRA-57): start a new design from
// photos, and photograph the cabochons that don't have a face photo yet.
// Nothing here is identified or reviewed; that happens on /import.

/** Cabochons the owner has in stock that still need a face photo. Lots and
 * generic catalog rows are not single stones, so they're left out. */
const cabochonsNeedingFace = (materials: Material[]) =>
  materials.filter(
    (m) => m.category === "Cabochons" && !m.face_path && !isLot(m) && !isGeneric(m)
  );

export default function AddPage() {
  const { materials, loading, loadError, refresh } = useMaterials();
  const needing = cabochonsNeedingFace(materials);

  return (
    <main className="max-w-xl mx-auto p-4 sm:p-6">
      <h1 className="text-2xl font-bold text-gray-900 mb-1">Add photos</h1>
      <p className="text-gray-600 text-sm mb-6">Take pictures of pieces and stones from your phone.</p>

      {loadError && <p className="mb-4 text-sm text-red-700">{loadError}</p>}

      <Link
        href="/import"
        className="flex w-full items-center justify-center gap-2 px-4 py-3 rounded-md bg-purple-700 text-white text-sm font-medium"
      >
        <Plus className="w-4 h-4" /> New design from photos
      </Link>

      <section className="mt-8">
        <h2 className="font-semibold text-gray-900 mb-1">Cabochons without a face photo</h2>
        {loading && <p className="text-sm text-gray-500">Loading…</p>}
        {!loading && needing.length === 0 && (
          <p className="text-sm text-gray-500">Every cabochon has a face photo.</p>
        )}
        {!loading && needing.length > 0 && (
          <p className="text-sm text-gray-600 mb-3">
            {needing.length} still need{needing.length === 1 ? "s" : ""} one.
          </p>
        )}
        <ul className="divide-y divide-gray-200 border border-gray-200 rounded-lg">
          {needing.map((m) => (
            <FaceRow key={m.id} material={m} onDone={refresh} />
          ))}
        </ul>
      </section>
    </main>
  );
}

function FaceRow({ material, onDone }: { material: Material; onDone: () => Promise<void> }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const attach = async (file: File) => {
    setBusy(true);
    setError("");
    try {
      await replaceMaterialFace(material, file);
      await onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save the photo.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className="flex items-center gap-3 p-3">
      <Gem className="w-5 h-5 shrink-0 text-gray-400" aria-hidden />
      <div className="flex-1 min-w-0">
        <p className="text-sm text-gray-900 truncate">{material.name}</p>
        {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
      </div>
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={busy}
        aria-label={`Photograph ${material.name}`}
        className="flex items-center gap-1 px-3 py-2 border border-gray-300 rounded-md text-sm bg-white disabled:opacity-50"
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
