import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { catalogPaths, run } from '../scripts/warm-films-monde-artwork.mjs';

const root = resolve(import.meta.dirname, '..');
const now = new Date('2026-11-01T11:00:00Z');

test('warmer covers current catalog profiles and rotates existing genre, date and annual routes', () => {
  const first = catalogPaths(now, 0);
  assert(first.includes('/movies/catalog/movie/movies-fr-cinema-all-2026-11.json'));
  assert(first.includes('/movies/native-bridge/catalog/movie/movies-fr-all-all-2026-11.json'));
  assert(first.includes('/movies/native-bridge/mobile/catalog/movie/movies-fr-all-all-2026-11.json'));
  assert(first.includes('/movies/mobile-desktop-collections/catalog/movie/movies-fr-all-all-2026-11.json'));
  assert(first.includes('/movies/catalog/movie/movies-fr-all-all-annual-2025.json'));
  assert(first.includes('/movies/catalog/movie/movies-fr-all-all-today.json'));
  assert(first.length <= 14);
  assert.notDeepEqual(first, catalogPaths(now, 1));
});

test('warmer takes film IDs from catalogs and primes the actual V4 URL on Oracle', async () => {
  const requested = [];
  const posters = [];
  let active = 0;
  let maxActive = 0;
  const metas = [
    { id: 'tt1234567', type: 'movie', poster: 'https://image.tmdb.org/t/p/w780/example.jpg' },
    { id: 'tmdb:movie:456', type: 'movie', poster: 'https://image.tmdb.org/t/p/w500/portrait.jpg' },
    { id: 'tt7654321', type: 'series', poster: 'https://image.tmdb.org/t/p/w500/series.jpg' },
    { id: 'tt7654321', type: 'movie' },
    { id: '../../foreign', type: 'movie', poster: 'https://example.com/foreign.jpg' }
  ];
  const fetcher = async (url, options) => {
    const u = new URL(url);
    assert.equal(u.origin, 'http://127.0.0.1:3000');
    assert.equal(options.redirect, 'error');
    requested.push(u.pathname);
    const headers = { 'x-nuvio-origin': 'oracle-vm' };
    if (u.pathname === '/_oracle/health') {
      return Response.json({ ok: true, runtime: 'oracle-vm' }, { headers });
    }
    if (u.pathname.startsWith('/movies/')) return Response.json({ metas }, { headers });
    posters.push(u.pathname + u.search);
    active++;
    maxActive = Math.max(maxActive, active);
    await new Promise(resolve => setImmediate(resolve));
    active--;
    return new Response('<svg/>', { headers: { 'content-type': 'image/svg+xml', 'x-nuvio-cache': 'HIT' } });
  };
  const result = await run({ now, iteration: 0, fetcher });
  assert.deepEqual(requested.slice(1, -2), catalogPaths(now, 0));
  assert.deepEqual(posters, [
    '/design-meta/art/movie/tt1234567/landscape.svg?v=oracle-vector-v4-film-details',
    '/design-meta/art/movie/tmdb:movie:456/landscape.svg?v=oracle-vector-v4-film-details'
  ]);
  assert.equal(maxActive, 2);
  assert.equal(result.finished, 2);
  assert.equal(result.hits, 2);
});

test('warmer is bounded and starts after runtime health, with shutdown on rollback', () => {
  const service = readFileSync(resolve(root, 'oracle/nuvio-movies-warm.service'), 'utf8');
  const timer = readFileSync(resolve(root, 'oracle/nuvio-movies-warm.timer'), 'utf8');
  const updater = readFileSync(resolve(root, 'oracle/update.sh'), 'utf8');
  assert.match(service, /CPUQuota=15%/);
  assert.match(service, /MemoryMax=192M/);
  assert.match(service, /scripts\/warm-films-monde-artwork\.mjs/);
  assert.match(timer, /OnUnitActiveSec=4min/);
  assert.match(updater, /systemctl stop nuvio-movies-warm.timer nuvio-movies-warm.service/);
  assert.match(updater, /systemctl disable nuvio-movies-warm.timer/);
  assert.doesNotMatch(updater, /systemctl enable --now nuvio-movies-warm.timer/);
  assert.match(updater, /systemctl disable --now nuvio-movies-warm.timer/);
});

