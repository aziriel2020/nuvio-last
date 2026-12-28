#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import sharp from 'sharp';
const require = createRequire(import.meta.url);
const { SeriesStore } = require('../regions/series/src/store.cjs');
const { fromTmdb, V2_VERSION } = require('../regions/series/src/model.cjs');

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'nuvio-series-runtime-'));
const port = process.env.SERIES_TEST_PORT || '3328';
const origin = `http://127.0.0.1:${port}`;
const filename = path.join(temp, 'index.sqlite');
const store = new SeriesStore(filename);
const fixture = (id, animation = false, market = 'FR') => fromTmdb({ id, name: `Fixture ${id}`, genres: [{ id: animation ? 16 : 18 }], poster_path: '/portrait.jpg', backdrop_path: '/backdrop.jpg', first_air_date: '2026-01-01', external_ids: {}, 'watch/providers': { results: { [market]: { flatrate: [{ provider_id: 8, provider_name: 'Netflix' }] } } } });
for (let id = 1; id <= 205; id++) store.upsert(fixture(id));
store.upsert(fixture(999, true));
store.upsert(fixture(998, false, 'US'));
const env = { ...process.env, PUBLIC_ORIGIN: origin, PORT: port, HOST: '127.0.0.1', NUVIO_SERIES_DB: filename,
  NUVIO_CACHE_DIR: path.join(temp, 'cache'), NUVIO_NOW_OVERRIDE: '2026-10-18T17:00:00Z' };
