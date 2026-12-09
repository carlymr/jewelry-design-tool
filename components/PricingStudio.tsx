"use client";

import Link from "next/link";
import GenericBadge from "@/components/GenericBadge";
import { isGeneric } from "@/lib/generic-catalog";
import { isLot } from "@/lib/lots";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Camera,
  Check,
  Copy,
  DollarSign,
  Download,
  ExternalLink,
  Pencil,
  Plus,
  Save,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import BeadSwatch from "@/components/BeadSwatch";
import EtsyPublish, { EtsyConnectionBar } from "@/components/EtsyPublish";
import EtsyListingPicker from "@/components/EtsyListingPicker";
import EtsyUpdate from "@/components/EtsyUpdate";
import PhotoLightbox from "@/components/PhotoLightbox";
import ShippingPanel from "@/components/ShippingPanel";
import {
  CURRENT_ERA_WHEN_MADE,
  etsyListingId,
  fetchEtsyShop,
  type EtsyListingSummary,
  type EtsyShopInfo,
} from "@/lib/etsy";
import { useSession } from "@/components/AuthGate";
import { apiHeaders } from "@/lib/auth";
import { listDesigns, updateDesign } from "@/lib/designs";
import {
  DESIGN_PHOTOS_BUCKET,
  deleteDesignPhotos,
  uploadDesignPhoto,
} from "@/lib/design-photos";
import { useOwnedPhotoUrls } from "@/lib/photo-urls";
import { advanceMm } from "@/lib/bezel-fit";
import { strandUse } from "@/lib/stock-use";
import { pieceHeft, presetsFrom, resolveShipping, type DesignShipping } from "@/lib/shipping";
import { faceUrlOf, useFaceUrls } from "@/lib/material-faces";
import {
  loadPricingSettings,
  savePricingSettings,
  type PricingSettings as Settings,
} from "@/lib/settings";
import {
  DESIGN_STATUSES,
  DESIGN_STATUS_LABELS,
  MAX_DESIGN_PHOTOS,
  type Design,
  type DesignExtra,
  type DesignListing,
  type DesignStatus,
  type Material,
} from "@/lib/types";

const MM_PER_INCH = 25.4;
const NO_URLS: Record<string, string> = {};
/** How far the laid-out strand may be from the target length before the
 * pricing tab points it out. */
const LENGTH_LEEWAY_IN = 1;
const SETTINGS_KEY = "pricing-settings";
// Working-copy draft persisted to localStorage so leaving the tab, a reload, or
// a closed window can't lose an unsaved (and paid-for) generated listing — same
// safety net as the design board's strand draft.
const DRAFT_KEY = "pricing-draft";
// Pricing inputs and the listing autosave to the design this long after the
// last edit; the localStorage draft covers the gap and failed saves.
const AUTOSAVE_MS = 1000;

interface PricingDraft {
  selectedId: string | null;
  laborHours: string;
  extras: DesignExtra[];
  listing: DesignListing | null;
  /** Absent on drafts written before shipping presets (GRA-65). */
  shipping?: DesignShipping | null;
}

// Business-wide knobs, shared across designs (kept as strings so inputs can
// be cleared while typing, like the original artifact tool). Templates keep
// title/description format consistent across the whole store. The store of
// record is user_settings in the DB (lib/settings.ts); localStorage is a
// cache and offline fallback.
// Selling-price rounding choices for the Rates panel ("0" = exact).
const ROUNDING_OPTIONS = [
  ["0", "Exact"],
  ["1", "Nearest $1"],
  ["5", "Nearest $5"],
  ["10", "Nearest $10"],
] as const;

const DEFAULT_SETTINGS: Settings = {
  hourly_rate: "25",
  overhead_pct: "15",
  markup_pct: "200",
  price_rounding: "0",
  etsy_when_made: CURRENT_ERA_WHEN_MADE,
  etsy_shipping_profile_id: "",
  etsy_processing_profile_id: "",
  etsy_return_policy_id: "",
  etsy_category_necklace: "",
  etsy_category_bracelet: "",
  etsy_section_necklace: "",
  etsy_section_bracelet: "",
  etsy_item_weight: "",
  etsy_item_weight_unit: "oz",
  etsy_item_length: "",
  etsy_item_width: "",
  etsy_item_height: "",
  etsy_item_dimensions_unit: "in",
  style_guidelines: "",
  title_template: "",
  description_template: "",
};

/** Marks the local settings copy as holding edits the account doesn't have
 * yet (GRA-73): set on every edit, cleared when a save of the latest copy
 * lands. The load prefers a marked local copy over the account's older one. */
const unsavedKey = (settingsKey: string) => `${settingsKey}:unsaved`;
function markSettingsUnsaved(settingsKey: string, unsaved: boolean) {
  try {
    if (unsaved) localStorage.setItem(unsavedKey(settingsKey), "1");
    else localStorage.removeItem(unsavedKey(settingsKey));
  } catch {
    // without the mark the account's copy wins, as it did before
  }
}
function hasUnsavedSettings(settingsKey: string): boolean {
  try {
    return localStorage.getItem(unsavedKey(settingsKey)) === "1";
  } catch {
    return false;
  }
}

function loadLocalSettings(key: string): Settings | null {
  try {
    // Fall back to the pre-auth global key so rates saved before per-user
    // namespacing carry over to the first account that signs in.
    const raw = localStorage.getItem(key) ?? localStorage.getItem(SETTINGS_KEY);
    if (raw) return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    // fall through to null
  }
  return null;
}

interface Props {
  materials: Material[];
  /** The design this page prices: the pricing tab of /design/[id]. */
  designId: string;
}

/** The piece's Etsy listing is (or was) public, not a draft. */
const isLiveOnEtsy = (status: DesignStatus) => status === "listed" || status === "sold";

/** Where the picker row's Etsy link goes: the public listing once the piece
 * is live, the seller's listing editor before that, since a published draft's
 * public URL is a "not found" page until it's activated. */
function etsyLinkHref(url: string, status: DesignStatus): string {
  const id = /etsy\.com\/listing\/(\d+)/.exec(url)?.[1];
  return id && !isLiveOnEtsy(status)
    ? `https://www.etsy.com/your/shops/me/listing-editor/edit/${id}`
    : url;
}

/** Copies one listing field for pasting into Etsy's form, which takes each
 * field separately. */
function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(t);
  }, [copied]);
  return (
    <button
      type="button"
      onClick={() =>
        navigator.clipboard.writeText(text).then(
          () => setCopied(true),
          () => {}
        )
      }
      className="flex items-center px-2 py-1 text-xs border border-gray-300 rounded-md bg-white hover:bg-gray-100 text-gray-700"
      title={`Copy ${label.toLowerCase()}`}
    >
      {copied ? (
        <Check className="w-3 h-3 mr-1 text-green-600" />
      ) : (
        <Copy className="w-3 h-3 mr-1" />
      )}
      {copied ? "Copied" : `Copy ${label.toLowerCase()}`}
    </button>
  );
}

