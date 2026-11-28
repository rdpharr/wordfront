import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RETRY_DELAYS_MS, fetchAsset, withRetry } from "../src/app/assets";

describe("withRetry", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("returns the first success without waiting", async () => {
    const attempt = vi.fn(async (n: number) => `ok ${n}`);
    await expect(withRetry(attempt)).resolves.toBe("ok 0");
    expect(attempt).toHaveBeenCalledTimes(1);
  });

  it("tries again after a failure, passing the try number", async () => {
    const attempt = vi.fn(async (n: number) => {
      if (n === 0) throw new Error("503");
      return `ok ${n}`;
    });
    const p = withRetry(attempt);
    await vi.advanceTimersByTimeAsync(RETRY_DELAYS_MS[0] - 1);
    expect(attempt).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await expect(p).resolves.toBe("ok 1");
    expect(attempt.mock.calls.map((c) => c[0])).toEqual([0, 1]);
  });

  it("gives up with the last error after the 0.5 s and 1.5 s waits", async () => {
    const attempt = vi.fn(async (n: number) => {
      throw new Error(`fail ${n}`);
    });
    const p = withRetry(attempt);
    const caught = p.catch((e: Error) => e.message);
    await vi.advanceTimersByTimeAsync(500);
    expect(attempt).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1499);
    expect(attempt).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(await caught).toBe("fail 2");
    expect(attempt).toHaveBeenCalledTimes(3);
  });
});

describe("fetchAsset", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("retries an error status with a cache-busting URL that skips the cache", async () => {
    const calls: [string, RequestInit | undefined][] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      calls.push([url, init]);
      return calls.length === 1 ? new Response("down", { status: 503 }) : new Response('{"ok":1}');
    });
    const p = fetchAsset("manifest.json", (r) => r.json());
    await vi.advanceTimersByTimeAsync(RETRY_DELAYS_MS[0]);
    await expect(p).resolves.toEqual({ ok: 1 });
    expect(calls).toEqual([
      ["/assets/manifest.json", undefined],
      ["/assets/manifest.json?retry=1", { cache: "no-store" }],
    ]);
  });

  it("retries a body that fails to read, and names the file when it gives up", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", async () => new Response("x"));
    const p = fetchAsset("music_game.ogg", async () => {
      reads++;
      throw new TypeError("network error");
    });
    const caught = p.catch((e: Error) => e.message);
    await vi.advanceTimersByTimeAsync(2000);
    expect(reads).toBe(3);
    expect(await caught).toBe("couldn't load music_game.ogg (network error)");
  });
});
