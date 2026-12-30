import test from 'node:test';
import assert from 'node:assert/strict';
import { magnets } from './magnets.mjs';

test('Private catalog, artwork, file selection and on-demand playback',async t=>{
  const env={NUVIO_AD_TOKEN:'a'.repeat(40),ALLDEBRID_API_KEY:'test',TMDB_API_KEY:'mock'};
  const get=path=>magnets('/ad/'+env.NUVIO_AD_TOKEN+'/'+path,'GET',env);
  let unlocked=0;
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    if(url.includes('api.themoviedb.org')) return Response.json({results:[{media_type:'tv',backdrop_path:'/cover.jpg'}]});
    assert.equal(opts.headers.Authorization,'Bearer test');
    const ok=data=>Response.json({status:'success',data});
    if(url.endsWith('/status')) return ok({magnets:[{filename:'Example.S01.1080p',id:42}]});
    if(url.endsWith('/files')) return ok({magnets:[{id:'42',files:[{e:['10.mkv','1.mp4','1.srt'].map(n=>({n,l:'https://alldebrid.com/f/'+n}))}]}]});
    assert.equal(opts.body.get('link'),'https://alldebrid.com/f/1.mp4');
    unlocked++;
    return ok({link:'https://example.org/movie.mp4'});
  });
  assert.equal((await magnets('/ad/wrong/manifest.json','GET',env))[0],404);
  assert.equal((await magnets('/ad/'+env.NUVIO_AD_TOKEN+'/manifest.json','GET',{}))[0],404);
  assert.equal((await get('manifest.json'))[1].catalogs[0].name,'Mes magnets AllDebrid');
  const [card]=(await get('catalog/movie/admag.json'))[1].metas;
  assert.equal(card.posterShape,'landscape');
  assert.deepEqual((await get('meta/movie/admag%3A42.json'))[1].meta,card);
  assert.deepEqual((await get('catalog/movie/admag/skip=1.json'))[1].metas,[]);
  const {streams}=(await get('stream/movie/admag:42.json'))[1];
  assert.deepEqual(streams.map(s=>s.title),['1.mp4','10.mkv']);
  assert.equal(unlocked,0);
  assert.deepEqual(await magnets(new URL(streams[0].url).pathname,'GET',env),[302,{},'https://example.org/movie.mp4']);
  assert.equal(unlocked,1);
});
