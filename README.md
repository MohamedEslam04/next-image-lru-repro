# Minimal repro: `LRUCache: calculateSize returned 0` in `next/image`

Companion to: https://github.com/vercel/next.js/issues/<TBD>

## The bug

A single 0-byte file in `.next/cache/images/<key>/` permanently poisons the
disk-LRU singleton inside `next/dist/server/lib/disk-lru-cache.external.js`.
Every subsequent `next/image` cache-write logs:

```
Error: LRUCache: calculateSize returned 0, but size must be > 0.
Items with size 0 would never be evicted, causing unbounded cache growth.
⨯ Failed to write image to cache <key>
```

Pages still render, but the disk image cache is broken for the rest of the
process.

## Reproduce (any Next.js 16.2.x app)

```bash
# This repo
npm install

# Poison the cache with a 0-byte file (the same state a `next dev` killed
# mid-write leaves behind on Windows)
mkdir -p .next/cache/images/anyKey
: > .next/cache/images/anyKey/14400.1.a.b.avif

npm run dev &
sleep 8
curl -sS -o /dev/null "http://localhost:3000/_next/image?url=%2Flogo.png&w=256&q=75"
```

Watch the dev server stdout — the LRU error fires.

## Root cause

| File (under `node_modules/next/dist/`) | Lines | Role |
| --- | --- | --- |
| `server/image-optimizer.js` | 179-196 | `initCacheEntries` reads every file's byte length and pushes `{ key, size: 0 }` for 0-byte files |
| `server/lib/disk-lru-cache.external.js` | 30-52 | `getOrInitDiskLRU` replays entries into the LRU via `lru.set(key, 0)`; module-scoped `_diskLRUPromise` caches the rejection forever |
| `server/lib/lru-cache.js` | 91-99 | `LRUCache.set` throws unconditionally for `size <= 0` |

## Workaround

```bash
find .next/cache/images -size 0 -delete
# restart dev server
```

## What's in this repo

A skeletal Next.js 16.2.4 + next-intl + Turbopack scaffold that mirrors a
real-world app I hit this in. The scaffold itself is **not** required to
reproduce — the steps above work in any fresh `create-next-app`. It's provided
for issue triagers who want a one-clone repro.

- `app/[locale]/{layout,page}.tsx` — 4 `priority <Image>` components
- `proxy.ts` — root-level `next-intl/middleware`
- `next.config.ts` — `images.formats: ['image/avif', 'image/webp']`
- `public/{logo,dark-logo}.png` — test fixtures

Provenance: the disk image cache was introduced in
[vercel/next.js@39eb8e0](https://github.com/vercel/next.js/commit/39eb8e0ac498b48855a0430fbf4c22276a73b4bd).
