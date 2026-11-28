"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

// Pricing and listing is a tab of each design now (/design/[id]/pricing). This
// address is kept so old links and bookmarks land on the design list.
export default function PricingPage() {
  const router = useRouter();
  useEffect(() => {
    router.replace("/");
  }, [router]);
  return <main className="max-w-6xl mx-auto p-6 text-sm text-gray-500">Opening your designs…</main>;
}