export default function PricingStudio({ materials, designId }: Props) {
  // Settings and drafts are namespaced per account so nothing leaks between
  // sign-ins on a shared browser.
  const session = useSession();
  const settingsKey = `${SETTINGS_KEY}:${session?.user.id ?? "local"}`;
  // One draft per design, so another design's unsaved pricing is never read
  // or overwritten here.
  const draftKey = `${DRAFT_KEY}:${session?.user.id ?? "local"}:${designId}`;

  const [designs, setDesigns] = useState<Design[]>([]);
  const [designsLoaded, setDesignsLoaded] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [error, setError] = useState("");

  // per-design pricing inputs
  const [laborHours, setLaborHours] = useState("");
  const [extras, setExtras] = useState<DesignExtra[]>([]);
  const [listing, setListing] = useState<DesignListing | null>(null);
  // The design's shipping preset and override (GRA-65); null = suggested.
  const [shipping, setShipping] = useState<DesignShipping | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  // Why the last autosave failed; its own banner, so other actions clearing
  // the general error can't hide it while Retry save is still showing.
  const [saveError, setSaveError] = useState<string | null>(null);
  const saveFailed = saveError !== null;
  const [generating, setGenerating] = useState(false);

  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  // Both config panels start collapsed: they're set-once knobs, and the point
  // of the page is the listing, not the configuration.
  const [showTemplates, setShowTemplates] = useState(false);
  const [showRates, setShowRates] = useState(false);
  const [showExtraSearch, setShowExtraSearch] = useState(false);
  const [extraSearch, setExtraSearch] = useState("");

  // Photos of the finished piece (GRA-38) and the design's listing status
  // are design metadata, written straight to the row rather than through the
  // pricing draft's Save — an uploaded file must be recorded right away or
  // it's orphaned in storage.
  const [uploadingPhotos, setUploadingPhotos] = useState(false);
  // The photo open at full size (GRA-62), by path.
  const [zoomedPhoto, setZoomedPhoto] = useState<string | null>(null);
  const [etsyUrlInput, setEtsyUrlInput] = useState("");
  const [pickingListing, setPickingListing] = useState(false);
  const photoInputRef = useRef<HTMLInputElement>(null);

  // Etsy connection (GRA-37), loaded once for the page: the bar at the top
  // shows it and the listing card's publish panel needs its shop options.
  const [etsyShop, setEtsyShop] = useState<EtsyShopInfo | null>(null);
  const [etsyError, setEtsyError] = useState("");
  const loadEtsyShop = () => {
    setEtsyError("");
    fetchEtsyShop()
      .then(setEtsyShop)
      .catch((e) => setEtsyError(e instanceof Error ? e.message : "Couldn't reach Etsy"));
  };
  useEffect(loadEtsyShop, []);

  const materialById = useMemo(
    () => new Map(materials.map((m) => [m.id, m])),
    [materials]
  );
  const faceUrls = useFaceUrls(materials.map((m) => m.face_path));

  const SETTINGS_SAVE_ERROR =
    "Couldn't save settings to your account — they're kept on this device for now.";
  const settingsSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingSettings = useRef<Settings | null>(null);

  // --- settings: the account's copy wins, except that a local copy marked
  // unsaved (a save that didn't land, GRA-73) wins and is saved again. The
  // local copy is also the fallback when the account can't be read, and the
  // one-time migration source for pre-0009 users, whose only copy is local ---
  const clearUnsavedUnlessEdited = () => {
    // An edit made since has marked a newer copy; its own save clears it.
    if (!pendingSettings.current) markSettingsUnsaved(settingsKey, false);
  };
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const local = loadLocalSettings(settingsKey);
      try {
        const remote = await loadPricingSettings();
        if (cancelled) return;
        if (remote && local && hasUnsavedSettings(settingsKey)) {
          // An earlier save of these edits failed: they are newer than the
          // account's copy, so keep them and try the save again.
          setSettings(local);
          savePricingSettings(local)
            .then(clearUnsavedUnlessEdited)
            .catch(() => {
              if (!cancelled) setError(SETTINGS_SAVE_ERROR);
            });
        } else if (remote) {
          const merged = { ...DEFAULT_SETTINGS, ...remote };
          setSettings(merged);
          try {
            localStorage.setItem(settingsKey, JSON.stringify(merged));
          } catch {
            // cache refresh only
          }
          // A mark with no readable local copy has nothing left to protect.
          clearUnsavedUnlessEdited();
        } else if (local) {
          setSettings(local);
          savePricingSettings(local)
            .then(clearUnsavedUnlessEdited)
            .catch(() => {
              // still cached locally; the next edit retries
            });
        }
      } catch {
        if (!cancelled && local) setSettings(local);
      } finally {
        if (!cancelled) setSettingsLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [settingsKey]);

  // Debounced DB write so typing in a template doesn't upsert per keystroke;
  // localStorage is written synchronously as the safety net in between.
  const flushSettings = (next: Settings) =>
    savePricingSettings(next)
      .then(() => {
        if (pendingSettings.current === next) {
          pendingSettings.current = null;
          markSettingsUnsaved(settingsKey, false);
        }
        // A transient failure shouldn't leave the banner up after a save lands.
        setError((e) => (e === SETTINGS_SAVE_ERROR ? "" : e));
      })
      .catch(() => setError(SETTINGS_SAVE_ERROR));
  const updateSettings = (fields: Partial<Settings>) => {
    const next = { ...settings, ...fields };
    setSettings(next);
    try {
      localStorage.setItem(settingsKey, JSON.stringify(next));
    } catch {
      // losing the cache is fine
    }
    markSettingsUnsaved(settingsKey, true);
    pendingSettings.current = next;
    if (settingsSaveTimer.current) clearTimeout(settingsSaveTimer.current);
    settingsSaveTimer.current = setTimeout(() => flushSettings(next), 800);
  };
  // The panels' explicit Save buttons: write immediately and re-collapse, so
  // a long templates panel doesn't stay parked above the listing.
  const saveSettingsAndClose = (collapse: () => void) => {
    if (settingsSaveTimer.current) clearTimeout(settingsSaveTimer.current);
    if (pendingSettings.current) flushSettings(pendingSettings.current);
    collapse();
  };
  useEffect(
    () => () => {
      // Flush a pending settings write on unmount so navigating away right
      // after an edit doesn't drop it.
      if (settingsSaveTimer.current) clearTimeout(settingsSaveTimer.current);
      if (pendingSettings.current)
        savePricingSettings(pendingSettings.current)
          .then(() => markSettingsUnsaved(settingsKey, false))
          .catch(() => {});
    },
    []
  );

  // --- read any unsaved draft (must be declared before the persist effect:
  // both run on mount, and the clean-state persist would clear it first) ---
  const draftRef = useRef<PricingDraft | null>(null);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(draftKey);
      if (raw) draftRef.current = JSON.parse(raw);
      // Before drafts were kept per design there was one for the whole page.
      // If it belongs to this design it's adopted; either way it's removed.
      const oldKey = `${DRAFT_KEY}:${session?.user.id ?? "local"}`;
      const old = localStorage.getItem(oldKey);
      if (old) {
        const parsed = JSON.parse(old) as PricingDraft;
        if (!draftRef.current && parsed?.selectedId === designId) draftRef.current = parsed;
        localStorage.removeItem(oldKey);
      }
    } catch {
      // A corrupt draft shouldn't break the page.
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // --- persist the working copy while dirty; clear it once saved/discarded ---
  useEffect(() => {
    try {
      if (!dirty) {
        // Not before the design has loaded: until then the stored draft is the
        // only copy, and leaving the tab early would lose it.
        if (designsLoaded) localStorage.removeItem(draftKey);
      } else {
        localStorage.setItem(
          draftKey,
          JSON.stringify({ selectedId, laborHours, extras, listing, shipping })
        );
      }
    } catch {
      // Quota/private-mode failures just lose the safety net, nothing else.
    }
  }, [dirty, designsLoaded, selectedId, laborHours, extras, listing, shipping, draftKey]);

  const applyDesign = (design: Design) => {
    setSelectedId(design.id);
    setLaborHours(
      design.pricing?.labor_hours ? String(design.pricing.labor_hours) : ""
    );
    setExtras(design.pricing?.extras ?? []);
    setListing(design.listing);
    setShipping(design.pricing?.shipping ?? null);
    setDirty(false);
    setShowExtraSearch(false);
    setError("");
    setSaveError(null);
  };

  useEffect(() => {
    listDesigns()
      .then((loaded) => {
        setDesigns(loaded);
        setDesignsLoaded(true);
        const found = loaded.find((d) => d.id === designId);
        if (!found) return; // rendered as "not in your list" below
        applyDesign(found);
        // An unsaved draft for this same design goes on top of the saved copy.
        const draft = draftRef.current;
        if (draft && draft.selectedId === designId) {
          if (typeof draft.laborHours === "string") setLaborHours(draft.laborHours);
          if (Array.isArray(draft.extras)) setExtras(draft.extras);
          if (draft.listing !== undefined) setListing(draft.listing);
          if (draft.shipping !== undefined) setShipping(draft.shipping);
          setDirty(true);
        }
      })
      .catch((e) =>
        setError(e instanceof Error ? e.message : "Failed to load designs")
      );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const design = designs.find((d) => d.id === selectedId) ?? null;
  // The ?? covers rows read before migration 0013 adds the columns.
  const photoPaths = useMemo(() => design?.photo_paths ?? [], [design]);
  const status: DesignStatus = design?.status ?? "design";
  // A piece that isn't for sale (GRA-67) gets no prompts to list it: no link
  // picker, URL field or publish panel unless it's already linked. The listing
  // itself can still be drafted, and changing the status brings them back.
  const keeping = status === "keeping";
  // Another draft must not replace the link to a live listing (GRA-74).
  // Status is the test: a linked piece that is Listed or Sold is taken to be
  // live, and a link at any other status to be an earlier draft.
  const linkIsLive = !!design?.etsy_listing_url && isLiveOnEtsy(status);

  useEffect(() => {
    setEtsyUrlInput(design?.etsy_listing_url ?? "");
  }, [design?.id, design?.etsy_listing_url]);

  // Thumbnails for the strip, the originals for the lightbox (signed now, but
  // only downloaded when one is opened).
  const photoThumbs = useOwnedPhotoUrls(DESIGN_PHOTOS_BUCKET, photoPaths, "thumb") ?? NO_URLS;
  const photoUrls = useOwnedPhotoUrls(DESIGN_PHOTOS_BUCKET, photoPaths, "full") ?? NO_URLS;
  // The lightbox steps through the photos that have a display URL.
  const shownPhotos = photoPaths.filter((p) => photoUrls[p]);
  const zoomedIndex = zoomedPhoto ? shownPhotos.indexOf(zoomedPhoto) : -1;

  /** Write design metadata (photos, status, Etsy link) and refresh the row
   * in place. The pricing working copy lives in separate state, so replacing
   * the row doesn't disturb unsaved pricing or listing edits. */
  const patchDesign = async (
    id: string,
    fields: Partial<Pick<Design, "photo_paths" | "status" | "etsy_listing_url">>
  ) => {
    const saved = await updateDesign(id, fields);
    setDesigns((ds) => ds.map((d) => (d.id === saved.id ? saved : d)));
    return saved;
  };

  const addPhotos = async (files: FileList | null) => {
    if (!design || !files || files.length === 0) return;
    const room = MAX_DESIGN_PHOTOS - photoPaths.length;
    const picked = Array.from(files).slice(0, Math.max(0, room));
    if (picked.length === 0) return;
    setUploadingPhotos(true);
    setError("");
    const uploaded: string[] = [];
    try {
      for (const file of picked) uploaded.push(await uploadDesignPhoto(design.id, file));
      await patchDesign(design.id, { photo_paths: [...photoPaths, ...uploaded] });
      if (files.length > picked.length) {
        setError(`A design holds up to ${MAX_DESIGN_PHOTOS} photos; the rest were skipped.`);
      }
    } catch (e) {
      // Nothing points at files that didn't make it into the row.
      deleteDesignPhotos(uploaded).catch(() => {});
      setError(e instanceof Error ? e.message : "Photo upload failed");
    } finally {
      setUploadingPhotos(false);
      if (photoInputRef.current) photoInputRef.current.value = "";
    }
  };

  const removePhoto = async (path: string) => {
    if (!design || !confirm("Delete this photo?")) return;
    setError("");
    try {
      await patchDesign(design.id, { photo_paths: photoPaths.filter((p) => p !== path) });
      // The row no longer references it; a failed file delete only wastes space.
      deleteDesignPhotos([path]).catch(() => {});
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to remove photo");
    }
  };

  const makePrimaryPhoto = async (path: string) => {
    if (!design) return;
    setError("");
    try {
      await patchDesign(design.id, {
        photo_paths: [path, ...photoPaths.filter((p) => p !== path)],
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to reorder photos");
    }
  };

  const changeStatus = async (next: DesignStatus) => {
    if (!design) return;
    setError("");
    try {
      await patchDesign(design.id, { status: next });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to update status");
    }
  };

  const saveEtsyUrl = async (value = etsyUrlInput, sold = false) => {
    if (!design) return;
    const url = value.trim();
    if (url === (design.etsy_listing_url ?? "")) return;
    if (url && !/^https:\/\/([\w-]+\.)*etsy\.com\//i.test(url)) {
      setError("That doesn't look like an Etsy link — paste the listing's https://www.etsy.com/… URL.");
      return;
    }
    setError("");
    try {
      // Linking a listing implies the piece is listed, unless it's already
      // sold; linking a sold-out listing implies it sold. A piece being kept
      // or archived keeps its status.
      const unsold = status === "design" || status === "construction" || status === "finished";
      await patchDesign(design.id, {
        etsy_listing_url: url || null,
        ...(url && sold && (unsold || status === "listed")
          ? { status: "sold" as const }
          : url && unsold
            ? { status: "listed" as const }
            : {}),
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to save the Etsy link");
    }
  };

  // Which other design each Etsy listing is linked to (GRA-64), so the link
  // picker can mark listings that are already taken instead of hiding them.
  const linkedDesignNames = useMemo(() => {
    const names = new Map<number, string>();
    for (const d of designs) {
      const id = etsyListingId(d.etsy_listing_url);
      if (id !== null && d.id !== selectedId && !names.has(id)) names.set(id, d.name);
    }
    return names;
  }, [designs, selectedId]);
  const listingNotes = useMemo(() => {
    const notes = new Map<number, string>();
    linkedDesignNames.forEach((name, id) => notes.set(id, `Already linked to ${name}`));
    const own = etsyListingId(design?.etsy_listing_url);
    if (own !== null) notes.set(own, "Linked to this design");
    return notes;
  }, [linkedDesignNames, design?.etsy_listing_url]);

  /** Links one of the shop's listings to this design. Only the link (and the
   * status it implies) is written: nothing goes to Etsy, and the design's
   * name, photos, listing text and board are left as they are. The field is
   * filled by the effect above once the write lands, so a failed write
   * doesn't leave it showing a link that isn't saved. */
  const linkListing = (picked: EtsyListingSummary) => {
    const other = linkedDesignNames.get(picked.listing_id);
    if (
      other !== undefined &&
      !confirm(`This listing is already linked to "${other}". Link it to this design as well?`)
    ) {
      return;
    }
    setPickingListing(false);
    saveEtsyUrl(picked.url, picked.sold);
  };

  const unlinkListing = () => {
    if (
      !confirm(
        "Remove the link to this Etsy listing? Nothing changes on Etsy, and the status stays as it is."
      )
    ) {
      return;
    }
    saveEtsyUrl("");
  };

  // --- materials usage derived from the actual design ---
  const beadUsage = useMemo(() => {
    if (!design) return [];
    // The board's own count: a cabochon's bezel setting (GRA-29) or bail
    // (GRA-61) is used material like any other, and a stale one is dropped.
    const counts = strandUse(design.beads ?? [], materialById);
    return Array.from(counts, ([materialId, count]) => {
      const material = materialById.get(materialId) ?? null;
      return {
        materialId,
        material,
        count,
        cost: (material?.unit_cost ?? 0) * count,
      };
    }).sort((a, b) =>
      (a.material?.name ?? "").localeCompare(b.material?.name ?? "")
    );
  }, [design, materialById]);

  const strandIn = useMemo(() => {
    if (!design) return 0;
    // The same measure as the design board: a pendant (or a stone in a
    // setting) takes up only its bail's width on the string, since the stone
    // hangs below it. Adding the stone's full height made this read long.
    const mm = (design.beads ?? []).reduce((sum, b) => sum + advanceMm(b, materialById), 0);
    return mm / MM_PER_INCH;
  }, [design, materialById]);

  // --- shipping (GRA-65): the package this design's listing gets on Etsy ---
  const shippingPresets = useMemo(() => presetsFrom(settings), [settings]);
  const heft = useMemo(
    () => pieceHeft(design?.beads ?? [], materialById),
    [design, materialById]
  );
  const resolvedShipping = useMemo(
    () => resolveShipping(shipping, shippingPresets, heft),
    [shipping, shippingPresets, heft]
  );

  // The design's stated length, and how far the laid-out strand is from it.
  // Measurements aren't exact, so only a gap past the leeway is worth a warning.
  const targetIn = design ? Number(design.target_length_mm) / MM_PER_INCH : 0;
  const lengthGapIn = targetIn > 0 && strandIn > 0 ? Math.abs(strandIn - targetIn) : 0;

  // --- cost math (same model as the original artifact tool) ---
  const costs = useMemo(() => {
    const beadsCost = beadUsage.reduce((sum, u) => sum + u.cost, 0);
    const extrasCost = extras.reduce(
      (sum, e) => sum + (materialById.get(e.material_id)?.unit_cost ?? 0) * e.quantity,
      0
    );
    const materialsCost = beadsCost + extrasCost;
    const laborCost =
      (parseFloat(laborHours) || 0) * (parseFloat(settings.hourly_rate) || 0);
    const directCosts = materialsCost + laborCost;
    const overhead = directCosts * ((parseFloat(settings.overhead_pct) || 0) / 100);
    const totalCost = directCosts + overhead;
    const calculatedPrice = totalCost * ((parseFloat(settings.markup_pct) || 0) / 100);
    // Round to the nearest step, but never down to $0 for a piece that costs
    // something. Everything downstream (listing price, profit, the
    // out-of-date check) uses the rounded figure.
    const step = parseFloat(settings.price_rounding) || 0;
    const sellingPrice =
      step > 0 && calculatedPrice > 0
        ? Math.max(step, Math.round(calculatedPrice / step) * step)
        : calculatedPrice;
    return {
      materialsCost,
      laborCost,
      overhead,
      totalCost,
      calculatedPrice,
      sellingPrice,
      profit: sellingPrice - totalCost,
    };
  }, [beadUsage, extras, laborHours, settings, materialById]);

  // --- extras editing ---
  const addExtra = (material: Material) => {
    const existing = extras.find((e) => e.material_id === material.id);
    setExtras(
      existing
        ? extras.map((e) =>
            e.material_id === material.id ? { ...e, quantity: e.quantity + 1 } : e
          )
        : [...extras, { material_id: material.id, quantity: 1 }]
    );
    setDirty(true);
    setShowExtraSearch(false);
    setExtraSearch("");
  };

  const setExtraQuantity = (materialId: string, quantity: number) => {
    setExtras(
      extras.map((e) => (e.material_id === materialId ? { ...e, quantity } : e))
    );
    setDirty(true);
  };

  const removeExtra = (materialId: string) => {
    setExtras(extras.filter((e) => e.material_id !== materialId));
    setDirty(true);
  };

  // Deleted inventory items price as $0, which silently understates the
  // totals — surface it once, above the materials list.
  const missingCount =
    beadUsage.filter((u) => !u.material).length +
    extras.filter((e) => !materialById.get(e.material_id)).length;

  const extraCandidates = useMemo(() => {
    const term = extraSearch.toLowerCase();
    return materials
      // A lot's price is for the whole bag; its items are what a piece uses.
      .filter((m) => !isLot(m))
      .filter(
        (m) =>
          m.name.toLowerCase().includes(term) ||
          m.category.toLowerCase().includes(term)
      )
      .slice(0, 30);
  }, [materials, extraSearch]);

  // --- listing generation ---
  const generateListing = async () => {
    if (!design) return;
    if (listing && !confirm("Replace the current listing? Any edits to it will be lost."))
      return;
    setGenerating(true);
    setError("");
    try {
      // Names alone lose treatments (a dyed "galaxy" tiger's eye is inventoried
      // as plain Tiger's Eye per the naming standard), so send the stored
      // visual and the verbatim supplier listing too — the route folds them
      // into the prompt so colors come from the actual beads.
      const toListingMaterial = (m: Material, quantity: number) => ({
        name: m.name,
        quantity,
        visual: m.visual ?? undefined,
        source: m.source
          ? {
              listing_title: m.source.listing_title.slice(0, 1000),
              variation: m.source.variation?.slice(0, 1000) ?? null,
            }
          : undefined,
      });
      const usedMaterials = [
        ...beadUsage
          .filter((u) => u.material)
          .map((u) => toListingMaterial(u.material!, u.count)),
        ...extras
          .flatMap((e) => {
            const m = materialById.get(e.material_id);
            return m && e.quantity > 0 ? [toListingMaterial(m, e.quantity)] : [];
          }),
      ];
      if (usedMaterials.length === 0) {
        setError("This design has no materials to describe yet.");
        return;
      }
      const res = await fetch("/api/generate-listing", {
        method: "POST",
        headers: await apiHeaders(),
        body: JSON.stringify({
          design_name: design.name,
          materials: usedMaterials,
          price: costs.sellingPrice,
          labor_hours: parseFloat(laborHours) || undefined,
          // The listing states the design's target length: the piece's real
          // length. What's laid out on the board runs short of it (no clasp).
          length_in: targetIn > 0 ? targetIn : undefined,
          style_guidelines: settings.style_guidelines || undefined,
          title_template: settings.title_template || undefined,
          description_template: settings.description_template || undefined,
          photo_paths: photoPaths.length ? photoPaths : undefined,
        }),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || `Request failed (${res.status})`);
      setListing({ ...result.listing, price: costs.sellingPrice });
      setDirty(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to generate listing");
    } finally {
      setGenerating(false);
    }
  };

  const updateListing = (fields: Partial<DesignListing>) => {
    if (!listing) return;
    setListing({ ...listing, ...fields });
    setDirty(true);
  };

  // --- autosave: the working copy is written to the design shortly after
  // each edit, so a generated (paid-for) listing can't be lost by leaving
  // the page. Refs give the async save and the unmount flush the latest
  // values without re-subscribing. ---
  const working = { selectedId, laborHours, extras, listing, shipping };
  const workingRef = useRef(working);
  workingRef.current = working;
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  // The running save (with any queued follow-ups), so callers can wait for
  // the real outcome and at most one write is ever in flight.
  const inflightRef = useRef<Promise<boolean> | null>(null);
  const saveQueuedRef = useRef(false);

  const writeWorking = (w: typeof working) =>
    updateDesign(w.selectedId!, {
      pricing: {
        labor_hours: parseFloat(w.laborHours) || 0,
        extras: w.extras,
        ...(w.shipping ? { shipping: w.shipping } : {}),
      },
      listing: w.listing,
    });

  /** One write of the current working copy; resolves whether it succeeded. */
  const saveOnce = async (): Promise<boolean> => {
    const snap = workingRef.current;
    if (!snap.selectedId) return true;
    try {
      const saved = await writeWorking(snap);
      setDesigns((ds) => ds.map((d) => (d.id === saved.id ? saved : d)));
      const now = workingRef.current;
      // Edits made while the write was in flight stay dirty for the next save.
      if (
        now.selectedId === snap.selectedId &&
        now.laborHours === snap.laborHours &&
        now.extras === snap.extras &&
        now.listing === snap.listing &&
        now.shipping === snap.shipping
      ) {
        setDirty(false);
      }
      setSaveError(null);
      return true;
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : "unknown error");
      return false;
    }
  };

  /** Save now. A call made while a save is running queues one follow-up and
   * resolves with that follow-up's result, so it only reports success once
   * the latest edits are actually written. */
  const saveToDesign = (): Promise<boolean> => {
    if (inflightRef.current) {
      saveQueuedRef.current = true;
      return inflightRef.current;
    }
    setSaving(true);
    const run = (async () => {
      let ok = await saveOnce();
      while (saveQueuedRef.current) {
        saveQueuedRef.current = false;
        ok = await saveOnce();
      }
      return ok;
    })().finally(() => {
      inflightRef.current = null;
      setSaving(false);
    });
    inflightRef.current = run;
    return run;
  };

  useEffect(() => {
    // A failed save waits for Retry (or the next edit) instead of looping.
    if (!dirty || !selectedId || saveFailed) return;
    const t = setTimeout(() => {
      saveToDesign();
    }, AUTOSAVE_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dirty, selectedId, laborHours, extras, listing, shipping, saveFailed]);

  // An edit after a failure clears the failed state so autosave resumes.
  useEffect(() => {
    setSaveError(null);
  }, [laborHours, extras, listing, shipping]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  useEffect(
    () => () => {
      // Leaving the page (in-app navigation) inside the autosave window:
      // flush without waiting, but behind any save already in flight so an
      // older write can't land last. The localStorage draft is the backstop.
      if (dirtyRef.current && workingRef.current.selectedId) {
        const snap = workingRef.current;
        const stored = JSON.stringify(snap);
        (inflightRef.current ?? Promise.resolve(true))
          .then(() => writeWorking(snap))
          .then(() => {
            // Saved, so the draft has done its job. It's removed only if it's
            // still this exact copy: the owner may already be back and editing.
            if (localStorage.getItem(draftKey) === stored) localStorage.removeItem(draftKey);
          })
          .catch(() => {});
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const listingText = listing
    ? `TITLE:\n${listing.title}\n\nDESCRIPTION:\n${listing.description}\n\nTAGS:\n${listing.tags.join(", ")}\n\n${listing.materials?.length ? `MATERIALS:\n${listing.materials.join(", ")}\n\n` : ""}PRICE: $${listing.price.toFixed(2)}`
    : "";

  const downloadListing = () => {
    const blob = new Blob([listingText], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(design?.name ?? "listing").replace(/[^\w-]+/g, "-")}-etsy-listing.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const etsyBar = (
    <EtsyConnectionBar
      shop={etsyShop}
      loadError={etsyError}
      onRetry={loadEtsyShop}
      onChange={setEtsyShop}
    />
  );

  if (designsLoaded && !design) {
    return (
      <div className="space-y-4">
        {/* Connecting doesn't depend on having a design. */}
        {etsyBar}
        <div className="text-center py-12 text-gray-500">
          <p className="mb-2">That design isn&apos;t in your list.</p>
          <p className="text-sm">
            It may have been deleted. Pick one from{" "}
            <Link href="/" className="text-purple-700 underline">
              All designs
            </Link>
            .
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {etsyBar}

      {/* The design this tab is for */}
      <div className="bg-gray-50 p-4 rounded-lg flex flex-wrap items-center gap-3">
        <h1 className="text-lg font-semibold text-gray-900">{design?.name ?? "Loading…"}</h1>
        {design && (
          <span className="text-sm text-gray-600">
            {design.beads?.length ?? 0} beads · {targetIn.toFixed(2)}&quot; long
          </span>
        )}
        {design && lengthGapIn > LENGTH_LEEWAY_IN && (
          <span role="status" className="w-full text-sm text-amber-800">
            The strand on the board measures {strandIn.toFixed(2)}&quot;, {lengthGapIn.toFixed(1)}
            &quot; {strandIn > targetIn ? "over" : "under"} the {targetIn.toFixed(2)}&quot; target.
            The listing uses the target, so check which is right.
          </span>
        )}
        {design && (
          <label className="flex items-center gap-2 text-sm text-gray-700">
            Status
            <select
              value={status}
              onChange={(e) => changeStatus(e.target.value as DesignStatus)}
              className="px-2 py-1.5 border border-gray-300 rounded-md text-sm bg-white"
            >
              {DESIGN_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {DESIGN_STATUS_LABELS[s]}
                </option>
              ))}
            </select>
          </label>
        )}
        {/* The URL field shows once the piece is past Design, so pasting the
            link can itself mark it Listed; the picker is offered at any status.
            The buttons keep focus where it is (onMouseDown), so a half-typed
            URL isn't saved by the field's blur on the way to the click. */}
        {design &&
          (design.etsy_listing_url ||
            (!keeping && (status !== "design" || etsyShop?.connected))) && (
          <div className="flex items-center gap-1 min-w-0 w-full sm:w-auto sm:flex-1 sm:max-w-lg">
            {((status !== "design" && !keeping) || design.etsy_listing_url) && (
              <input
                type="url"
                value={etsyUrlInput}
                onChange={(e) => setEtsyUrlInput(e.target.value)}
                onBlur={() => saveEtsyUrl()}
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.currentTarget.blur();
                }}
                placeholder="Etsy listing URL"
                aria-label="Etsy listing URL"
                className="flex-1 min-w-0 px-2 py-1.5 border border-gray-300 rounded-md text-sm bg-white"
              />
            )}
            {etsyShop?.connected && (!keeping || design.etsy_listing_url) && (
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setPickingListing(true)}
                aria-label={design.etsy_listing_url ? "Change linked Etsy listing" : undefined}
                className="px-2 py-1.5 text-sm text-purple-700 hover:text-purple-900 whitespace-nowrap"
              >
                {design.etsy_listing_url ? "Change…" : "Link to Etsy listing…"}
              </button>
            )}
            {design.etsy_listing_url && (
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={unlinkListing}
                aria-label="Unlink Etsy listing"
                className="px-2 py-1.5 text-sm text-gray-600 hover:text-gray-900 whitespace-nowrap"
              >
                Unlink
              </button>
            )}
            {design.etsy_listing_url && (
              <a
                href={etsyLinkHref(design.etsy_listing_url, status)}
                target="_blank"
                rel="noopener noreferrer"
                className="p-1.5 text-purple-700 hover:text-purple-900"
                title={
                  status === "listed" || status === "sold"
                    ? "Open on Etsy"
                    : "Open in Etsy's listing editor (the public page appears once the listing is live)"
                }
              >
                <ExternalLink className="w-4 h-4" />
              </a>
            )}
          </div>
        )}
        {pickingListing && (
          <EtsyListingPicker
            title="Link to Etsy listing"
            notes={listingNotes}
            onClose={() => setPickingListing(false)}
            onPick={linkListing}
          />
        )}
        {/* Autosave status; doubles as Save now / Retry. */}
        <button
          onClick={() => {
            setSaveError(null);
            saveToDesign();
          }}
          disabled={saving || !dirty}
          className={`ml-auto flex items-center px-3 py-2 rounded-lg text-sm disabled:cursor-default ${
            saveFailed
              ? "bg-red-600 text-white hover:bg-red-700"
              : dirty && !saving
                ? "bg-purple-600 text-white hover:bg-purple-700"
                : "bg-white border border-gray-300 text-gray-600"
          }`}
          title={dirty && !saving && !saveFailed ? "Changes save automatically — click to save now" : undefined}
        >
          {saving || dirty ? (
            <Save className="w-4 h-4 mr-1" />
          ) : (
            <Check className="w-4 h-4 mr-1 text-green-600" />
          )}
          {saving
            ? "Saving…"
            : saveFailed
              ? "Retry save"
              : dirty
                ? "Unsaved changes"
                : "All changes saved"}
        </button>
      </div>

      {saveError !== null && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-lg">
          <p className="text-red-700 text-sm">
            Couldn&apos;t save your changes ({saveError}). They&apos;re kept on this
            device — use Retry save.
          </p>
        </div>
      )}

      {error && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-lg">
          <p className="text-red-700 text-sm">{error}</p>
        </div>
      )}

      {/* The listing is the point of the page, so it leads (and comes first on
          mobile); costs and materials sit in a sidebar on desktop. */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4 items-start">
        {/* Main column: the listing */}
        <div className="lg:col-span-3 bg-gray-50 p-6 rounded-lg">
          <div className="flex flex-wrap items-center gap-2 mb-4">
            <h2 className="text-xl font-semibold flex-1">Etsy Listing</h2>
            <button
              onClick={() => setShowTemplates((s) => !s)}
              className={`flex items-center px-3 py-2 border rounded-md text-sm ${
                showTemplates
                  ? "bg-purple-100 border-purple-300 text-purple-800"
                  : "bg-white border-gray-300 hover:bg-gray-100"
              }`}
            >
              <Pencil className="w-4 h-4 mr-1" />
              Templates &amp; style
            </button>
            <button
              onClick={generateListing}
              // Gated on settingsLoaded so a click right after page load can't
              // draft a listing (and price it) from default rates and empty
              // templates while the account's real settings are still in flight.
              disabled={
                generating ||
                !settingsLoaded ||
                !design ||
                (design.beads?.length ?? 0) + extras.length === 0
              }
              className="px-4 py-2 bg-gradient-to-r from-purple-600 to-pink-600 text-white rounded-lg hover:from-purple-700 hover:to-pink-700 disabled:from-gray-400 disabled:to-gray-400 disabled:cursor-not-allowed flex items-center text-sm"
            >
              <Sparkles className="w-4 h-4 mr-2" />
              {generating
                ? "Generating…"
                : listing
                  ? "Regenerate"
                  : "Generate Listing"}
            </button>
          </div>

          {showTemplates && (
            <div className="mb-4 p-4 bg-white border border-gray-200 rounded-lg space-y-4">
              {!settingsLoaded ? (
                <p className="text-sm text-gray-500">Loading settings…</p>
              ) : (
                <>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Title Template (Optional)
                    </label>
                    <input
                      type="text"
                      value={settings.title_template}
                      onChange={(e) =>
                        updateSettings({ title_template: e.target.value })
                      }
                      placeholder='e.g., [Primary stone] [type of piece] - [length] - [color]'
                      className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-purple-500 focus:border-purple-500 font-mono text-sm"
                    />
                    <p className="text-xs text-gray-500 mt-1">
                      Bracketed placeholders are filled in from the design; the
                      rest is kept verbatim, so every listing title has the same
                      shape.
                    </p>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Description Template (Optional)
                    </label>
                    <textarea
                      value={settings.description_template}
                      onChange={(e) =>
                        updateSettings({ description_template: e.target.value })
                      }
                      rows={4}
                      placeholder={
                        "Outline every description follows, e.g.:\n[One-sentence hook]\n\nMaterials: [stones and metals]\nLength: [length]\n\n[Care instructions]"
                      }
                      className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-purple-500 focus:border-purple-500 font-mono text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Style Guidelines (Optional)
                    </label>
                    <textarea
                      value={settings.style_guidelines}
                      onChange={(e) =>
                        updateSettings({ style_guidelines: e.target.value })
                      }
                      rows={3}
                      placeholder="e.g., Use elegant, luxury language. Focus on healing properties. Mention handcrafted quality and uniqueness."
                      className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-purple-500 focus:border-purple-500"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-xs text-gray-500">
                      Applied to every listing in the store and saved to your
                      account.
                    </p>
                    <button
                      onClick={() => saveSettingsAndClose(() => setShowTemplates(false))}
                      className="flex items-center px-3 py-2 bg-purple-600 text-white rounded-md hover:bg-purple-700 text-sm shrink-0"
                    >
                      <Save className="w-4 h-4 mr-1" />
                      Save &amp; close
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

          {design && (
            <div className="mb-4 p-3 bg-white border border-gray-200 rounded-lg">
              <div className="flex flex-wrap items-center gap-2 mb-2">
                <h3 className="text-sm font-medium text-gray-700 flex-1">
                  Photos of the finished piece
                </h3>
                <input
                  ref={photoInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => addPhotos(e.target.files)}
                />
                <button
                  onClick={() => photoInputRef.current?.click()}
                  disabled={uploadingPhotos || photoPaths.length >= MAX_DESIGN_PHOTOS}
                  className="flex items-center px-3 py-1.5 border border-gray-300 rounded-md text-sm bg-white hover:bg-gray-100 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Camera className="w-4 h-4 mr-1" />
                  {uploadingPhotos ? "Uploading…" : "Add photos"}
                </button>
              </div>
              {photoPaths.length === 0 ? (
                <p className="text-xs text-gray-500">
                  Add photos and the listing is written from how the piece
                  actually looks, not from stored bead specs. Up to{" "}
                  {MAX_DESIGN_PHOTOS}.
                </p>
              ) : (
                <>
                  <div className="flex flex-wrap gap-2">
                    {photoPaths.map((path, i) => (
                      <div
                        key={path}
                        className={`relative w-20 h-20 rounded-md overflow-hidden border bg-gray-100 ${
                          i === 0 ? "border-purple-400 ring-1 ring-purple-300" : "border-gray-200"
                        }`}
                      >
                        {photoThumbs[path] && photoUrls[path] ? (
                          <button
                            type="button"
                            onClick={() => setZoomedPhoto(path)}
                            title="View at full size"
                            aria-label={`View photo ${i + 1} at full size`}
                            className="block w-full h-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-purple-500"
                          >
                            {/* Signed Storage URLs; next/image would need the
                                Supabase host configured for no real gain here. */}
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={photoThumbs[path]}
                              alt={`Photo ${i + 1} of the piece`}
                              className="w-full h-full object-cover"
                            />
                          </button>
                        ) : (
                          <span className="flex items-center justify-center w-full h-full text-xs text-gray-400">
                            …
                          </span>
                        )}
                        {i === 0 ? (
                          <span className="pointer-events-none absolute bottom-0 inset-x-0 text-[10px] text-center bg-purple-600/80 text-white">
                            Primary
                          </span>
                        ) : (
                          <button
                            onClick={() => makePrimaryPhoto(path)}
                            className="absolute bottom-0 inset-x-0 text-[10px] text-center bg-black/50 text-white hover:bg-black/70"
                          >
                            Make primary
                          </button>
                        )}
                        <button
                          onClick={() => removePhoto(path)}
                          className="absolute top-0.5 right-0.5 p-0.5 rounded-full bg-white/90 text-gray-700 hover:text-red-600"
                          title="Delete photo"
                          aria-label={`Delete photo ${i + 1}`}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                  {zoomedIndex >= 0 && (
                    <PhotoLightbox
                      photos={shownPhotos.map((p) => photoUrls[p])}
                      index={zoomedIndex}
                      onChange={(next) => setZoomedPhoto(next === null ? null : shownPhotos[next])}
                    />
                  )}
                  <p className="text-xs text-gray-500 mt-2">
                    {listing
                      ? "Regenerate to write the listing from these photos."
                      : "Generate uses these photos to describe the piece."}
                  </p>
                </>
              )}
            </div>
          )}

          {listing ? (
            <div className="bg-white border border-gray-200 rounded-lg p-4 space-y-4">
              <div>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <label className="block text-sm font-medium text-gray-700">
                    Title (140 characters max)
                  </label>
                  <CopyButton text={listing.title} label="Title" />
                </div>
                <textarea
                  value={listing.title}
                  onChange={(e) => updateListing({ title: e.target.value })}
                  rows={2}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-purple-500 focus:border-purple-500"
                />
                <div className="text-xs text-gray-500 mt-1">
                  {listing.title.length}/140 characters
                </div>
              </div>
              <div>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <label className="block text-sm font-medium text-gray-700">
                    Description
                  </label>
                  <CopyButton text={listing.description} label="Description" />
                </div>
                <textarea
                  value={listing.description}
                  onChange={(e) => updateListing({ description: e.target.value })}
                  rows={12}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-purple-500 focus:border-purple-500"
                />
              </div>
              <div>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <label className="block text-sm font-medium text-gray-700">
                    Tags
                  </label>
                  {/* Comma-separated: Etsy's tag field splits a pasted list. */}
                  <CopyButton text={listing.tags.join(", ")} label="Tags" />
                </div>
                <div className="flex flex-wrap gap-2">
                  {listing.tags.map((tag, index) => (
                    <span
                      key={index}
                      className="px-3 py-1 bg-purple-100 text-purple-700 rounded-full text-sm"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              </div>
              {listing.materials?.length ? (
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <label className="block text-sm font-medium text-gray-700">
                      Materials
                    </label>
                    <CopyButton text={listing.materials.join(", ")} label="Materials" />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {listing.materials.map((m, index) => (
                      <span
                        key={index}
                        className="px-3 py-1 bg-gray-100 text-gray-700 rounded-full text-sm"
                      >
                        {m}
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}
              <div className="bg-purple-50 p-4 rounded-lg">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <h4 className="font-medium">Listing Price</h4>
                  <CopyButton text={listing.price.toFixed(2)} label="Price" />
                </div>
                <div className="text-2xl font-bold text-purple-700">
                  ${listing.price.toFixed(2)}
                </div>
                {Math.abs(listing.price - costs.sellingPrice) > 0.005 && (
                  <p className="text-sm mt-2 px-3 py-2 bg-amber-100 border border-amber-300 text-amber-800 rounded">
                    Out of date — the calculator now suggests $
                    {costs.sellingPrice.toFixed(2)}. Regenerate or{" "}
                    <button
                      className="underline font-medium"
                      onClick={() => updateListing({ price: costs.sellingPrice })}
                    >
                      update the price
                    </button>
                    .
                  </p>
                )}
              </div>
              <div className="flex space-x-3">
                <button
                  onClick={() => navigator.clipboard.writeText(listingText)}
                  className="flex items-center px-4 py-2 bg-gray-600 text-white rounded-lg hover:bg-gray-700"
                >
                  <Copy className="w-4 h-4 mr-2" />
                  Copy all
                </button>
                <button
                  onClick={downloadListing}
                  className="flex items-center px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700"
                >
                  <Download className="w-4 h-4 mr-2" />
                  Download
                </button>
              </div>
              {/* After settings load, so the form seeds from remembered
                  choices and a publish can't overwrite them with defaults. */}
              {keeping && (
                <p className="text-sm text-gray-500">
                  This piece is marked Keeping, so it isn&apos;t offered for
                  publishing. Change its status to list it on Etsy.
                </p>
              )}
              {!keeping && etsyShop && !etsyShop.connected && (
                <p className="text-sm text-gray-500">
                  Connect your Etsy shop at the top of the page to publish this
                  listing as a draft.
                </p>
              )}
              {/* A linked design updates its live listing (GRA-59); the
                  panel renders nothing when the link has no listing id. */}
              {design && etsyShop?.connected && listing && (
                <EtsyUpdate
                  design={design}
                  listing={listing}
                  // After settings load, so the package isn't worked out from
                  // presets that haven't arrived.
                  shipping={settingsLoaded ? resolvedShipping : null}
                  // Etsy only gets text the design already holds.
                  unsaved={dirty || saving || saveFailed}
                />
              )}
              {design && !keeping && settingsLoaded && etsyShop?.connected && (
                <EtsyPublish
                  shop={etsyShop}
                  design={design}
                  listing={listing}
                  photoPaths={photoPaths}
                  settings={settings}
                  updateSettings={updateSettings}
                  shipping={resolvedShipping}
                  keepsLink={linkIsLive}
                  linkDraft={(res) => {
                    // Link the design to its new draft; status stays as-is
                    // until the piece is actually live on Etsy.
                    patchDesign(design.id, { etsy_listing_url: res.listing_url }).catch((e) =>
                      setError(
                        `The draft was created, but linking it to this design failed: ${
                          e instanceof Error ? e.message : "unknown error"
                        }`
                      )
                    );
                  }}
                />
              )}
            </div>
          ) : (
            <p className="text-sm text-gray-500 py-8 text-center">
              No listing yet — Generate drafts one from the design&apos;s actual
              materials and the calculated price.
            </p>
          )}
        </div>

        {/* Sidebar: price + materials */}
        <div className="lg:col-span-2 space-y-4">
          <div className="bg-gradient-to-r from-purple-50 to-pink-50 p-6 rounded-lg border border-purple-200">
            <div className="flex items-center mb-4">
              <h3 className="text-lg font-semibold flex items-center flex-1">
                <DollarSign className="w-5 h-5 mr-2 text-purple-600" />
                Price
              </h3>
              <button
                onClick={() => setShowRates((s) => !s)}
                className={`flex items-center px-2 py-1 border rounded-md text-xs ${
                  showRates
                    ? "bg-purple-100 border-purple-300 text-purple-800"
                    : "bg-white border-purple-200 text-gray-700 hover:bg-purple-50"
                }`}
              >
                <Pencil className="w-3 h-3 mr-1" />
                Rates
              </button>
            </div>

            {showRates && (
              <div className="mb-4 p-3 bg-white border border-purple-200 rounded-lg space-y-3">
                {!settingsLoaded ? (
                  <p className="text-sm text-gray-500">Loading settings…</p>
                ) : (
                  <>
                    {(
                      [
                        ["Hourly Rate ($)", "hourly_rate"],
                        ["Overhead Rate (%)", "overhead_pct"],
                        ["Markup (%)", "markup_pct"],
                      ] as const
                    ).map(([label, field]) => (
                      <div key={field} className="flex items-center justify-between gap-3">
                        <label className="text-sm text-gray-700">{label}</label>
                        <input
                          type="number"
                          min={0}
                          value={settings[field]}
                          onChange={(e) => updateSettings({ [field]: e.target.value })}
                          className="w-24 px-2 py-1 border border-gray-300 rounded-md text-sm text-right"
                        />
                      </div>
                    ))}
                    <div className="flex items-center justify-between gap-3">
                      <label className="text-sm text-gray-700">Round price to</label>
                      <select
                        value={settings.price_rounding}
                        onChange={(e) => updateSettings({ price_rounding: e.target.value })}
                        className="w-32 px-2 py-1 border border-gray-300 rounded-md text-sm bg-white"
                      >
                        {ROUNDING_OPTIONS.map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-xs text-gray-500">
                        Business-wide rates, saved to your account.
                      </p>
                      <button
                        onClick={() => saveSettingsAndClose(() => setShowRates(false))}
                        className="flex items-center px-2 py-1 bg-purple-600 text-white rounded-md hover:bg-purple-700 text-xs shrink-0"
                      >
                        <Save className="w-3 h-3 mr-1" />
                        Save &amp; close
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}

            <div className="flex items-center justify-between mb-3 pb-3 border-b border-purple-200">
              <label className="text-sm text-gray-700">Labor Time (hours)</label>
              <input
                type="number"
                step="0.25"
                min={0}
                value={laborHours}
                onChange={(e) => {
                  setLaborHours(e.target.value);
                  setDirty(true);
                }}
                className="w-24 px-2 py-1 border border-gray-300 rounded-md text-sm text-right bg-white"
              />
            </div>

            <div className="space-y-3">
              <div className="flex justify-between">
                <span className="text-gray-600">Materials:</span>
                <span className="font-medium">${costs.materialsCost.toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-600">Labor:</span>
                <span className="font-medium">${costs.laborCost.toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-600">Overhead:</span>
                <span className="font-medium">${costs.overhead.toFixed(2)}</span>
              </div>
              <div className="border-t pt-3 flex justify-between">
                <span className="font-semibold">Total Cost:</span>
                <span className="font-semibold">${costs.totalCost.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-lg">
                <span className="font-bold text-purple-700">Selling Price:</span>
                <span className="font-bold text-purple-700">
                  ${costs.sellingPrice.toFixed(2)}
                </span>
              </div>
              {Math.abs(costs.sellingPrice - costs.calculatedPrice) > 0.005 && (
                <p className="text-xs text-gray-500 text-right -mt-2">
                  Rounded from ${costs.calculatedPrice.toFixed(2)}
                </p>
              )}
              <div className="flex justify-between">
                <span className="text-green-600">Profit:</span>
                <span className="text-green-600 font-medium">
                  ${costs.profit.toFixed(2)}
                </span>
              </div>
            </div>
          </div>

          <ShippingPanel
            presets={shippingPresets}
            shipping={shipping}
            resolved={resolvedShipping}
            heft={heft}
            settingsLoaded={settingsLoaded}
            onShippingChange={(next) => {
              setShipping(next);
              setDirty(true);
            }}
            onPresetsChange={(next) => updateSettings({ shipping_presets: next })}
            onSavePresets={() => saveSettingsAndClose(() => {})}
          />

          {/* Materials from the design */}
          <div className="bg-gray-50 p-4 rounded-lg">
            <h3 className="text-lg font-semibold mb-3">Materials Used</h3>
            {missingCount > 0 && (
              <div className="mb-3 px-3 py-2 bg-amber-100 border border-amber-300 text-amber-800 rounded text-sm">
                {missingCount} material{missingCount > 1 ? "s" : ""} in this design{" "}
                {missingCount > 1 ? "are" : "is"} no longer in inventory and priced
                as $0 — totals understate the real cost.
              </div>
            )}
            {beadUsage.length === 0 && extras.length === 0 && (
              <p className="text-sm text-gray-500 mb-3">
                This design has no beads yet — add some on the Board tab.
              </p>
            )}
            <div className="space-y-2">
              {beadUsage.map((u) => (
                <div
                  key={u.materialId}
                  className="flex items-center gap-2 p-2 bg-white rounded-lg border border-gray-200"
                >
                  <span className="w-8 flex justify-center shrink-0">
                    <BeadSwatch
                      visual={u.material?.visual ?? null}
                      size={24}
                      seed={u.materialId}
                      face={faceUrlOf(u.material, faceUrls)}
                    />
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm text-gray-900">
                      {u.material?.name ?? "(material no longer in inventory)"}
                    </span>
                    <span className="block text-xs text-gray-500">
                      × {u.count} · ${(u.material?.unit_cost ?? 0).toFixed(3)}/ea
                    </span>
                  </span>
                  <span className="text-sm font-medium shrink-0">
                    ${u.cost.toFixed(2)}
                  </span>
                </div>
              ))}
              {extras.map((e) => {
                const m = materialById.get(e.material_id);
                return (
                  <div
                    key={e.material_id}
                    className="flex items-center gap-2 p-2 bg-white rounded-lg border border-blue-200"
                  >
                    <span className="w-8 flex justify-center shrink-0">
                      <BeadSwatch
                        visual={m?.visual ?? null}
                        size={24}
                        seed={e.material_id}
                        face={faceUrlOf(m, faceUrls)}
                      />
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm text-gray-900">
                        {m?.name ?? "(material no longer in inventory)"}
                        <span className="ml-2 text-xs text-blue-600">extra</span>
                      </span>
                      <span className="block text-xs text-gray-500">
                        ${(m?.unit_cost ?? 0).toFixed(3)}/ea
                      </span>
                    </span>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      value={e.quantity}
                      onChange={(ev) =>
                        setExtraQuantity(e.material_id, parseFloat(ev.target.value) || 0)
                      }
                      className="w-16 px-2 py-1 text-sm border border-gray-300 rounded text-right"
                    />
                    <span className="text-sm font-medium w-14 text-right shrink-0">
                      ${((m?.unit_cost ?? 0) * e.quantity).toFixed(2)}
                    </span>
                    <button
                      onClick={() => removeExtra(e.material_id)}
                      className="text-red-500 hover:text-red-700 p-1"
                      title="Remove extra"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                );
              })}
            </div>

            {/* Add clasps, wire, and other off-board materials */}
            <div className="mt-3">
              {showExtraSearch ? (
                <div className="p-3 bg-white border border-blue-200 rounded-lg">
                  <div className="flex justify-between items-center mb-3">
                    <h4 className="font-medium text-gray-900 text-sm">
                      Add material from inventory
                    </h4>
                    <button
                      onClick={() => setShowExtraSearch(false)}
                      className="text-gray-400 hover:text-gray-600"
                    >
                      ✕
                    </button>
                  </div>
                  <div className="relative mb-3">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-4 h-4" />
                    <input
                      type="text"
                      placeholder="Search by name or category…"
                      value={extraSearch}
                      onChange={(e) => setExtraSearch(e.target.value)}
                      className="w-full pl-10 pr-3 py-2 border border-gray-300 rounded-md text-sm"
                      autoFocus
                    />
                  </div>
                  <div className="max-h-64 overflow-y-auto space-y-1">
                    {extraCandidates.map((m) => (
                      <button
                        key={m.id}
                        onClick={() => addExtra(m)}
                        className="w-full flex justify-between items-center gap-2 p-2 border border-gray-200 rounded hover:bg-blue-50 text-left"
                      >
                        <span className="text-sm text-gray-900 min-w-0">
                          {m.name}
                          <span className="ml-2 text-xs text-gray-500">
                            {m.category} · ${m.unit_cost.toFixed(3)}/ea
                          </span>
                        </span>
                        <span className="text-xs text-gray-500 shrink-0">
                          {isGeneric(m) ? <GenericBadge /> : `${m.quantity} in stock`}
                        </span>
                      </button>
                    ))}
                    {extraCandidates.length === 0 && (
                      <p className="text-center py-3 text-sm text-gray-500">
                        No materials match your search
                      </p>
                    )}
                  </div>
                </div>
              ) : (
                <button
                  onClick={() => setShowExtraSearch(true)}
                  className="flex items-center px-3 py-2 bg-white border border-gray-300 rounded-md hover:bg-gray-100 text-sm"
                >
                  <Plus className="w-4 h-4 mr-1" />
                  Add clasp, wire, or other material
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
