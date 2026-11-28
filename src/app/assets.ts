/** Loads the processed art (public/assets, built by tools/process_assets.py). */

export const SPRITE_NAMES = [
  "barricade",
  "soldier_up",
  "soldier_left",
  "shambler",
  "bomber",
  "boss",
  "firebomb",
  "acid",
  "poof",
  "airstrike_icon",
  "ground",
  "water",
  "title",
] as const;

export type SpriteName = (typeof SPRITE_NAMES)[number];

export interface Manifest {
  ground: { w: number; h: number; roadLeft: number; roadRight: number };
  music_game: { duration: number };
  music_title: { duration: number };
  /** squad slots (1-5) that have their own soldier art */
  soldiers?: number[];
}

export interface SoldierArt {
  up: HTMLImageElement;
  left: HTMLImageElement;
}

export interface Assets {
  img: Record<SpriteName, HTMLImageElement>;
  manifest: Manifest;
  /** one per squad slot (5); slots without their own art use the shared sprites */
  soldiers: SoldierArt[];
}

export const assetUrl = (file: string): string => `${import.meta.env.BASE_URL}assets/${file}`;

/** Waits between tries: a one-off server error (a 503 right after a deploy) usually clears in a second. */
export const RETRY_DELAYS_MS = [500, 1500] as const;

/**
 * Runs `attempt(0)`, and on failure tries again after each delay, passing the try
 * number. Rejects with the last error once every try has failed.
 */
export async function withRetry<T>(
  attempt: (n: number) => Promise<T>,
  delays: readonly number[] = RETRY_DELAYS_MS,
): Promise<T> {
  for (let n = 0; ; n++) {
    try {
      return await attempt(n);
    } catch (err) {
      if (n >= delays.length) throw err;
      await new Promise((r) => setTimeout(r, delays[n]));
    }
  }
}

/** A retry adds a query so the browser doesn't hand back the response that just failed. */
const retryUrl = (url: string, n: number): string => (n === 0 ? url : `${url}${url.includes("?") ? "&" : "?"}retry=${n}`);

// The load event, not img.decode(): decode() can stall while the window is hidden
// or minimised, which would leave the game stuck on "Loading…".
function loadImageOnce(src: string, name: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`couldn't load ${name}`));
    img.src = src;
  });
}

const loadImage = (file: string): Promise<HTMLImageElement> =>
  withRetry((n) => loadImageOnce(retryUrl(assetUrl(file), n), file));

/**
 * Fetches an asset and reads its body, retrying a failed request, an error status or
 * a body that breaks off partway; retries skip the cache.
 */
export function fetchAsset<T>(file: string, read: (r: Response) => Promise<T>): Promise<T> {
  return withRetry(async (n) => {
    try {
      const r = await fetch(retryUrl(assetUrl(file), n), n === 0 ? undefined : { cache: "no-store" });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await read(r);
    } catch (err) {
      throw new Error(`couldn't load ${file} (${err instanceof Error ? err.message : String(err)})`);
    }
  });
}

export async function loadAssets(): Promise<Assets> {
  const [manifest, ...imgs] = await Promise.all([
    fetchAsset("manifest.json", (r) => r.json() as Promise<Manifest>),
    ...SPRITE_NAMES.map((n) => loadImage(`${n}.webp`)),
  ]);
  const img = {} as Record<SpriteName, HTMLImageElement>;
  SPRITE_NAMES.forEach((n, i) => (img[n] = imgs[i]!));
  const own = new Set(manifest.soldiers ?? []);
  const soldiers = await Promise.all(
    [1, 2, 3, 4, 5].map(async (i): Promise<SoldierArt> => {
      if (!own.has(i)) return { up: img.soldier_up, left: img.soldier_left };
      const [up, left] = await Promise.all([
        loadImage(`soldier_up_${i}.webp`),
        loadImage(`soldier_left_${i}.webp`),
      ]);
      return { up, left };
    }),
  );
  return { img, manifest, soldiers };
}
