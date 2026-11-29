import { getSupabase } from "./supabase";
import { getUserId } from "./auth";
import { deleteAllDesignPhotos } from "./design-photos";
import type { Design, NewDesign } from "./types";

// Writes still in flight. A field saved on blur (the board header's name and
// status) can start as the owner clicks through to another page; that page's
// read waits for them, so it never shows the value from before the write.
const pendingWrites = new Set<Promise<unknown>>();

export async function listDesigns(): Promise<Design[]> {
  if (pendingWrites.size > 0) await Promise.allSettled([...pendingWrites]);
  const { data, error } = await getSupabase()
    .from("designs")
    .select("*")
    .order("updated_at", { ascending: false });
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function createDesign(design: NewDesign): Promise<Design> {
  // Stamp the owner client-side until the 0006 lockdown gives user_id a
  // DB-side default of auth.uid().
  const user_id = await getUserId();
  const { data, error } = await getSupabase()
    .from("designs")
    .insert({ ...design, user_id })
    .select()
    .single();
  if (error) throw new Error(error.message);
  return data;
}

export function updateDesign(id: string, fields: Partial<NewDesign>): Promise<Design> {
  const write = (async () => {
    const { data, error } = await getSupabase()
      .from("designs")
      .update(fields)
      .eq("id", id)
      .select()
      .single();
    if (error) throw new Error(error.message);
    return data as Design;
  })();
  pendingWrites.add(write);
  write.then(
    () => pendingWrites.delete(write),
    () => pendingWrites.delete(write)
  );
  return write;
}

export async function deleteDesign(id: string): Promise<void> {
  const { error } = await getSupabase().from("designs").delete().eq("id", id);
  if (error) throw new Error(error.message);
  // The row is gone either way; leftover photos are only wasted storage, so a
  // cleanup failure shouldn't report the delete as failed.
  await deleteAllDesignPhotos(id).catch(() => {});
}
