const name = 'Mes magnets AllDebrid';
const manifest = {
  id:'org.nuvio.private.magnets', version:'1.0.0', name,
  types:['movie'], idPrefixes:['admag:'], resources:['catalog','meta','stream'],
  catalogs:[{type:'movie', id:'admag', name, extra:[{name:'skip'}]}]
};

async function api(key, path, params = {}) {
  const response = await fetch('https://api.alldebrid.com/'+path, {
    method:'POST', headers:{Authorization:'Bearer '+key},
    body:new URLSearchParams(params), signal:AbortSignal.timeout(8000),
    redirect:'error'
  });
  const json = await response.json();
  if (!response.ok || json.status !== 'success') throw Error('AllDebrid');
  return json.data;
}

async function card(m, env) {
  const raw = String(m.filename || m.name || m.id);
  const title = raw.replace(/\.[a-z0-9]{2,4}$/i,'').replace(/[._]+/g,' ')
    .split(/\b(?:19\d\d|20\d\d|s\d{1,2}(?:e\d+)?|1080p|2160p|720p|web-dl|bluray)\b/i)[0].trim() || raw;
  const meta = {id:'admag:'+m.id, type:'movie', name:title, description:raw};
  const token = env.TMDB_READ_ACCESS_TOKEN || env.TMDB_ACCESS_TOKEN;
  const key = env.TMDB_API_KEY;
  if (!token && !key) return meta;
  try {
    const q = new URLSearchParams({query:title,language:'fr-FR'});
    if (!token) q.set('api_key',key);
    const response = await fetch('https://api.themoviedb.org/3/search/multi?'+q,{
      headers:token ? {Authorization:'Bearer '+token} : {},signal:AbortSignal.timeout(2500)
    });
    const results = (await response.json()).results.filter(x=>['tv','movie'].includes(x.media_type));
    const year = raw.match(/(?:19|20)\d\d/)?.[0];
    const match = results.find(x=>year && (x.release_date || x.first_air_date)?.startsWith(year)) || results[0];
    if (match?.backdrop_path) {
      meta.background = meta.poster = 'https://image.tmdb.org/t/p/w1280'+match.backdrop_path;
      meta.posterShape = 'landscape';
    } else if (match?.poster_path) meta.poster = 'https://image.tmdb.org/t/p/w500'+match.poster_path;
    if (match?.overview) meta.description = match.overview;
  } catch { /* Keep the entry playable when artwork is unavailable. */ }
  return meta;
}

function videos(files) {
  return files.flatMap(f=>f.e ? videos(f.e) :
    (/\.(mkv|mp4|avi|mov|webm|m4v|ts|m2ts)$/i.test(f.n) &&
     /^https:\/\/alldebrid\.com\/f\//.test(f.l) ? [f] : []));
}

export async function magnets(url, method, env=process.env) {
  const key = env.ALLDEBRID_API_KEY, secret = env.NUVIO_AD_TOKEN;
  const missing = [404,{}];
  if (!key || !/^[\w-]{32,128}$/.test(secret || '') || !url.startsWith('/ad/'+secret+'/')) return missing;
  if (method === 'OPTIONS') return [204,{}];
  if (!['GET','HEAD'].includes(method)) return [405,{}];
  const path = decodeURIComponent(url.split('?')[0].slice(secret.length+5));
  if (path === 'manifest.json') return [200,manifest];
  const list = path.match(/^catalog\/movie\/admag(?:\/skip=(\d+))?\.json$/);
  const item = path.match(/^(meta|stream)\/movie\/admag:(\d+)\.json$/);
  const play = path.match(/^play\/(\d+)\/(\d+)$/);
  if (!list && !item && !play) return missing;
  if (play || item?.[1] === 'stream') {
    const id = play?.[1] || item[2];
    const data = await api(key,'v4/magnet/files',{'id[]':id});
    const files = videos(data.magnets.find(m=>String(m.id)===id)?.files || []);
    files.sort((a,b)=>a.n.localeCompare(b.n,'fr',{numeric:true}));
    if (play) {
      const file = files[Number(play[2])];
      if (!file) return missing;
      const {link} = await api(key,'v4/link/unlock',{link:file.l});
      if (!/^https?:\/\//.test(link)) throw Error('Invalid stream');
      return [302,{},link];
    }
    const origin = new URL(env.PUBLIC_ORIGIN || 'https://141-145-215-202.nip.io').origin;
    const streams = files.map((f,index)=>({
      name:'AllDebrid',title:f.n,url:origin+'/ad/'+secret+'/play/'+id+'/'+index,
      behaviorHints:{filename:f.n,notWebReady:true}
    }));
    return [200,{streams}];
  }
  const {magnets:rows} = await api(key,'v4.1/magnet/status',{status:'ready'});
  if (item) {
    const m = rows.find(m=>String(m.id)===item[2]);
    return m ? [200,{meta:await card(m,env)}] : missing;
  }
  const skip = Number(list[1] || 0);
  const page = rows.sort((a,b)=>b.id-a.id).slice(skip,skip+24);
  const metas = [];
  for (let i=0;i<page.length;i+=6) metas.push(...await Promise.all(page.slice(i,i+6).map(m=>card(m,env))));
  return [200,{metas}];
}
