"use client";

import Link from "next/link";

// The header of one design's pages: a way back to the list, and the two views
// of the piece. A design is the unit of navigation: its board and its pricing
// and listing are tabs of the same thing, at /design/[id] and
// /design/[id]/pricing.

interface Props {
  /** Null for a design that hasn't been saved yet: it has no pricing tab. */
  designId: string | null;
  active: "board" | "pricing";
}

// A pill switch on a tinted track, not the top nav's underlined links: the two
// sit close together, and these need to read as "views of this design".
const tabClass = (on: boolean) =>
  `inline-flex min-h-10 items-center rounded-md px-4 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 ${
    on ? "bg-white text-purple-700 shadow-sm" : "text-gray-600 hover:text-gray-900"
  }`;

export default function DesignTabs({ designId, active }: Props) {
  return (
    <div className="mb-6">
      <Link
        href="/"
        className="-ml-1 flex min-h-11 w-fit items-center px-1 text-sm text-purple-700 hover:text-purple-900"
      >
        ← All designs
      </Link>
      <nav
        aria-label="Design views"
        className="mt-1 flex w-fit max-w-full gap-1 rounded-lg bg-gray-100 p-1"
      >
        <Link
          href={designId ? `/design/${designId}` : "/design/new"}
          aria-current={active === "board" ? "page" : undefined}
          className={tabClass(active === "board")}
        >
          Board
        </Link>
        {designId ? (
          <Link
            href={`/design/${designId}/pricing`}
            aria-current={active === "pricing" ? "page" : undefined}
            className={tabClass(active === "pricing")}
          >
            Pricing &amp; listing
          </Link>
        ) : (
          <span
            aria-disabled="true"
            className="inline-flex min-h-10 items-center rounded-md px-4 text-sm font-medium text-gray-400"
          >
            Pricing &amp; listing (save first)
          </span>
        )}
      </nav>
    </div>
  );
}
