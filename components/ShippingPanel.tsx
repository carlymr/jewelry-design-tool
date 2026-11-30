"use client";

import { useState } from "react";
import { Package as PackageIcon, Pencil, Plus, Save, Trash2 } from "lucide-react";
import {
  EMPTY_PACKAGE,
  PACKAGE_TYPES,
  formatPackage,
  toPackage,
  type DesignShipping,
  type Heft,
  type PackageFields,
  type ResolvedShipping,
  type ShippingPreset,
} from "@/lib/shipping";
import { DIMENSION_UNITS, WEIGHT_UNITS } from "@/lib/types";

// The pricing tab's Shipping card (GRA-65): which package preset this design
// ships in, an optional hand-typed override, and the account's preset list in
// a collapsed panel like Rates. The design's choice rides the pricing
// autosave; presets are account settings.

const inputClass = "px-2 py-1 border border-gray-300 rounded-md text-sm bg-white";

/** Weight and L × W × H with their units. */
function PackageInputs({
  value,
  onChange,
  label,
}: {
  value: PackageFields;
  onChange: (next: PackageFields) => void;
  /** Names the package in the inputs' accessible labels. */
  label: string;
}) {
  const set = (fields: Partial<PackageFields>) => onChange({ ...value, ...fields });
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <span className="text-xs text-gray-600 w-12 shrink-0">Weight</span>
        <input
          type="number"
          min={0}
          step="0.1"
          value={value.weight}
          onChange={(e) => set({ weight: e.target.value })}
          aria-label={`${label} weight`}
          className={`${inputClass} flex-1 min-w-0`}
        />
        <select
          value={value.weight_unit}
          onChange={(e) => set({ weight_unit: e.target.value as PackageFields["weight_unit"] })}
          aria-label={`${label} weight unit`}
          className={`${inputClass} w-16`}
        >
          {WEIGHT_UNITS.map((u) => (
            <option key={u}>{u}</option>
          ))}
        </select>
      </div>
      <div className="flex items-center gap-2">
        <span className="text-xs text-gray-600 w-12 shrink-0">Size</span>
        {(["length", "width", "height"] as const).map((dim) => (
          <input
            key={dim}
            type="number"
            min={0}
            step="0.1"
            value={value[dim]}
            onChange={(e) => set({ [dim]: e.target.value })}
            placeholder={dim[0].toUpperCase()}
            aria-label={`${label} ${dim}`}
            className={`${inputClass} flex-1 min-w-0`}
          />
        ))}
        <select
          value={value.dimensions_unit}
          onChange={(e) =>
            set({ dimensions_unit: e.target.value as PackageFields["dimensions_unit"] })
          }
          aria-label={`${label} size unit`}
          className={`${inputClass} w-16`}
        >
          {DIMENSION_UNITS.map((u) => (
            <option key={u}>{u}</option>
          ))}
        </select>
      </div>
    </div>
  );
}

interface Props {
  presets: ShippingPreset[];
  /** The design's saved choice; null follows the suggestion. */
  shipping: DesignShipping | null;
  /** What that choice comes to, worked out by the page. */
  resolved: ResolvedShipping;
  /** What the suggestion goes by: the size of the strand's cabochons. */
  heft: Heft;
  settingsLoaded: boolean;
  onShippingChange: (next: DesignShipping | null) => void;
  onPresetsChange: (next: ShippingPreset[]) => void;
  /** Writes the settings now, for the preset panel's Save & close. */
  onSavePresets: () => void;
}

