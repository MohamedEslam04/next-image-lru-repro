# next/image: a single 0-byte file in `.next/cache/images/` permanently poisons the disk-LRU singleton

> Each section below corresponds to a field in <https://github.com/vercel/next.js/issues/new?template=1.bug_report.yml>.

---

## Link to the code that reproduces this issue

<!--
The form requires a public GitHub repo or CodeSandbox URL. The fastest path:
1. Run `npx create-next-app@canary lru-repro --typescript --app --turbopack --use-npm`
2. `cd lru-repro && git init && git add -A && git commit -m "init"`
3. Push to a new public GitHub repo.
4. Paste that URL here.

The bug is reproduced by the steps in "To Reproduce" below — the repo itself only needs to be a fresh create-next-app; the 0-byte file isn't checked in (it lives under .next which is gitignored).
-->

`https://github.com/<your-user>/next-image-lru-repro`

## To Reproduce

```bash
# 1. Fresh Next.js app (Turbopack dev, App Router — but any setup works)
npx create-next-app@canary lru-repro --typescript --app --turbopack --use-npm
cd lru-repro

# 2. Plant a 0-byte file in the image cache.
#    This is exactly what `next dev` leaves behind when it is killed mid-write
#    on Windows (Ctrl-C, terminal restart, OOM, antivirus interrupt) — the file
#    inode is created by `fs.promises.writeFile` before the bytes are flushed.
mkdir -p .next/cache/images/anyKey
: > .next/cache/images/anyKey/14400.1.a.b.avif   # any filename that matches the cache schema

# 3. Start dev and trigger any image optimization
npm run dev &
sleep 8
curl -sS -o /dev/null "http://localhost:3000/_next/image?url=%2Fnext.svg&w=256&q=75"
```

Observe the dev server stdout:

```
Error: LRUCache: calculateSize returned 0, but size must be > 0.
Items with size 0 would never be evicted, causing unbounded cache growth.
    at ignore-listed frames
⨯ unhandledRejection: Error: LRUCache: calculateSize returned 0 ...
⨯ Failed to write image to cache <some-key>
```

The error is logged on **every** subsequent image-optimization request, indefinitely. Pages still render (the image is served), but the disk LRU is permanently broken for the lifetime of the process.

## Current vs. Expected behavior

**Current**: A single 0-byte file under `.next/cache/images/` causes:

1. `initCacheEntries` in `next/dist/server/image-optimizer.js:179` pushes `{ key, size: 0 }` for it.
2. `getOrInitDiskLRU` in `next/dist/server/lib/disk-lru-cache.external.js:43-47` replays the entry into the LRU with `lru.set(key, 0)`.
3. `LRUCache.set` in `next/dist/server/lib/lru-cache.js:91-99` throws because `size <= 0`.
4. The throw escapes the async IIFE, leaving the module-scoped `_diskLRUPromise` in the rejected state. Every future `await getOrInitDiskLRU(...)` re-throws the same error — the cache is poisoned for the rest of the process.
5. The cache key surfaced in `Failed to write image to cache <key>` is the **current** write's key, not the corrupt entry's key. This makes the bug hard to diagnose — the corrupt key never appears in any log line.

**Expected**: A corrupt/empty file in the cache directory should be silently ignored during init (or atomic writes should prevent it from ever existing). One bad entry should never permanently disable the entire image-optimization cache.

## Provide environment information

```bash
Operating System:
  Platform: win32
  Arch: x64
  Version: Windows 11 Pro
  Available memory (MB): 16160
  Available CPU cores: 12
Binaries:
  Node: 24.13.1
  npm: 11.10.1
  Yarn: 4.12.0
  pnpm: N/A
Relevant Packages:
  next: 16.2.4
  eslint-config-next: N/A
  react: 19.2.5
  react-dom: 19.2.5
  typescript: 6.0.3
Next.js Config:
  output: N/A
```

Also confirmed: the offending code path is unchanged on `canary` as of the linked commit below.

## Which area(s) are affected?

`Image (next/image)`

## Which stage(s) are affected?

`next dev (local)` — and any deployment where `images.isrFlushToDisk` is enabled and a 0-byte file ends up in the cache directory.

## Additional context

### Where the bug lives

| File | Lines | Role |
| --- | --- | --- |
| `next/dist/server/image-optimizer.js` | 179-196 | `initCacheEntries` reads every file's byte length and pushes it as `entry.size` — including 0-byte files. |
| `next/dist/server/lib/disk-lru-cache.external.js` | 30-52 | `getOrInitDiskLRU` replays all entries into the LRU. Module-scoped `_diskLRUPromise` caches the rejection. |
| `next/dist/server/lib/lru-cache.js` | 91-99 | `LRUCache.set` throws unconditionally for `size <= 0`. |

### Suggested fixes (any one resolves it)

1. **Skip 0-byte entries during init** (smallest change):

   ```js
   // image-optimizer.js — initCacheEntries
   const { expireAt, buffer } = await readFromCacheDir(cacheDir, cacheKey);
   if (buffer.byteLength === 0) continue;
   entries.push({ key: cacheKey, size: buffer.byteLength, expireAt });
   ```

2. **Atomic writes** in `writeToCacheDir` — write to `<filename>.tmp`, fsync, then rename. Prevents 0-byte files from ever existing on disk.

3. **Don't poison the singleton** in `getOrInitDiskLRU` — if `lru.set` throws for any one entry during replay, log + continue rather than reject the whole init promise.

4. **Graceful skip in `LRUCache.set`** — for `size <= 0`, warn (not throw) and return `false` (matching the existing behavior for `size > maxSize` at line 100-103).

### Workaround for affected users

```bash
# Stop the dev server, then:
find .next/cache/images -size 0 -delete
# Restart dev server.
```

### Provenance

The disk image cache was introduced in [vercel/next.js@39eb8e0](https://github.com/vercel/next.js/commit/39eb8e0ac498b48855a0430fbf4c22276a73b4bd) (`feat(next/image): add lru disk cache and images.maximumDiskCacheSize`). All affected code paths above were added in that commit.

### How real users hit this

In my case (`next@16.2.4` + `bun run dev` on Windows 11), a previous dev server was killed by `Ctrl-C` mid-image-optimization, leaving a 0-byte AVIF under `.next/dev/cache/images/<key>/`. From the next `next dev` onwards, every image request logged the LRU error. Setting `images.unoptimized: true` silenced it (the disk cache never engages); downgrading to `next@16.1.x` (pre-disk-cache) avoided it entirely. After removing the 0-byte file, the error stopped immediately.
