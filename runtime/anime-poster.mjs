// AniList-only series have no IMDb/TMDB mapping. Preserve their existing
// Global card byte for byte instead of attempting a fuzzy title lookup.
const cards = new Map();
const validID = /^anilist:[1-9]\d{0,9}$/;
export function rememberAnime(origin, metas) {
  for (const item of Array.isArray(metas) ? metas : []) {
    if (item?.type !== 'series' || !validID.test(item.id)) continue;
    let url;
    try { url = new URL(item.poster, origin); } catch { continue; }
    if (url.origin !== origin || url.pathname !== '/global/desktop-content-card.jpg' ||
        url.href.length > 8192 || url.username || url.password) continue;
    const key = origin + '/' + item.id;
    cards.delete(key);
    cards.set(key, { url:url.href, until:Date.now()+900000 });
    if (cards.size > 1024) cards.delete(cards.keys().next().value);
  }
}

export async function animePoster(origin, id, read) {
  if (!validID.test(id)) return null;
  const entry = cards.get(origin + '/' + id);
  if (!entry || entry.until < Date.now()) return null;
  const image = await read(new Request(entry.url));
  if (!image.ok || !/^image\/(jpeg|jpg)\b/i.test(image.headers.get('content-type')||'')) {
    await image.body?.cancel();
    return null;
  }
  const bytes = Buffer.from(await image.arrayBuffer());
  if (!bytes.length || bytes.length > 3750000) return null;
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" viewBox="0 0 1600 900"><image width="1600" height="900" href="data:image/jpeg;base64,'+bytes.toString('base64')+'"/></svg>';
  return new Response(svg,{headers:{'Content-Type':'image/svg+xml; charset=utf-8',
    'Cache-Control':'public, max-age=300','Access-Control-Allow-Origin':'*',
    'Content-Security-Policy':"default-src 'none'; img-src data:",'X-Content-Type-Options':'nosniff'}});
}
