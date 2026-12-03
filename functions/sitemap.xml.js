import {readJSON,KEY_INDEX,xml} from "./_shared.js";

export async function onRequestGet({env,request}) {
  const idx = await readJSON(env, KEY_INDEX, {ids:[]});
  const origin = new URL(request.url).origin;
  const urls = [];
  for (const id of (idx.ids || [])) {
    const batch = await readJSON(env, `batches/${id}.json`);
    if (!batch || !Array.isArray(batch.items) || batch.items.length === 0) continue;
    const loc = `${origin}/feed/${encodeURIComponent(batch.id)}.html`;
    const lastmod = batch.updatedAt || batch.createdAt;
    urls.push(`<url><loc>${xml(loc)}</loc>${lastmod ? `<lastmod>${new Date(lastmod).toISOString().slice(0,10)}</lastmod>` : ""}</url>`);
  }
  const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join("")}</urlset>`;
  return new Response(body, {headers:{
    "Content-Type":"application/xml; charset=utf-8",
    "Cache-Control":"public, max-age=300"
  }});
}
