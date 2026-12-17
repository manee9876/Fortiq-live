// Vercel serverless proxy for the public Osirion Fortnite API.
// Keep the allow-list exact; map modes and tournament leaderboards are separate routes.
const ALLOWED = [
  /^\/v1\/version$/,
  /^\/v1\/lightswitch$/,
  /^\/v1\/maps$/,
  /^\/v1\/maps\/mode$/,
  /^\/v1\/tournaments$/,
  /^\/v1\/tournaments\/leaderboard$/,
  /^\/v1\/weapons$/,
  /^\/v1\/news$/,
  /^\/v1\/ranked\/modes$/,
  /^\/v1\/ranked\/account-ranks$/,
  /^\/v1\/accounts\/lookup-by-display-name$/,
  /^\/v1\/stats\/account$/
];
const BASE = 'https://fnapi.osirion.gg';
const cache = new Map();

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });

  const path = String(req.query.path || '');
  if (!ALLOWED.some((pattern) => pattern.test(path))) {
    return res.status(400).json({ error: 'Endpoint not allowed' });
  }

  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(req.query)) {
    if (key !== 'path' && typeof value === 'string') params.set(key, value);
  }
  const url = `${BASE}${path}${params.toString() ? `?${params}` : ''}`;
  const now = Date.now();
  const cached = cache.get(url);
  if (cached && now - cached.time < 20000) {
    res.setHeader('X-FORTIQ-Cache', 'HIT');
    return res.status(200).json(cached.data);
  }

  try {
    const upstream = await fetch(url, { headers: { Accept: 'application/json' } });
    const raw = await upstream.text();
    let data;
    try { data = raw ? JSON.parse(raw) : {}; }
    catch { data = { error: 'The Fortnite data provider returned a non-JSON response.' }; }
    res.setHeader('Cache-Control', 's-maxage=20, stale-while-revalidate=40');
    res.setHeader('X-FORTIQ-Source', 'Osirion Fortnite API');
    if (!upstream.ok) return res.status(upstream.status).json(data);
    cache.set(url, { time: now, data });
    return res.status(200).json(data);
  } catch (error) {
    return res.status(502).json({
      error: 'Upstream Fortnite data provider unavailable',
      message: error && error.message ? error.message : 'Network request failed'
    });
  }
};
