// Project metadata only. Do not download, render, resize or proxy artwork.
const routes = /^\/(?:fr|us|tr|global|movies|series(?:-v2)?)\/(?:(?:collections-only|mobile-desktop-collections|native-bridge(?:\/mobile)?)\/)?(catalog|meta)\//;
const tmdb = /^https:\/\/image\.tmdb\.org\/t\/p\/(?:original|w\d+|h\d+)\/([a-zA-Z0-9_-]+\.(?:jpg|jpeg|png|webp))$/;
const renderer = /^\/(?:(?:fr|us|tr|global|movies|series(?:-v2)?)\/(?:desktop-content-card|shield-content-card|calendar-card|content-card)\.(?:jpg|svg)|images\/original\.(?:jpg|png))$/;

function asset(value, origin, keys) {
  if (typeof value !== 'string' || value.length>8192) return null;
  const direct = tmdb.exec(value);
  if (direct) return direct[1];
  if (!value.includes('?')) return null;
  try {
    const u = new URL(value,origin);
    if (u.origin!==origin || !renderer.test(u.pathname)) return null;
    for (const key of keys) {
      const file=tmdb.exec(u.searchParams.get(key));
      if(file) return file[1];
    }
  } catch {}
  return null;
}
function cdn(file,width) {
  return file ? 'https://image.tmdb.org/t/p/w'+width+'/'+file : undefined;
}
// Nuvio's own secondary line, shown only on screens with labels enabled.
function caption(item) {
  const fields=[];
  function add(value) {
    if(typeof value!=='string')return;
    const text=value.replace(/\s+/g,' ').trim();
    if(text && !fields.join(' ').toLowerCase().includes(text.toLowerCase())) fields.push(text);
  }
  add(item.releaseInfo);
  if (!fields.length) add((item.originalReleaseDate || item.released || '').toString().slice(0,10));
  if(Array.isArray(item.streamingProviders) && item.streamingProviders.length===1) add(item.streamingProviders[0]);
  if(Array.isArray(item.genres)) add(item.genres[0]);
  return fields.join('  •  ') || undefined;
}

function project(item,origin,catalog) {
  if(!item || typeof item!=='object') return item;
  const wideKeys=['src','background','poster','fallback'];
  const wide = [item.landscapePoster,item.background,item.banner,item.poster,item._rawPosterUrl]
    .map(v=>asset(v,origin,wideKeys)).find(Boolean);
  const portrait = asset(item._rawPosterUrl,origin,wideKeys) ||
    asset(item.poster,origin,['fallback','poster','src','background']) || wide;
  const card=cdn(wide,780);
  const result={...item,poster:catalog?card:cdn(portrait,500),
    background:catalog?card:cdn(wide,1280),banner:card,
    logo:cdn(asset(item.logo,origin,['src']),500),
    _rawPosterUrl:catalog?card:cdn(portrait,500)};
  // Compose uses its native clearlogo/title only when landscapePoster is absent.
  delete result.landscapePoster;
  if(catalog) { result.posterShape='landscape'; result.releaseInfo=caption(item); }
  if(item.thumbnail) result.thumbnail=cdn(asset(item.thumbnail,origin,wideKeys),500);
  if(Array.isArray(item.videos)) result.videos=item.videos.map(v=>{
    if(!v || typeof v!=='object') return v;
    const video={...v};
    for(const key of ['thumbnail','poster','background','banner','landscapePoster','logo'])
      if(key in video) video[key]=cdn(asset(video[key],origin,wideKeys),key==='background'?780:500);
    return video;
  });
  return result;
}
export async function nativeResponse(request,response) {
  const url=new URL(request.url);
  if (request.method!=='GET' || !routes.test(url.pathname) || !response.ok ||
      !response.headers.get('content-type')?.includes('application/json')) return response;
  const data=await response.json();
  if(Array.isArray(data.metas)) data.metas=data.metas.map(m=>project(m,url.origin,true));
  if(data.meta) data.meta=project(data.meta,url.origin,false);
  const headers=new Headers(response.headers);
  for(const key of ['content-length','etag','content-encoding']) headers.delete(key);
  headers.set('X-Nuvio-Art','tmdb-direct-v1');
  return new Response(JSON.stringify(data),{status:response.status,headers});
}