export default function ShippingPanel({
  presets,
  shipping,
  resolved,
  heft,
  settingsLoaded,
  onShippingChange,
  onPresetsChange,
  onSavePresets,
}: Props) {
  const [showPresets, setShowPresets] = useState(false);

  const setChoice = (fields: Partial<DesignShipping>) => {
    const next = { preset_id: shipping?.preset_id ?? null, ...shipping, ...fields };
    // Nothing chosen and nothing typed is the same as never having set it.
    onShippingChange(next.preset_id || next.override ? next : null);
  };
  const updatePreset = (id: string, fields: Partial<ShippingPreset>) =>
    onPresetsChange(presets.map((p) => (p.id === id ? { ...p, ...fields } : p)));
  const addPreset = () =>
    onPresetsChange([
      ...presets,
      { ...EMPTY_PACKAGE, id: crypto.randomUUID(), name: "", package_type: "" },
    ]);
  const deletePreset = (preset: ShippingPreset) => {
    if (
      !confirm(
        `Delete the preset "${preset.name || "Unnamed"}"? Designs that use it go back to the suggested preset.`
      )
    )
      return;
    onPresetsChange(presets.filter((p) => p.id !== preset.id));
  };

  const pkg = resolved.package;
  const why = {
    heavy: "it has a large cabochon (about 25 × 25 mm or more)",
    medium: "its cabochons are small",
    light: "it has no cabochon",
  }[heft];

  return (
    <div className="bg-gray-50 p-4 rounded-lg">
      <div className="flex items-center mb-3">
        <h3 className="text-lg font-semibold flex items-center flex-1">
          <PackageIcon className="w-5 h-5 mr-2 text-gray-600" aria-hidden />
          Shipping
        </h3>
        <button
          onClick={() => setShowPresets((s) => !s)}
          aria-expanded={showPresets}
          className={`flex items-center px-2 py-1 border rounded-md text-xs ${
            showPresets
              ? "bg-gray-200 border-gray-400 text-gray-900"
              : "bg-white border-gray-300 text-gray-700 hover:bg-gray-100"
          }`}
        >
          <Pencil className="w-3 h-3 mr-1" aria-hidden />
          Presets
        </button>
      </div>

      {showPresets && (
        <div className="mb-4 p-3 bg-white border border-gray-300 rounded-lg space-y-3">
          {!settingsLoaded ? (
            <p className="text-sm text-gray-500">Loading settings…</p>
          ) : (
            <>
              {presets.length === 0 && (
                <p className="text-sm text-gray-600">
                  Add a preset for each way you pack a piece, weighed and measured from a real
                  packed example.
                </p>
              )}
              <datalist id="shipping-package-types">
                {PACKAGE_TYPES.map((t) => (
                  <option key={t} value={t} />
                ))}
              </datalist>
              {presets.map((preset) => (
                <fieldset key={preset.id} className="min-w-0 space-y-2 pb-3 border-b border-gray-200">
                  <legend className="sr-only">{preset.name || "Unnamed preset"}</legend>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={preset.name}
                      onChange={(e) => updatePreset(preset.id, { name: e.target.value })}
                      placeholder="Name (Light piece)"
                      aria-label="Preset name"
                      className={`${inputClass} flex-1 min-w-0 font-medium`}
                    />
                    <button
                      onClick={() => deletePreset(preset)}
                      className="text-red-500 hover:text-red-700 p-1"
                      title="Delete preset"
                      aria-label={`Delete preset ${preset.name || "Unnamed"}`}
                    >
                      <Trash2 className="w-4 h-4" aria-hidden />
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-gray-600 w-12 shrink-0">Ships in</span>
                    <input
                      type="text"
                      list="shipping-package-types"
                      value={preset.package_type}
                      onChange={(e) => updatePreset(preset.id, { package_type: e.target.value })}
                      placeholder="Padded mailer"
                      aria-label={`${preset.name || "Preset"} package type`}
                      className={`${inputClass} flex-1 min-w-0`}
                    />
                  </div>
                  <PackageInputs
                    value={preset}
                    onChange={(fields) => updatePreset(preset.id, fields)}
                    label={preset.name || "Preset"}
                  />
                  {!toPackage(preset) && (
                    <p className="text-xs text-amber-800">
                      Needs a weight and all three dimensions before Etsy can use it.
                    </p>
                  )}
                </fieldset>
              ))}
              <button
                onClick={addPreset}
                className="flex items-center px-2 py-1 bg-white border border-gray-300 rounded-md hover:bg-gray-100 text-xs"
              >
                <Plus className="w-3 h-3 mr-1" aria-hidden />
                Add preset
              </button>
              <div className="flex items-center justify-between gap-3">
                <p className="text-xs text-gray-500">
                  Saved to your account. A change here applies to every design that uses the
                  preset, except ones with their own weight and size.
                </p>
                <button
                  onClick={() => {
                    onSavePresets();
                    setShowPresets(false);
                  }}
                  className="flex items-center px-2 py-1 bg-gray-700 text-white rounded-md hover:bg-gray-800 text-xs shrink-0"
                >
                  <Save className="w-3 h-3 mr-1" aria-hidden />
                  Save &amp; close
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {!settingsLoaded ? (
        <p className="text-sm text-gray-500">Loading settings…</p>
      ) : presets.length === 0 && !resolved.overridden ? (
        <p className="text-sm text-gray-600">
          No presets yet.{" "}
          {!showPresets && (
            <button onClick={() => setShowPresets(true)} className="underline font-medium">
              Add one
            </button>
          )}{" "}
          so the package weight and size fill in on Etsy.
        </p>
      ) : (
        <div className="space-y-3">
          <label className="flex items-center justify-between gap-3 text-sm text-gray-700">
            Preset
            <select
              value={resolved.suggested ? "" : (resolved.preset?.id ?? "")}
              onChange={(e) => setChoice({ preset_id: e.target.value || null })}
              className={`${inputClass} min-w-0 flex-1 max-w-56`}
            >
              <option value="">
                {resolved.suggested
                  ? `Suggested: ${resolved.preset?.name || "Unnamed"}`
                  : "Suggested from materials"}
              </option>
              {presets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name || "Unnamed"}
                </option>
              ))}
            </select>
          </label>
          {resolved.suggested && presets.length > 1 && (
            <p className="text-xs text-gray-500 -mt-2">
              Suggested because {why}. Pick a preset to keep it whatever the materials.
            </p>
          )}

          {resolved.overridden && presets.length > 0 && (
            <p className="text-xs text-gray-500 -mt-2">
              Not used while this design has its own weight and size.
            </p>
          )}

          <label className="flex items-center gap-2 text-sm text-gray-700">
            <input
              type="checkbox"
              checked={resolved.overridden}
              onChange={(e) =>
                setChoice({
                  // Starts from the preset's numbers, so only what differs is retyped.
                  override: e.target.checked ? (resolved.fields ?? EMPTY_PACKAGE) : null,
                })
              }
              className="h-4 w-4"
            />
            Set weight and size for this design
          </label>
          {resolved.overridden && shipping?.override && (
            <PackageInputs
              value={shipping.override}
              onChange={(override) => setChoice({ override })}
              label="This design's package"
            />
          )}

          <p className={`text-sm ${pkg ? "text-gray-800" : "text-amber-800"}`}>
            {pkg ? (
              <>
                <span className="font-medium">{formatPackage(pkg)}</span>
                {!resolved.overridden && resolved.preset?.package_type && (
                  <span className="text-gray-500"> · {resolved.preset.package_type}</span>
                )}
                {resolved.overridden && (
                  <span className="text-gray-500"> · set by hand, preset changes don&apos;t apply</span>
                )}
              </>
            ) : resolved.overridden ? (
              "Enter the weight and all three dimensions."
            ) : (
              "This preset has no weight or size yet. Fill it in under Presets."
            )}
          </p>
        </div>
      )}
    </div>
  );
}
