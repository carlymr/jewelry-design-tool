import { useEffect, useState } from "react";
import { PHOTO_URL_REFRESH_MS, ownedPhotoUrls, type PhotoSize } from "./photo-upload";

const sameUrls = (a: Record<string, string>, b: Record<string, string>) => {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => a[k] === b[k]);
};

/** Signed display URLs for the photos among `paths`, keyed by path. Null until
 * the first load settles; after that a failed load leaves what was there.
 * Asks again when the set of paths changes and on a timer, so a page left
 * open keeps its photos; signatures are reused while they have time to run
 * (see ownedPhotoUrls), so most of those asks never reach the network. */
export function useOwnedPhotoUrls(
  bucket: string,
  paths: (string | null | undefined)[],
  size: PhotoSize = "full"
): Record<string, string> | null {
  const [urls, setUrls] = useState<Record<string, string> | null>(null);
  const key = [...new Set(paths.filter((p): p is string => !!p))].sort().join("\n");
  useEffect(() => {
    const wanted = key ? key.split("\n") : [];
    if (wanted.length === 0) {
      setUrls((prev) => (prev && Object.keys(prev).length === 0 ? prev : {}));
      return;
    }
    let stale = false;
    const load = () => {
      ownedPhotoUrls(bucket, wanted, size)
        .then((next) => {
          if (!stale) setUrls((prev) => (prev && sameUrls(prev, next) ? prev : next));
        })
        .catch(() => {
          if (!stale) setUrls((prev) => prev ?? {});
        });
    };
    load();
    const timer = setInterval(load, PHOTO_URL_REFRESH_MS);
    return () => {
      stale = true;
      clearInterval(timer);
    };
  }, [bucket, key, size]);
  return urls;
}
