import test from 'node:test';
import assert from 'node:assert/strict';
import router from '../runtime/router.mjs';

test('simultaneous Shield poster artwork misses share one render and return independent bodies', async () => {
  let calls = 0;
  const env = { ASSETS: {
    async fetch() {
      calls++;
      await new Promise(resolve => setTimeout(resolve, 35));
      return new Response(Buffer.from('fake-artwork-bytes'), { headers: { 'content-type': 'image/jpeg' } });
    }
  } };
  const url = 'https://nuvio.test/fr/genre-folder-art.svg?genre=action&variant=card&label=ACTION';
  const responses = await Promise.all(Array.from({ length: 14 }, () => router.fetch(new Request(url), env, {})));
  assert.equal(calls, 1, 'only one cold asset load for fourteen identical posters');
  assert(responses.every(r => r.status === 200));
  const bodies = await Promise.all(responses.map(r => r.text()));
  assert(bodies.every(b => b === bodies[0] && b.includes('<svg')));
  assert(responses.some(r => r.headers.get('x-nuvio-cache') === 'COALESCED'));
  await router.fetch(new Request(url), env, {}); // no backing cache: a new independent batch
  assert.equal(calls, 2, 'in-flight task is released when complete');
});

test('failed poster requests are never permanently coalesced', async () => {
  let calls = 0;
  const env = { ASSETS: {
    async fetch() {
      calls++;
      await new Promise(resolve => setTimeout(resolve, 25));
      return calls === 1
        ? new Response('unavailable', { status: 503 })
        : new Response(Buffer.from('fresh-image'), { headers: { 'content-type': 'image/jpeg' } });
    }
  } };
  const url = 'https://nuvio.test/fr/genre-folder-art.svg?genre=drama&variant=card&label=DRAMA';
  const failed = await Promise.all(Array.from({ length: 7 }, () => router.fetch(new Request(url), env, {})));
  assert(failed.every(r => r.status === 503));
  assert.equal(calls, 1);
  const recovered = await router.fetch(new Request(url), env, {});
  assert.equal(recovered.status, 200);
  assert.equal(calls, 2, 'subsequent request retries when source recovers');
});

test('public catalog and artwork bursts share disk reads across all profiles', async t => {
  const original = globalThis.caches;
  t.after(() => { globalThis.caches = original; });
  let reads = 0;
  globalThis.caches = {default: {async match(key) {
    reads++;
    await new Promise(resolve => setImmediate(resolve));
    return new Response(key.url);
  }}};
  const paths = [
    '/fr/catalog/movie/example.json', '/tr/native-bridge/catalog/series/example.json',
    '/us/mobile-desktop-collections/catalog/movie/example.json',
    '/global/collections-only/catalog/series/example.json',
    '/movies/native-bridge/mobile/catalog/movie/example.json',
    '/series/artwork/genre/action.webp?v=premium-1',
    '/series-v2/artwork/backdrop/drama.jpg?v=premium-1',
    '/design-meta/art/series/tt1234567/landscape.svg?v=oracle-vector-v4-film-details'
  ];
  const burst = path => Promise.all(Array.from({length:12}, async () => {
    const res = await router.fetch(new Request('https://nuvio.test'+path), {}, {});
    const body = await res.text();
    assert.equal(new URL(body).pathname, path.split('?')[0]);
    return res.headers.get('x-nuvio-cache');
  }));
  const results = await Promise.all(paths.map(burst));
  assert.equal(reads, paths.length);
  for (const list of results) assert.equal(list.filter(v => v === 'COALESCED').length,11);
});

test('catalog timezone, credentials and pagination remain isolated', async t => {
  const original = globalThis.caches;
  t.after(() => { globalThis.caches = original; });
  let reads = 0;
  globalThis.caches = {default: {async match(key) {
    reads++;
    return new Response(key.url);
  }}};
  const base = 'https://nuvio.test/us/native-bridge/mobile/catalog/movie/test.json';
  const read = async (headers, suffix='') => (await router.fetch(new Request(base+suffix,{headers}),{},{})).text();
  const [a,b] = await Promise.all([
    read({'x-nuvio-timezone':'Europe/Brussels'}), read({'x-nuvio-timezone':'America/New_York'}),
    read({authorization:'test'}), read({authorization:'test'}), read({cookie:'a=b'}),
    read({}), read({},'?skip=24')
  ]);
  assert.notEqual(a,b);
  assert.equal(reads,7);
});

test('public platform covers share local asset reads without retaining failures', async () => {
  let reads = 0;
  const env = {ASSETS:{async fetch(){
    reads++;
    return new Response('art',{status:reads === 1 ? 503 : 200});
  }}};
  const get = () => router.fetch(new Request('https://nuvio.test/tr/platform-card.jpg?provider=netflix'),env,{});
  const batch = await Promise.all(Array.from({length:12},get));
  assert.ok(batch.every(res => res.status === 503));
  assert.equal(reads,1);
  assert.equal((await get()).status,200);
  assert.equal(reads,2);
});