execFileSync(process.execPath, ['scripts/build-runtime.js'], { env, stdio: 'pipe' });
const child = spawn(process.execPath, ['oracle/server.mjs'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
let logs = '';
child.stdout.on('data', (data) => { logs += data; }); child.stderr.on('data', (data) => { logs += data; });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(route) { return fetch(origin + route, { signal: AbortSignal.timeout(15000) }); }

try {
  let ready = false;
  for (let n = 0; n < 40; n++) {
    try { if ((await get('/_oracle/health')).ok) { ready = true; break; } } catch {}
    await sleep(250);
  }
  assert(ready, `Oracle test server failed to start: ${logs}`);
  const install = await (await get('/install.json')).json();
  assert.equal(install.seriesManifest, `${origin}/series-v2/manifest.json`);
  assert.equal(install.seriesLegacyManifest, `${origin}/series/manifest.json`);
  assert.equal(install.seriesVersion, V2_VERSION);
  const manifestResponse = await get('/series/manifest.json');
  assert.equal(manifestResponse.headers.get('cache-control'), 'no-store');
  const manifest = await manifestResponse.json();
  assert.equal(manifest.name, 'Nuvio Séries Streaming France');
  assert.equal(manifest.catalogs.find((c) => c.id === 'series-world-premieres-all-2026-10').name, 'Octobre 2026');
  assert.equal(manifest.catalogs.find((c) => c.id === 'series-fr-premieres-all-2026-10').name, 'Octobre 2026');
  const imports = await (await get('/series/nuvio-collections.json')).json();
  const desktop = await (await get('/series/nuvio-collections-desktop.json')).json();
  assert.equal(imports.length, 2); assert.equal(desktop.length, 2);
  assert(manifest.catalogs.some((c) => c.id === imports[0].folders[0].sources[0].catalogId));
  const v2Response = await get('/series-v2/manifest.json');
  assert.equal(v2Response.headers.get('cache-control'), 'no-store');
  const v2 = await v2Response.json();
  assert.notEqual(v2.id, manifest.id); assert.equal(v2.version, V2_VERSION);
  assert(v2.name.includes(V2_VERSION));
  assert(v2.catalogs.length * 2 < manifest.catalogs.length);
  assert(!v2.catalogs.some(c => /-(unclassified|10763)-/.test(c.id)));
  const v2Names = new Map(v2.catalogs.map((c) => [c.id, c.name]));
  for (const route of ['/series-v2/nuvio-collections.json', '/series-v2/nuvio-collections-desktop.json']) {
    const response = await get(route); assert.equal(response.headers.get('cache-control'), 'no-store');
    const collections = await response.json();
    assert.deepEqual(collections.map((c) => c.id), imports.map((c) => c.id));
    for (const collection of collections) for (const folder of collection.folders) for (const source of folder.sources) {
      assert.equal(source.addonId, v2.id); assert(v2Names.has(source.catalogId));
    }
  }
  const v2Data = await (await get('/series-v2/catalog/series/series-fr-premieres-all-all.json')).json();
  assert.equal(v2Data.metas.length, 100);
  assert(v2Data.metas.every(m => ['https://image.tmdb.org/t/p/w780/backdrop.jpg','https://image.tmdb.org/t/p/w780/portrait.jpg'].includes(m.background) && m.background===m.poster && !m.landscapePoster));
  const v2Status = await (await get('/series-v2/status.json')).json();
  assert.equal(v2Status.version, V2_VERSION); assert.equal(v2Status.addonId, v2.id);
  assert.equal(v2Status.genreArtwork.total, 25);
  assert.equal(v2Status.genreArtwork.ready, v2Status.genreArtwork.loaded === 25);
  const importedGenreImage = new URL((await (await get('/series-v2/nuvio-collections.json')).json())[0].folders[0].coverImageUrl);
  if (v2Status.genreArtwork.ready) {
    assert.match(importedGenreImage.pathname, /\/series-v2\/artwork\/genre\/all\.webp$/);
    const response = await get(importedGenreImage.pathname + importedGenreImage.search);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /^image\/webp/);
    const dimensions = await sharp(Buffer.from(await response.arrayBuffer())).metadata();
    assert.equal(dimensions.width, 1600); assert.equal(dimensions.height, 900);
  } else {
    assert.doesNotMatch(importedGenreImage.pathname, /\/artwork\/genre\//);
  }
  const v2Cover = await get('/series-v2/cover.jpg?v=france-v2');
  const v2CoverMeta = await sharp(Buffer.from(await v2Cover.arrayBuffer())).metadata();
  assert.equal(v2CoverMeta.width, 1600); assert.equal(v2CoverMeta.height, 900);
  const all = '/series/catalog/series/series-world-premieres-all-all';
  const ids = [];
  for (const skip of [0, 100, 200]) {
    const response = await get(`${all}/skip=${skip}.json`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('x-nuvio-runtime'), 'oracle-vm');
    const body = await response.json(); ids.push(...body.metas.map((m) => m.id));
    for (const meta of body.metas) {
      assert.equal(meta.posterShape, 'landscape');
      assert.match(meta.background,/^https:\/\/image\.tmdb\.org\/t\/p\/w780\//);
      assert.equal(meta.banner,meta.poster);
      assert.equal(meta.landscapePoster,undefined);
      assert.equal(meta.background,meta.poster);
    }
  }
  assert.equal(ids.length, 205); assert.equal(new Set(ids).size, 205);
  assert(!ids.includes('tmdb:tv:999'));
  assert(!ids.includes('tmdb:tv:998'));
  assert.equal((await get('/series/meta/series/tmdb%3Atv%3A998.json')).status, 404);
  assert.equal((await get('/series/meta/series/tmdb%3Atv%3A999.json')).status, 404);
  // The independent sync connection changes SQLite while the HTTP reader stays open.
  store.upsert(fixture(1, true));
  const refreshed = await (await get(`${all}/search=Fixture%201.json`)).json();
  assert(!refreshed.metas.some((m) => m.id === 'tmdb:tv:1'), 'animation correction must become visible without stale edge cache');
  const status = await (await get('/series/status.json')).json();
  assert.equal(status.eligible, 204); assert.equal(status.animationExcluded, 2);
  const image = await get(new URL(imports[0].folders[0].coverImageUrl).pathname + new URL(imports[0].folders[0].coverImageUrl).search);
  assert.equal(image.status, 200);
  assert.match(image.headers.get('content-type'), v2Status.genreArtwork.ready ? /^image\/webp/ : /^image\/jpeg/);
  const imageMeta = await sharp(Buffer.from(await image.arrayBuffer())).metadata();
  assert.equal(imageMeta.width, 1600); assert.equal(imageMeta.height, 900);
  const background = await get('/series/backdrop.jpg?v=france-v2');
  const backgroundMeta = await sharp(Buffer.from(await background.arrayBuffer())).metadata();
  assert.equal(backgroundMeta.width, 1920); assert.equal(backgroundMeta.height, 1080);
  const tvOffers = { results: { FR: { free: [{ provider_id: 1967, provider_name: 'Molotov TV' }] } } };
  store.upsert(fromTmdb({ id: 2001, name: 'Cleanup replay fiction', first_air_date: '2026-10-17', genres: [{id:18}], 'watch/providers': tvOffers }));
  store.upsert(fromTmdb({ id: 2002, name: 'Cleanup replay documentary', first_air_date: '2026-10-17', genres: [{id:18},{id:99}], 'watch/providers': tvOffers }));
  const mainCleanup = await (await get('/series-v2/catalog/series/series-fr-premieres-all-2026-10/search=Cleanup.json')).json();
  assert.equal(mainCleanup.metas.length,0);
  const docCleanup = await (await get('/series-v2/catalog/series/series-fr-premieres-99-2026-10/search=Cleanup.json')).json();
  assert.equal(docCleanup.metas.length,1);assert.equal(docCleanup.metas[0].name,'Cleanup replay documentary');
  const hiddenDiscover = await (await get('/series-v2/catalog/series/series-fr-premieres-unclassified-all.json')).json();
  assert.equal(hiddenDiscover.metas.length,0);
  console.log('Series Oracle integration passed: manifests, Shield/Desktop imports, 205 paginated entries, live animation correction, metadata gate, progress and cover renderer.');
} finally {
  child.kill('SIGTERM');
  await new Promise((resolve) => child.once('exit', resolve));
  store.close(); fs.rmSync(temp, { recursive: true, force: true });
}
