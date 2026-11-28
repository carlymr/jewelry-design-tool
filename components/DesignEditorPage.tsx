"use client";

import Link from "next/link";
import DesignBoard from "@/components/DesignBoard";
import { useMaterials } from "@/lib/useMaterials";

// The design board as a page of its own (GRA-55): /design/[id] opens a saved
// design, /design/new starts one. The list is the home page.

export default function DesignEditorPage({ initialDesignId }: { initialDesignId: string | null }) {
  const { materials, loading, loadError, refresh } = useMaterials();

  return (
    <main className="max-w-screen-2xl mx-auto p-6">
      <div className="mb-6">
        <Link
          href="/"
          className="-ml-1 inline-flex min-h-11 items-center px-1 text-sm text-purple-700 hover:text-purple-900"
        >
          ← All designs
        </Link>
        <h1 className="mt-1 text-3xl font-bold text-gray-900 mb-2">Design Board</h1>
        <p className="text-gray-600">
          Lay out a strand from your inventory before stringing
        </p>
      </div>

      {loadError && (
        <div className="mb-6 p-4 bg-red-50 border border-red-200 rounded-lg">
          <p className="text-red-700 text-sm">{loadError}</p>
        </div>
      )}

      {loading ? (
        <div className="text-center py-12 text-gray-500">Loading inventory…</div>
      ) : (
        <DesignBoard
          materials={materials}
          onMaterialsChanged={refresh}
          initialDesignId={initialDesignId}
        />
      )}
    </main>
  );
}
