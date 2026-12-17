// Vercel serverless proxy. Restricts outbound requests to Osirion's public API.
const ALLOWED = [
  /^\/v1\/version$/, /^\/v1\/lightswitch$/, /^\/v1\/maps$/, /^\/v1\/tournaments$/,
  /^\/v1\/weapons$/, /^\/v1\/news$/, /^\/v1\/ranked\/modes$/,
  /^\/v1\/ranked\/account-ranks$/, /^\/v1\/accounts\/lookup-by-display-name$/,
  /^\/v1\/stats\/account$/
];
const BASE = 'https://fnapi.osirion.gg';
const cache = new Map();
module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'GET') return res.status(405).json({error:'Method not allowed'});
  const path = String(req.query.path || '');
  if (!ALLOWED.some(re => re.test(path))) return res.status(400).json({error:'Endpoint not allowed'});
  const params = new URLSearchParams();
  for (const [k,v] of Object.entries(req.query)) if (k !== 'path' && typeof v === 'string') params.set(k,v);
  const url = BASE + path + (params.toString() ? '?' + params.toString() : '');
  const key = url, now = Date.now(), hit = cache.get(key);
  if (hit && now - hit.at < 30000) { res.setHeader('X-FORTIQ-Cache','HIT'); return res.status(200).json(hit.data); }
  try {
    const upstream = await fetch(url, {headers:{'Accept':'application/json'}});
    const data = await upstream.json();
    res.setHeader('Cache-Control','s-maxage=30, stale-while-revalidate=60');
    res.setHeader('X-FORTIQ-Source','Osirion Fortnite API');
    if (!upstream.ok) return res.status(upstream.status).json(data);
    cache.set(key,{at:now,data});
    return res.status(200).json(data);
  } catch (e) {
    return res.status(502).json({error:'Upstream Fortnite data provider unavailable',message:e.message});
  }
};
