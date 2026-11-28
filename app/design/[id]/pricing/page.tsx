"use client";

import { useParams } from "next/navigation";
import DesignTabs from "@/components/DesignTabs";
import PricingStudio from "@/components/PricingStudio";
import { useMaterials } from "@/lib/useMaterials";

// One design's pricing and Etsy listing: the second tab of the design.
export default function DesignPricingPage() {
  const { id } = useParams<{ id: string }>();
  const { materials, loading, loadError } = useMaterials();

  return (
    // The same width as the board's page, so the header and tabs stay put when
    // switching between the two.
    <main className="max-w-screen-2xl mx-auto p-6">
      <DesignTabs designId={id} active="pricing" />

      {loadError && (
        <div className="mb-6 p-4 bg-red-50 border border-red-200 rounded-lg">
          <p className="text-red-700 text-sm">{loadError}</p>
        </div>
      )}

      {loading ? (
        <div className="text-center py-12 text-gray-500">Loading inventory…</div>
      ) : (
        <PricingStudio key={id} materials={materials} designId={id} />
      )}
    </main>
  );
}
