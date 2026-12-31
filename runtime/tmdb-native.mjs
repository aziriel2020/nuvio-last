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
// Nuvio TV gives the landscape card a single subtitle line under its title.
function serviceLabel(value) {
  return value.replace(/^(?:amazon )?prime video$/i,'Prime Video')
    .replace(/^amazon video$/i,'Amazon VOD')
    .replace(/^paramount plus$/i,'Paramount+')
    .replace(/^disney plus$/i,'Disney+')
    .replace(/^apple tv plus$/i,'Apple TV+')
    .replace(/^anime japon [＋+] corée$/i,'Anime JP/KR');
}
function cardInfo(item) {
  const clean = value => typeof value === 'string' ? value.replace(/\s+/g,' ').trim() : '';
  const list = values => [...new Set((Array.isArray(values)?values:[]).map(clean).filter(Boolean))];
  function displayDate(value) {
    const raw=clean(value).slice(0,10);
    if (!/^\d{4}-\d\d-\d\d$/.test(raw) || !Number.isFinite(Date.parse(raw)) ||
        new Date(raw).toISOString().slice(0,10)!==raw) return '';
    return raw.split('-').reverse().join('/');
  }
  const providers=list(item.streamingProviders);
  const genres=list(item.genres);
  const info=clean(item.releaseInfo);
  const episode=clean(item.episodeCode) || info.match(/\bS\d{1,3}\s?E\d{1,4}\b|\b[ÉE]p(?:isode)?\.?\s*\d+/i)?.[0];
  const date=displayDate(item.released);
  const premiere=displayDate(item.originalReleaseDate);
  const type=item.type==='movie'?'Film':item.type==='series'?'Série':'';
  const rating=Number(item.tmdbRating ?? item.vote_average ?? item.imdbRating);
  const score=rating>0 && rating<=10 ? '★ '+rating.toFixed(1)+'/10' : '';
  const count=Number(item.seasonCount ?? item.number_of_seasons);
  const seasons=Number.isInteger(count)&&count>0 ? count+(count===1?' saison':' saisons') : '';
  const duration=typeof item.runtime==='number' && item.runtime>0 ? item.runtime+' min' : clean(item.runtime);
  const fields=info.split(/[•·]/).map(clean).filter(Boolean);
  const day=/^(?:(?:LUN|MAR|MER|JEU|VEN|SAM|DIM) )?\d{1,2} [A-ZÀ-Ü]{3,9}\.?$/i;
  const source=fields.length>1 ? fields.find(f=>!day.test(f) && !/^(?:\d|film$|série$)/i.test(f) && f!==episode && f!==type && !/^S\d+E\d+/i.test(f)) : '';
  const provider=serviceLabel(source || providers[0] || '');
  const when=(date||premiere).slice(0,5) || fields.find(f=>day.test(f)) || info.match(/\b(?:19|20)\d{2}\b/)?.[0];
  const compact=[episode,when,provider].filter(Boolean);
  const join=()=>compact.join(' · ');
  if(join().length>28 && provider) {
    const room=Math.max(1,28-(join().length-provider.length));
    compact[compact.length-1]=provider.slice(0,room-1).trimEnd()+'…';
  }
  for(const extra of [score && score.split('/')[0],duration,genres[0]]) {
    if(extra && [...compact,extra].join(' · ').length<=28) compact.push(extra);
  }
  const parts=[];
  const add=value=>{
    if(value && !parts.some(x=>x.toLowerCase()===value.toLowerCase()))parts.push(value);
  };
  add(type);
  if(episode&&!info.includes(episode))add(episode);
  if(info && !(/^\d{4}$/.test(info) && (date.endsWith(info)||premiere.endsWith(info)))) add(info);
  if(date&&!info.includes(date)) add(date);
  if(premiere && premiere!==date) add('Sortie originale '+premiere);
  add(score);
  add(seasons);
  add(duration);
  for(const p of providers)if(!info.toLowerCase().includes(p.toLowerCase()))add(p);
  for(const g of genres)add(g);
  add(clean(item.status));
  add(clean(item.country));
  add(clean(item.language));
  return {short:join() || info || type, full:parts.join('  •  ')};
}

function shieldArtwork(item,origin) {
  // Compare file names, since w500 and w780 can point at the same portrait.
  const raw = asset(item._rawPosterUrl,origin,['fallback','poster','src']) ||
    asset(item.poster,origin,['fallback','poster','src']);
  const sources = [item.landscapePoster,item.background,item.banner,item.poster];
  const wide = sources.map(v=>asset(v,origin,['src','background']))
    .find(file=>file && file!==raw);
  if(wide) return cdn(wide,780);
  // A renderer can carry only a fallback poster. Never crop it to fill the row.
  const only = raw || sources.map(v=>asset(v,origin,['fallback','poster'])).find(Boolean);
  if(!only) return undefined;
  return origin+'/images/original.jpg?role=shield16x9&src='+encodeURIComponent(cdn(only,780));
}

function project(item,origin,catalog,shield=false) {
  if(!item || typeof item!=='object') return item;
  const wideKeys=['src','background','poster','fallback'];
  const wide = [item.landscapePoster,item.background,item.banner,item.poster,item._rawPosterUrl]
    .map(v=>asset(v,origin,wideKeys)).find(Boolean);
  const portrait = asset(item._rawPosterUrl,origin,wideKeys) ||
    asset(item.poster,origin,['fallback','poster','src','background']) || wide;
  const card=shield ? shieldArtwork(item,origin) || cdn(wide,780) : cdn(wide,780);
  const result={...item,poster:catalog?card:cdn(portrait,500),
    background:catalog?card:cdn(wide,1280),banner:card,
    logo:cdn(asset(item.logo,origin,['src']),500),
    _rawPosterUrl:catalog?card:cdn(portrait,500)};
  // The native TV overlay requires this key to be absent. All card URLs
  // above already point at the selected widescreen image.
  delete result.landscapePoster;
  const {short,full}=cardInfo(item);
  if(catalog) {
    result.posterShape='landscape';
    if(short) result.releaseInfo=short;
  }
  if(full && (catalog || item.description)) {
    result.description=full+(item.description?'\n\n'+item.description:'');
  }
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
  const shield=/^\/(?:series(?:-v2)?|movies)\//.test(url.pathname) && !url.pathname.includes('/mobile-desktop-collections/') && !url.pathname.includes('/native-bridge/mobile/');
  if(Array.isArray(data.metas)) data.metas=data.metas.map(m=>project(m,url.origin,true,shield));
  if(data.meta) data.meta=project(data.meta,url.origin,false);
  const headers=new Headers(response.headers);
  for(const key of ['content-length','etag','content-encoding']) headers.delete(key);
  headers.set('X-Nuvio-Art','tmdb-direct-v1');
  return new Response(JSON.stringify(data),{status:response.status,headers});
}