test('warmer fills 72 slots despite overlapping profiles and rotates deeper films', async () => {
  const sample = async iteration => {
    const posters = new Set();
    const paths = catalogPaths(now, iteration);
    const fetcher = async url => {
      const path = new URL(url).pathname;
      const headers = { 'x-nuvio-origin':'oracle-vm' };
      if (path === '/_oracle/health') return Response.json({ok:true,runtime:'oracle-vm'},{headers});
      if (path.startsWith('/movies/')) {
        const group = paths.indexOf(path);
        const metas = Array.from({length:24}, (_,i) => ({
          type:'movie',id:'tt'+(1000000 + (i < 6 ? 0 : group*100) + i),poster:'art'
        }));
        return Response.json({metas},{headers});
      }
      posters.add(path);
      return new Response('<svg/>',{headers:{'content-type':'image/svg+xml'}});
    };
    const result = await run({now,iteration,fetcher});
    assert.equal(result.finished,72);
    assert.equal(posters.size,72);
    assert.ok(posters.has('/design-meta/art/movie/tt1000023/landscape.svg'));
    return posters;
  };
  assert.notDeepEqual(await sample(0),await sample(9));
});

test('all seven first screens stay bounded and only use local Oracle paths', async () => {
  const {warmScreens}=await import('../scripts/first-screen.mjs');
  let busy=0,max=0;
  const fetcher=async(url,opts)=>{
    assert.equal(new URL(url).origin,'http://127.0.0.1:3000');
    assert.equal(opts.redirect,'error');
    busy++;max=Math.max(max,busy);
    await new Promise(r=>setImmediate(r));busy--;
    const headers={'x-nuvio-origin':'oracle-vm'};
    if(url.endsWith('manifest.json'))return Response.json({catalogs:[{type:'series',id:'all-all-2026-11'}]},{headers});
    if(url.endsWith('.json'))return Response.json({metas:Array.from({length:20},(_,i)=>({
      type:'series',id:'tmdb:tv:'+(i+1),poster:'https://example.invalid/global/desktop-content-card.jpg?id='+i
    }))},{headers});
    return new Response('image',{headers});
  };
  assert.deepEqual(await warmScreens({fetcher,now}),{rows:7,images:12,errors:0});
  assert.equal(max,2);
});

test('AniList uses only the exact existing local poster and preserves JPEG bytes', async () => {
  const {rememberAnime,animePoster}=await import('../runtime/anime-poster.mjs');
  const origin='https://test.invalid';
  const poster=origin+'/global/desktop-content-card.jpg?title=ABC';
  rememberAnime(origin,[{type:'series',id:'anilist:123',poster},
    {type:'series',id:'anilist:345',poster:'https://other.invalid/global/desktop-content-card.jpg'}]);
  assert.equal(await animePoster(origin,'anilist:345',null),null);
  const image=await animePoster(origin,'anilist:123',async req=>{
    assert.equal(req.url,poster);
    return new Response('source',{headers:{'content-type':'image/jpeg'}});
  });
  assert.ok((await image.text()).includes(Buffer.from('source').toString('base64')));
});

test('native catalogs expose the direct photo and local title slot on all seven routes', async () => {
  const {nativeResponse}=await import('../runtime/tmdb-native.mjs');
  const origin='https://test.invalid';
  const photo='https://image.tmdb.org/t/p/w780/test.jpg';
  const item={id:'tt1234567',type:'movie',name:'Test',releaseInfo:'2026',genres:['Drame'],
    streamingProviders:['Arte'],logo:origin+'/transparent.svg',
    background:origin+'/fr/calendar-card.jpg?src='+encodeURIComponent(photo),poster:'https://image.tmdb.org/t/p/w500/portrait.jpg'};
  for (const region of ['fr','global','us','tr','movies','series','series-v2']) {
    for (const prefix of ['','native-bridge/','collections-only/','mobile-desktop-collections/','native-bridge/mobile/']) {
      const req=new Request(origin+'/'+region+'/'+prefix+'catalog/movie/example.json');
      const out=await nativeResponse(req,Response.json({metas:[item,{...item,background:null,poster:'https://other.invalid/a.jpg'}]}));
      const {metas:[a,b]}=await out.json();
      assert.equal(a.poster,photo);assert.equal(a.background,photo);
      assert.equal(a.landscapePoster,undefined);assert.equal(a.logo,undefined);
      assert.equal(a.name,'Test');assert.equal(a.releaseInfo,'2026 · Arte · Drame');
      assert.equal(b.poster,undefined);assert.equal(b.name,a.name);
    }
  }
});

