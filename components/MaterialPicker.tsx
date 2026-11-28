"use client";

import { useDeferredValue, useMemo, useState } from "react";
import BeadFilters from "@/components/BeadFilters";
import BeadSwatch from "@/components/BeadSwatch";
import SearchField from "@/components/SearchField";
import { colorFamilyOf, formatSizeMm, sizeBucketOf } from "@/lib/bead-visual";
import { isLot, lotPrice } from "@/lib/lots";
import { faceUrlOf, useFaceUrls } from "@/lib/material-faces";
import { presentCategories, type Material } from "@/lib/types";

// Chooses one material from a list, with the inventory page's way of finding
// things: a search over name, type and supplier, and the type, colour and size
// filters. The list can be browsed without typing. Used by the photo import's
// review for inventory materials and for lots.

/** Rows shown at once. Past this the owner is asked to narrow down, which is
 * quicker than scrolling a long list. */
const SHOWN = 40;

interface Props {
  materials: Material[];
  onChoose: (id: string) => void;
  /** Lots have no drawn look, so the colour and size filters are left out. */
  filters?: boolean;
  searchPlaceholder?: string;
  /** What is being searched, for screen readers. */
  searchLabel?: string;
  emptyText?: string;
}

export default function MaterialPicker({
  materials,
  onChoose,
  filters = true,
  searchPlaceholder,
  searchLabel,
  emptyText = "Nothing to choose from.",
}: Props) {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [family, setFamily] = useState("");
  const [size, setSize] = useState("");

  const categories = useMemo(() => presentCategories(materials), [materials]);
  // The list follows typing a beat behind, so the rows (and their face photos)
  // aren't recomputed and re-fetched on every keystroke.
  const deferredSearch = useDeferredValue(search);
  const matches = useMemo(() => {
    const term = deferredSearch.trim().toLowerCase();
    return materials
      .filter(
        (m) =>
          !term ||
          m.name.toLowerCase().includes(term) ||
          m.category.toLowerCase().includes(term) ||
          m.supplier.toLowerCase().includes(term)
      )
      .filter((m) => !category || m.category === category)
      .filter((m) => !family || colorFamilyOf(m.visual) === family)
      .filter((m) => !size || sizeBucketOf(m.visual) === size)
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [materials, deferredSearch, category, family, size]);
  const shown = matches.slice(0, SHOWN);
  const faceUrls = useFaceUrls(shown.map((m) => m.face_path));

  if (materials.length === 0) {
    return <p className="mt-2 text-sm text-gray-600">{emptyText}</p>;
  }

  return (
    <div className="mt-2 space-y-2">
      <div className="flex flex-wrap gap-2">
        <SearchField
          value={search}
          onChange={setSearch}
          placeholder={searchPlaceholder}
          className="min-w-48 flex-1"
          ariaLabel={searchLabel}
          autoFocus
        />
        {filters ? (
          <BeadFilters
            familyFilter={family}
            sizeFilter={size}
            onFamilyChange={setFamily}
            onSizeChange={setSize}
            categories={categories}
            categoryFilter={category}
            onCategoryChange={setCategory}
          />
        ) : (
          categories.length > 1 && (
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              aria-label="Filter by type"
              className="px-3 py-2 border border-gray-300 rounded-md text-sm bg-white"
            >
              <option value="">All types</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          )
        )}
      </div>
      <p role="status" className="text-xs text-gray-600">
        {matches.length === 0
          ? "No matches. Try a different search or clear a filter."
          : matches.length > SHOWN
            ? `Showing ${SHOWN} of ${matches.length}. Search or filter to narrow it down.`
            : `${matches.length} match${matches.length === 1 ? "" : "es"}`}
      </p>
      {shown.length > 0 && (
        <ul className="max-h-72 divide-y divide-gray-100 overflow-y-auto rounded-md border border-gray-200 bg-white">
          {shown.map((m) => (
            <li key={m.id}>
              <button
                type="button"
                onClick={() => onChoose(m.id)}
                className="flex w-full items-center gap-3 px-2 py-1.5 text-left hover:bg-purple-50"
              >
                <span className="flex w-9 shrink-0 justify-center" aria-hidden>
                  {m.visual ? (
                    <BeadSwatch visual={m.visual} size={28} seed={m.id} face={faceUrlOf(m, faceUrls)} />
                  ) : (
                    <span className="h-6 w-6 rounded bg-gray-100" />
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block break-words text-sm text-gray-900">{m.name}</span>
                  <span className="block text-xs text-gray-500">
                    {[
                      m.category,
                      formatSizeMm(m.visual),
                      m.supplier,
                      isLot(m)
                        ? `${m.quantity} ${m.unit_type}, $${lotPrice(m).toFixed(2)}`
                        : `${m.quantity} in stock`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
