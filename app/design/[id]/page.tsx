"use client";

import { useParams } from "next/navigation";
import DesignEditorPage from "@/components/DesignEditorPage";

// One saved design, open on the board (GRA-55).
export default function DesignPage() {
  const { id } = useParams<{ id: string }>();
  return <DesignEditorPage initialDesignId={id} />;
}
