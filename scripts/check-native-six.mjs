import {performance} from 'node:perf_hooks';
import {firstRows} from './first-screen.mjs';
const root='https://141-145-215-202.nip.io';
const month=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Brussels',year:'numeric',month:'2-digit'}).format(new Date());
async function read(path){
  const res=await fetch(root+path,{redirect:'error',signal:AbortSignal.timeout(30000)});
  if(!res.ok)throw Error('HTTP '+res.status);
  if(path.includes('/catalog/') && res.headers.get('x-nuvio-art')!=='tmdb-direct-v1')throw Error('native contract missing');
  return res.json();
}
console.log('revision',(await read('/_oracle/health')).gitSha);
for(const region of ['movies','series-v2','fr','us','tr','global','series']){
  try {
    const {catalogs}=await read('/'+region+'/manifest.json');
    const [path]=firstRows(region,catalogs,month,0);
    if(!path)throw Error('No monthly row');
    const t=performance.now();
    const {metas}=await read(path);
    const start=performance.now();
    const tasks=metas.slice(0,6).map(async m=>{
      if(!m.poster)return 'missing';
      const art=new URL(m.poster);
      const fitted=art.origin===root && art.pathname==='/images/original.jpg' && art.searchParams.get('role')==='shield16x9';
      if(!fitted && !/^https:\/\/image\.tmdb\.org\/t\/p\/w780\/[a-zA-Z0-9_-]+\.(jpg|jpeg|png|webp)$/.test(m.poster)
         || m.background!==m.poster || m.landscapePoster!==undefined || m.banner!==m.poster || (m.logo && new URL(m.logo).origin!=='https://image.tmdb.org')) throw Error('wrong artwork');
      const r=await fetch(m.poster,{redirect:'error',signal:AbortSignal.timeout(15000)});
      if(!r.ok||!r.headers.get('content-type')?.startsWith('image/')||!(await r.arrayBuffer()).byteLength) throw Error('image HTTP '+r.status);
      return 'ok';
    });
    const results=await Promise.allSettled(tasks);
    const end=performance.now();
    const count=results.filter(r=>r.value==='ok').length;
    console.log(JSON.stringify({region,path,count,
      shortLabels:metas.slice(0,6).filter(m=>m.releaseInfo && m.releaseInfo.length<=28 && !m.name?.includes('\n')).length,
      fullInfo:metas.slice(0,6).filter(m=>/^(Film|Série)  •  /.test(m.description)).length,
      sample:metas[0] ? [metas[0].name,metas[0].releaseInfo,metas[0].description?.split("\n")[0]] : null,missing:results.filter(r=>r.value==='missing').length,
      errors:results.filter(r=>r.status==='rejected').map(r=>r.reason.message),catalogMs:Math.round(start-t),
      sixMs:Math.round(end-start),totalMs:Math.round(end-t),pass:count===6 && end-start<500}));
    if(results.some(r=>r.status==='rejected'))process.exitCode=1;
  }catch(e){console.error(region,e.message);process.exitCode=1;}
}
