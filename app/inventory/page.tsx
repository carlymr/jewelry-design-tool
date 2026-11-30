"use client";

import { useEffect, useMemo, useState } from "react";
import InventoryTable from "@/components/InventoryTable";
import ReceiptImport from "@/components/ReceiptImport";
import { useMaterials } from "@/lib/useMaterials";
import { listDesigns } from "@/lib/designs";
import { usedByDesigns } from "@/lib/stock-use";
import type { Design } from "@/lib/types";

export default function InventoryPage() {
  const { materials, loading, loadError, refresh } = useMaterials();
  // Designs are read once for what they've used up (GRA-70); nothing on this
  // page changes them.
  // Null until they load, so no row shows its whole stock as what's left.
  const [designs, setDesigns] = useState<Design[] | null>(null);
  const [designsError, setDesignsError] = useState("");
  useEffect(() => {
    listDesigns()
      .then(setDesigns)
      .catch(() =>
        setDesignsError("Couldn't load designs, so what's left can't be worked out. Reload to try again.")
      );
  }, []);
  const used = useMemo(
    () =>
      designs ? usedByDesigns(designs, new Map(materials.map((m) => [m.id, m]))) : null,
    [designs, materials]
  );

  return (
    <main className="max-w-6xl mx-auto p-6">
      <div className="mb-8">
        <h1 className="text-3xl font-bold text-gray-900 mb-2">Inventory</h1>
        <p className="text-gray-600">
          Materials inventory with AI-powered receipt import
        </p>
      </div>

      {loadError && (
        <div className="mb-6 p-4 bg-red-50 border border-red-200 rounded-lg">
          <p className="text-red-700 text-sm">{loadError}</p>
        </div>
      )}

      {designsError && (
        <div className="mb-6 p-4 bg-amber-50 border border-amber-200 rounded-lg">
          <p className="text-amber-800 text-sm">{designsError}</p>
        </div>
      )}

      <div className="space-y-6">
        <ReceiptImport onImported={refresh} />
        <InventoryTable
          materials={materials}
          used={used}
          loading={loading}
          onChanged={refresh}
        />
      </div>
    </main>
  );
}
