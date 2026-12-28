import { FILM_DETAILS_PROFILE } from '../runtime/movie-vector-art.cjs';

const LOCAL = 'http://127.0.0.1:3000';
const regions = ['global', 'fr', 'us', 'tr', 'series-v2', 'series', 'movies'];
const card = /^\/(?:fr|us|tr|global|series(?:-v2)?|movies)\/(?:desktop-content-card|shield-content-card|calendar-card)\.(?:jpg|svg)$/;

export function firstRows(region, catalogs, month, turn) {
  if (!regions.includes(region)) return [];
  const rows = catalogs.filter(c => /^(movie|series)$/.test(c.type) &&
    typeof c.id === 'string' && c.id.includes(month) && /^[a-z0-9_-]+$/i.test(c.id));
  const top = rows.find(c=>c.id.includes('all-all')) ||
    rows.find(c=>c.id.includes('netflix')) || rows.find(c=>c.id.includes('anime')) || rows[0];
  if (!top) return [];
  return [...new Set([top,rows[turn % rows.length]])].map(c =>
    '/'+region+'/catalog/'+c.type+'/'+encodeURIComponent(c.id)+'.json');
}

export function firstImages(metas) {
  const urls = new Set();
  for (const m of metas.slice(0,6)) {
    try {
      const u = new URL(m.poster);
      // Only the path is reused. No catalog-provided origin or redirect is followed.
      if (card.test(u.pathname) || u.pathname === '/images/original.jpg') urls.add(u.pathname+u.search);
    } catch {}
    if (!/^(movie|series)$/.test(m.type) || !/^(?:tt\d{5,12}|tmdb:(?:(?:movie|tv):)?[1-9]\d{0,11}|anilist:\d{1,10})$/.test(m.id)) continue;
    urls.add('/design-meta/art/'+m.type+'/'+encodeURIComponent(m.id)+'/landscape.svg?v='+FILM_DETAILS_PROFILE);
  }
  return [...urls];
}

export async function warmScreens({fetcher=fetch, now=new Date(), budget=55000}={}) {
  const end=Date.now()+budget;
  const month=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Brussels',year:'numeric',month:'2-digit'}).format(now);
  const turn=Math.floor(+now/240000);
  const seen=new Set();
  const counts={rows:0,images:0,errors:0};
  async function get(path,json) {
    const r=await fetcher(LOCAL+path,{redirect:'error',signal:AbortSignal.timeout(Math.max(1,Math.min(8000,end-Date.now())))});
    if(!r.ok || r.headers.get('x-nuvio-origin')!=='oracle-vm'){
      await r.body?.cancel(); throw Error('Oracle '+r.status);
    }
    if(json) return r.json();
    await r.arrayBuffer();
  }
  const queue=[...regions];
  const extra=[];
  async function worker(){
    while(Date.now()<end && (queue.length||extra.length)){
      try {
        let path;
        if(queue.length){
          const region=queue.shift();
          const manifest=await get('/'+region+'/manifest.json',true);
          const [primary,other]=firstRows(region,manifest.catalogs,month,turn);
          if(other)extra.push(other);
          path=primary;
        } else path=extra.shift();
        if(!path || Date.now()>=end)continue;
        const {metas}=await get(path,true);
        counts.rows++;
        for(const image of firstImages(metas)){
          if(Date.now()>=end || seen.size>=84)break;
          if(seen.has(image))continue;
          seen.add(image);
          try { await get(image,false); counts.images++; } catch { counts.errors++; }
        }
      } catch { counts.errors++; }
    }
  }
  await Promise.all([worker(),worker()]);
  return counts;
}