test('compact episode subtitle and full info preserve search, details and synopsis',async()=>{
  const {nativeResponse}=await import('../runtime/tmdb-native.mjs');
  const item={type:'series',id:'tt1234567',name:'Exemple',episodeCode:'S02E04',released:'2026-12-01T00:00:00Z',
    releaseInfo:'S02E04',description:'Synopsis',streamingProviders:['Arte','Max'],genres:['Drame','Crime'],
    runtime:'45 min',seasonCount:2,imdbRating:'8.2'};
  const read=async path=>(await nativeResponse(new Request('https://test.invalid/fr/'+path),
    Response.json(path.startsWith('meta')?{meta:item}:{metas:[item]}))).json();
  const row=(await read('catalog/series/example.json')).metas[0];
  assert.equal(row.name,'Exemple');
  assert.equal(row.releaseInfo,"S02E04 · 01/12 · Arte");
  for(const field of ['Série','S02E04','01/12/2026','Arte','Max','Drame','Crime','45 min','2 saisons','★ 8.2/10']) {
    assert.ok(row.description.includes(field));
  }
  assert.ok(row.description.endsWith('Synopsis'));
  assert.equal((await read('catalog/series/example/search=Exemple.json')).metas[0].name,item.name);
  assert.equal((await read('meta/series/tt1234567.json')).meta.name,item.name);
});

test('landscape TV preserves the logo URL and fits the release under the unmodified title',async()=>{
  const {nativeResponse}=await import('../runtime/tmdb-native.mjs');
  const name='New York Police Judiciaire';
  const item={name,type:'series',released:'2027-01-07',releaseInfo:'S26E08 • JEU 07 JANV • AMAZON PRIME VIDEO',
    streamingProviders:['Amazon Prime Video','Canal+'],logo:'https://image.tmdb.org/t/p/w500/logo.png'};
  for(const region of ['fr','us','tr','global','movies','series','series-v2']){
    const out=await nativeResponse(new Request('https://test.invalid/'+region+'/catalog/series/test.json'),
      Response.json({metas:[item,{...item,releaseInfo:'EP12 • JEU 07 JANV • 01:20 • ANIME JAPON + CORÉE'},
        {...item,releaseInfo:'S03E10 • JEU 07 JANV • PARAMOUNT PLUS'}]}));
    const {metas:[a,b,c]}=await out.json();
    assert.equal(a.name,name);
    assert.equal(a.logo,item.logo);
    assert.equal(a.releaseInfo,'S26E08 · 07/01 · Prime Video');
    assert.ok(a.description.includes('Canal+'));
    assert.equal(b.releaseInfo,'EP12 · 07/01 · Anime JP/KR');
    assert.equal(c.releaseInfo,'S03E10 · 07/01 · Paramount+');
  }
});

test('Shield skips duplicate portrait assets and fits portrait-only cards', async()=>{
  const {nativeResponse}=await import('../runtime/tmdb-native.mjs');
  const origin='https://test.invalid';
  const poster='https://image.tmdb.org/t/p/w500/portrait.jpg';
  const duplicate=poster.replace('w500','w780');
  const background='https://image.tmdb.org/t/p/w1280/wide.jpg';
  const item={type:'series',poster,landscapePoster:duplicate,background};
  const req=new Request(origin+'/series-v2/catalog/series/month.json');
  const {metas:[a,b,c]}=await (await nativeResponse(req,Response.json({metas:[
    item,{...item,background:duplicate},{poster:origin+'/fr/calendar-card.jpg?fallback='+encodeURIComponent(poster),banner:background}
  ]}))).json();
  assert.equal(a.poster,background.replace('w1280','w780'));
  assert.equal(c.poster,a.poster);
  assert.equal(b.landscapePoster,undefined);
  assert.equal(b.background,b.poster);
  assert.equal(new URL(b.poster).searchParams.get('role'),'shield16x9');
  assert.equal(new URL(b.poster).searchParams.get('src'),duplicate);
  const detail=new Request(origin+'/series-v2/meta/series/tt1234567.json');
  assert.equal((await (await nativeResponse(detail,Response.json({meta:item}))).json()).meta.poster,poster);
});

test('Oracle cards retain direct TMDB backdrops with CALENDAR_CARDS=false',async()=>{
  const {fastContentCards}=await import('../regions/fr/api/fast-content-cards.cjs');
  const {nativeResponse}=await import('../runtime/tmdb-native.mjs');
  const origin='https://test.invalid';
  const poster='https://image.tmdb.org/t/p/w500/portrait.jpg';
  const background='https://image.tmdb.org/t/p/w1280/wide.jpg';
  const item={type:'series',poster,background};
  const req=new Request(origin+'/series-v2/catalog/series/month.json');
  for(const source of [background,origin+'/fr/calendar-card.svg?src='+encodeURIComponent(background)]){
    const card=fastContentCards(origin+'/fr',item,{...item,background:source});
    const {metas:[row]}=await (await nativeResponse(req,Response.json({metas:[card]}))).json();
    assert.equal(row.poster,background.replace('w1280','w780'));
    assert.equal(row.landscapePoster,undefined);
    assert.equal(row.background,row.poster);
    assert.equal(row.banner,row.poster);
  }
});
