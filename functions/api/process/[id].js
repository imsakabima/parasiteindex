import {readJSON,writeJSON,json,makeFeed,publishHub,baseURL} from "../../_shared.js";

function extractTitle(html) {
  const lower = html.toLowerCase();
  const start = lower.indexOf("<title");
  if (start < 0) return "";
  const openEnd = lower.indexOf(">", start);
  if (openEnd < 0) return "";
  const closeStart = lower.indexOf("</title>", openEnd + 1);
  if (closeStart < 0) return "";
  return html.slice(openEnd + 1, closeStart)
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300);
}

export async function onRequestPost({request,env,params}) {
  const key = `batches/${params.id}.json`;
  const b = await readJSON(env,key);
  if (!b) return json({error:"Batch not found"},404);

  const body = await request.json().catch(() => ({}));
  const limit = Math.min(25, Math.max(1, Number(body.limit) || 25));
  const todo = (b.items || []).filter(x => !x.checkedAt).slice(0,limit);
  let processed = 0;

  for (const item of todo) {
    try {
      const r = await fetch(item.url,{
        redirect:"follow",
        headers:{
          "User-Agent":"Mozilla/5.0 (compatible; URLDiscoveryChecker/1.0)",
          "Accept":"text/html,application/xhtml+xml,*/*"
        },
        signal:AbortSignal.timeout(10000)
      });
      const finalUrl = r.url || item.url;
      const type = r.headers.get("content-type") || "";
      const robotsHeader = r.headers.get("x-robots-tag") || "";
      let title = "";
      let metaRobots = "";
      let canonical = "";

      if (type.includes("text/html")) {
        const html = (await r.text()).slice(0,500000);
        title = extractTitle(html);
        const metaMatch = html.match(/<meta[^>]+name=["']robots["'][^>]+content=["']([^"']*)/i);
        metaRobots = (metaMatch?.[1] || "").toLowerCase();
        const canonicalMatch = html.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']*)/i);
        canonical = canonicalMatch?.[1] || "";
      }

      item.title = title || item.title || finalUrl;
      item.finalUrl = finalUrl;
      item.httpStatus = r.status;
      item.contentType = type;
      item.robotsHeader = robotsHeader;
      item.metaRobots = metaRobots;
      item.canonical = canonical;
      item.checkedAt = new Date().toISOString();
      item.checkStatus = (r.status >= 200 && r.status < 300 && !/noindex/i.test(robotsHeader+" "+metaRobots)) ? "reachable" : "review";
      item.statusLabel = `HTTP ${r.status}; ${item.checkStatus}; indexability is not guaranteed`;
      processed++;
    } catch (e) {
      item.checkStatus = "unknown";
      item.statusLabel = "Fetch failed or blocked: " + String(e).slice(0,160);
      item.checkedAt = new Date().toISOString();
      processed++;
    }
  }

  const remaining = (b.items || []).filter(x => !x.checkedAt).length;
  b.status = remaining ? "processing" : "checked";
  b.updatedAt = new Date().toISOString();

  // Persist progress after every chunk. RSS generation and hub notification
  // happen only once, after the entire batch has been checked.
  await writeJSON(env,key,b);

  let finalized = false;
  if (remaining === 0 && !b.hub?.at) {
    const feed = await makeFeed(env,request,b);
    await env.DATA.put(`feeds/${b.id}.xml`,feed,{
      httpMetadata:{contentType:"application/rss+xml; charset=utf-8"}
    });
    const hub = await publishHub(baseURL(request)+"/feed/"+encodeURIComponent(b.id)+".xml");
    b.hub = {...hub,at:new Date().toISOString()};
    await writeJSON(env,key,b);
    finalized = true;
  }

  return json({
    processed,
    remaining,
    finalized,
    hub: finalized ? b.hub : null
  });
}
