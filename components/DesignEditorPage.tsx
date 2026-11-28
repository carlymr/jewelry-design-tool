"use client";

import DesignBoard from "@/components/DesignBoard";
import DesignTabs from "@/components/DesignTabs";
import { useMaterials } from "@/lib/useMaterials";

// The design board as a page of its own (GRA-55): /design/[id] opens a saved
// design, /design/new starts one. The list is the home page.

export default function DesignEditorPage({ initialDesignId }: { initialDesignId: string | null }) {
  const { materials, loading, loadError, refresh } = useMaterials();

  return (
    <main className="max-w-screen-2xl mx-auto p-6">
      <DesignTabs designId={initialDesignId} active="board" />

      {loadError && (
        <div className="mb-6 p-4 bg-red-50 border border-red-200 rounded-lg">
          <p className="text-red-700 text-sm">{loadError}</p>
        </div>
      )}

      {loading ? (
        <div className="text-center py-12 text-gray-500">Loading inventory…</div>
      ) : (
        <DesignBoard
          // One board per design: moving between designs starts a fresh one,
          // so nothing from the last design's state carries over.
          key={initialDesignId ?? "new"}
          materials={materials}
          onMaterialsChanged={refresh}
          initialDesignId={initialDesignId}
        />
      )}
    </main>
  );
}
