"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogOut } from "lucide-react";
import { useSession } from "@/components/AuthGate";
import { signOut } from "@/lib/auth";

// Short labels keep the bar on one line at phone widths.
const LINKS = [
  { href: "/", label: "Designs", short: "Designs" },
  { href: "/inventory", label: "Inventory", short: "Inventory" },
  { href: "/queue", label: "Import queue", short: "Queue" },
  { href: "/add", label: "Add photos", short: "Add" },
  { href: "/pricing", label: "Pricing & Listing", short: "Pricing" },
];

export default function NavBar() {
  const pathname = usePathname();
  const session = useSession();
  return (
    <header className="border-b border-gray-200 bg-white">
      <nav className="max-w-6xl mx-auto px-3 sm:px-6 flex items-center gap-3 sm:gap-6 h-12 whitespace-nowrap">
        <Link href="/" className="font-semibold text-purple-700" title="Jewelry Design Tool">
          <span className="sm:hidden">JDT</span>
          <span className="hidden sm:inline">Jewelry Design Tool</span>
        </Link>
        {LINKS.map((link) => (
          <Link
            key={link.href}
            href={link.href}
            className={`text-sm h-full flex items-center border-b-2 ${
              pathname === link.href || (link.href === "/" && pathname.startsWith("/design/"))
                ? "border-purple-600 text-purple-700 font-medium"
                : "border-transparent text-gray-600 hover:text-gray-900"
            }`}
          >
            <span className="sm:hidden">{link.short}</span>
            <span className="hidden sm:inline">{link.label}</span>
          </Link>
        ))}
        {session && (
          <span className="ml-auto flex items-center gap-3 text-sm text-gray-500">
            <span className="hidden sm:inline">{session.user.email}</span>
            <button
              onClick={() => signOut()}
              className="p-1.5 text-gray-400 hover:text-gray-700 rounded"
              title="Sign out"
              aria-label="Sign out"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </span>
        )}
      </nav>
    </header>
  );
}
