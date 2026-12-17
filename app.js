/* FORTIQ frontend fixes: explicit API response extraction, safe rendering,
   readable player statistics, map-mode endpoint, deduplicated POIs, and event status. */
const API = '/api/fortnite?path=';
const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const cache = new Map();
let eventsData = [];
let weaponsData = [];
let newsData = [];

function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
}
function toast(message) {
  const element = $('#toast');
  if (!element) return;
  element.textContent = message;
  element.classList.add('show');
  setTimeout(() => element.classList.remove('show'), 2400);
}
function go(page) {
  $$('.page').forEach((element) => element.classList.toggle('active', element.id === `page-${page}`));
  $$('.nav').forEach((element) => element.classList.toggle('active', element.dataset.page === page));
  const crumb = $('#crumb');
  if (crumb) crumb.textContent = page.replace(/-/g, ' ').toUpperCase();
  $('#sidebar')?.classList.remove('open');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
$$('[data-page]').forEach((button) => button.addEventListener('click', () => go(button.dataset.page)));
$$('[data-goto]').forEach((button) => button.addEventListener('click', () => go(button.dataset.goto)));
$('#menuBtn')?.addEventListener('click', () => $('#sidebar')?.classList.toggle('open'));

function valueAt(object, keys, fallback = null) {
  if (!object || typeof object !== 'object') return fallback;
  for (const key of keys) {
    const value = object[key];
    if (value !== undefined && value !== null && value !== '') return value;
  }
  return fallback;
}
function firstArray(object, keys) {
  if (Array.isArray(object)) return object;
  if (!object || typeof object !== 'object') return [];
  for (const key of keys) {
    if (Array.isArray(object[key])) return object[key];
  }
  for (const wrapper of ['data', 'result', 'response']) {
    if (object[wrapper] && typeof object[wrapper] === 'object') {
      const nested = firstArray(object[wrapper], keys);
      if (nested.length) return nested;
    }
  }
  return [];
}
function recordsFrom(data, keys) {
  return firstArray(data, keys).filter((item) => item && typeof item === 'object' && !Array.isArray(item));
}
function errorMessage(error) {
  return escapeHTML(error?.message || 'Unknown error');
}
function showError(element, error, label = 'feed') {
  if (element) element.innerHTML = `<div class="loading">Could not load the ${escapeHTML(label)}: ${errorMessage(error)}. Please refresh and try again.</div>`;
}
async function api(path, params = {}, ttl = 45000) {
  const query = new URLSearchParams(params);
  const url = API + encodeURIComponent(path) + (query.toString() ? `&${query}` : '');
  const key = `${path}?${query}`;
  const now = Date.now();
  const cached = cache.get(key);
  if (cached && now - cached.time < ttl) return cached.data;
  const response = await fetch(url, { headers: { Accept: 'application/json' } });
  const payload = await response.json().catch(() => ({ message: 'The provider returned an unreadable response.' }));
  if (!response.ok || payload?.success === false) {
    throw new Error(payload?.message || payload?.error || `Request failed (${response.status})`);
  }
  cache.set(key, { time: now, data: payload });
  return payload;
}
function formatDate(raw) {
  if (raw === null || raw === undefined || raw === '') return 'Date not supplied';
  const date = typeof raw === 'number' ? new Date(raw < 1e12 ? raw * 1000 : raw) : new Date(raw);
  if (Number.isNaN(date.getTime())) return String(raw);
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}
function parseDate(object, keys) {
  const raw = valueAt(object, keys);
  if (raw === null) return null;
  const date = typeof raw === 'number' ? new Date(raw < 1e12 ? raw * 1000 : raw) : new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
}

// Explicit wrapper keys prevent unrelated nested arrays from being mistaken for records.
const EVENT_KEYS = ['tournaments', 'events', 'items', 'results', 'eventList'];
const WEAPON_KEYS = ['weapons', 'items', 'data', 'results'];
const NEWS_KEYS = ['news', 'items', 'results', 'tabs', 'data'];
function eventName(event) {
  return valueAt(event, ['name', 'title', 'displayName', 'eventName', 'event_name', 'shortName'], 'Unnamed tournament');
}
function eventStatus(event) {
  const raw = String(valueAt(event, ['status', 'state', 'eventStatus', 'sessionStatus'], '')).toLowerCase();
  if (valueAt(event, ['isLive', 'live', 'isActive'], false) === true || /live|active|in.?progress|ongoing/.test(raw)) return 'LIVE NOW';
  const start = parseDate(event, ['startDate', 'startTime', 'beginTime', 'start', 'start_time', 'startsAt', 'opensAt']);
  const end = parseDate(event, ['endDate', 'endTime', 'finishTime', 'end', 'end_time', 'endsAt', 'closesAt']);
  const now = Date.now();
  if (start && end && start.getTime() <= now && end.getTime() >= now) return 'LIVE NOW';
  if (start && start.getTime() > now) return 'UPCOMING';
  if (end && end.getTime() < now) return 'FINISHED';
  if (/upcoming|scheduled|pending/.test(raw)) return 'UPCOMING';
  if (/complete|finished|ended/.test(raw)) return 'FINISHED';
  return 'SCHEDULE NOT CONFIRMED';
}
function eventStartLabel(event) {
  const start = valueAt(event, ['startDate', 'startTime', 'beginTime', 'date', 'start', 'start_time', 'startsAt', 'opensAt']);
  const end = valueAt(event, ['endDate', 'endTime', 'finishTime', 'end', 'end_time', 'endsAt', 'closesAt']);
  if (start && end) return `${formatDate(start)} – ${formatDate(end)}`;
  return start ? formatDate(start) : 'Dates not supplied by provider';
}
function renderEvents(target, list, home = false) {
  if (!target) return;
  if (!list.length) {
    target.innerHTML = '<div class="loading">The provider returned no tournament records. Check the official Fortnite competitive calendar for the current schedule.</div>';
    return;
  }
  const sorted = [...list].sort((a, b) => {
    const rank = { 'LIVE NOW': 0, UPCOMING: 1, 'SCHEDULE NOT CONFIRMED': 2, FINISHED: 3 };
    const statusDiff = rank[eventStatus(a)] - rank[eventStatus(b)];
    if (statusDiff) return statusDiff;
    const da = parseDate(a, ['startDate', 'startTime', 'beginTime', 'start', 'start_time', 'startsAt']);
    const db = parseDate(b, ['startDate', 'startTime', 'beginTime', 'start', 'start_time', 'startsAt']);
    return (da?.getTime() ?? Infinity) - (db?.getTime() ?? Infinity);
  }).slice(0, home ? 5 : 100);
  target.innerHTML = sorted.map((event) => {
    const name = escapeHTML(eventName(event));
    const region = escapeHTML(valueAt(event, ['region', 'regionName', 'regionCode'], 'Region not listed'));
    const mode = escapeHTML(valueAt(event, ['mode', 'playlist', 'gameMode', 'teamSize', 'teamsize'], 'Format not listed'));
    const status = eventStatus(event);
    const description = escapeHTML(valueAt(event, ['description', 'details', 'status', 'shortDescription'], 'Event information supplied by the provider.'));
    if (home) return `<div class="event-mini"><div><b>${name}</b><small>${region} · ${escapeHTML(status)} · ${escapeHTML(eventStartLabel(event))}</small></div><strong>${escapeHTML(status)}</strong></div>`;
    return `<article class="event-card"><b>${name}</b><div class="event-meta">${region} · ${mode}</div><div class="event-date">${escapeHTML(status)} · ${escapeHTML(eventStartLabel(event))}</div><div class="small-disclaimer">${description.slice(0, 180)}</div></article>`;
  }).join('');
}
function filterEvents() {
  const query = ($('#eventSearch')?.value || '').trim().toLowerCase();
  const filtered = eventsData.filter((event) => `${eventName(event)} ${JSON.stringify(event)}`.toLowerCase().includes(query));
  renderEvents($('#eventTable'), filtered);
}

function mapObject(data, mode) {
  const candidates = Array.isArray(data) ? data : firstArray(data, ['maps', 'items', 'results']);
  if (candidates.length) {
    const chosen = candidates.find((item) => String(valueAt(item, ['mode', 'gameMode', 'playlist', 'type'], '')).toLowerCase().includes(mode.toLowerCase())) || candidates[0];
    return chosen;
  }
  for (const key of ['map', 'currentMap', 'activeMap', 'br', 'battleRoyale']) {
    if (data?.[key] && typeof data[key] === 'object') return data[key];
  }
  if (data?.data && typeof data.data === 'object') return mapObject(data.data, mode);
  return data && typeof data === 'object' ? data : {};
}
function poiArray(map, root) {
  const keys = ['pois', 'pointsOfInterest', 'namedLocations', 'locations', 'poi'];
  for (const source of [map, map?.map, map?.data, root, root?.data]) {
    if (!source || typeof source !== 'object') continue;
    for (const key of keys) {
      if (Array.isArray(source[key])) return source[key];
    }
  }
  return [];
}
function normalizePois(raw) {
  const seen = new Set();
  return raw.map((poi) => {
    if (typeof poi === 'string') return { name: poi, type: 'Point of interest' };
    if (!poi || typeof poi !== 'object') return null;
    const name = valueAt(poi, ['name', 'displayName', 'poiName', 'title', 'label'], null);
    if (!name || typeof name !== 'string') return null;
    const key = name.trim().toLocaleLowerCase();
    if (seen.has(key)) return null;
    seen.add(key);
    return { name: name.trim(), type: valueAt(poi, ['type', 'category', 'region', 'description'], 'Point of interest') };
  }).filter(Boolean);
}
function mapImageUrl(map, root) {
  const candidates = [map?.mapImageUrl, map?.mapImage, map?.imageUrl, map?.image, map?.images?.map, map?.images?.full, root?.mapImageUrl, root?.mapImage, root?.imageUrl];
  for (const candidate of candidates) {
    const url = typeof candidate === 'string' ? candidate : candidate?.url || candidate?.src;
    if (typeof url === 'string' && /^https:\/\//i.test(url)) return url;
  }
  return null;
}
function renderPois(list) {
  const target = $('#poiGrid');
  if (!target) return;
  target.innerHTML = list.length
    ? list.map((poi) => `<div class="poi"><b>${escapeHTML(poi.name)}</b><small>${escapeHTML(poi.type)}</small></div>`).join('')
    : '<div class="loading">No POI list was included in this map response.</div>';
}
function renderMap(data, mode = '') {
  const map = mapObject(data, mode || 'br');
  const name = valueAt(map, ['name', 'mapName', 'displayName', 'title', 'mode'], 'Fortnite island map');
  const version = valueAt(map, ['version', 'mapVersion', 'build', 'currentVersion'], 'Not supplied');
  const pois = normalizePois(poiArray(map, data));
  const image = mapImageUrl(map, data);
  const summary = $('#mapSummary');
  if (summary) summary.innerHTML = `<div class="map-big">${escapeHTML(name)}</div><p>Mode: ${escapeHTML(mode || valueAt(map, ['mode', 'gameMode'], 'Default'))} · Version: ${escapeHTML(version)} · ${pois.length} unique POIs</p>`;
  const info = $('#mapInfo');
  if (info) info.innerHTML = [
    ['MAP', name], ['MODE', valueAt(map, ['mode', 'gameMode', 'playlist'], mode || 'Default')],
    ['VERSION', version], ['UNIQUE POIS', pois.length]
  ].map(([label, value]) => `<div><b>${escapeHTML(value)}</b>${escapeHTML(label)}</div>`).join('');
  const visual = $('#mapVisual');
  if (visual) {
    visual.innerHTML = image
      ? `<img src="${escapeHTML(image)}" alt="${escapeHTML(name)}" style="width:100%;height:100%;max-height:620px;object-fit:contain" loading="lazy">`
      : '<div class="map-placeholder"><div class="map-cross">⌖</div><b>MAP DATA RECEIVED</b><small>The API response did not include a map image URL. Available POI data is listed below.</small></div>';
  }
  renderPois(pois);
}
async function loadMap() {
  const mode = $('#mapMode')?.value || '';
  const info = $('#mapInfo');
  if (info) info.innerHTML = '<div class="loading">Fetching the selected Fortnite map…</div>';
  try {
    // Osirion exposes the default map and mode-specific maps on different routes.
    const data = mode ? await api('/v1/maps/mode', { mode }, 15000) : await api('/v1/maps', {}, 15000);
    renderMap(data, mode);
    const updated = $('#mapUpdated');
    if (updated) updated.textContent = `Updated ${new Date().toLocaleTimeString()}`;
  } catch (error) {
    showError(info, error, 'map data');
    if ($('#mapVisual')) $('#mapVisual').innerHTML = '<div class="map-placeholder"><div class="map-cross">⌖</div><b>MAP UNAVAILABLE</b><small>The map provider did not return usable data for this mode.</small></div>';
    renderPois([]);
  }
}

function metricLabel(key) {
  const labels = {
    wins: 'Wins', matches: 'Matches played', matchesplayed: 'Matches played', kills: 'Eliminations',
    deaths: 'Deaths', kd: 'K/D', kdratio: 'K/D', winrate: 'Win rate', minutesplayed: 'Minutes played',
    placetop1: '1st place finishes', placetop3: 'Top 3 finishes', placetop5: 'Top 5 finishes',
    placetop10: 'Top 10 finishes', placetop25: 'Top 25 finishes', score: 'Score', scorepermatch: 'Score per match'
  };
  const normalized = key.toLowerCase().replace(/[^a-z0-9]/g, '');
  return labels[normalized] || key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]/g, ' ').replace(/^./, (c) => c.toUpperCase());
}
const OMIT_STAT_KEYS = new Set(['accountid', 'id', 'success', 'message', 'error', 'displayname', 'accountdetails', 'platform', 'updatedat', 'createdat', 'seasonid', 'key']);
function collectMetrics(object, prefix = '', output = [], depth = 0) {
  if (depth > 4 || object === null || object === undefined) return output;
  if (typeof object !== 'object') return output;
  for (const [key, value] of Object.entries(object)) {
    if (OMIT_STAT_KEYS.has(key.toLowerCase())) continue;
    const label = prefix ? `${prefix} · ${metricLabel(key)}` : metricLabel(key);
    if (typeof value === 'number' || typeof value === 'boolean' || (typeof value === 'string' && value.trim() !== '' && value.length < 40 && !/^https?:\/\//i.test(value))) {
      output.push({ label, value: typeof value === 'boolean' ? (value ? 'Yes' : 'No') : value });
    } else if (Array.isArray(value)) {
      value.forEach((item, index) => {
        if (item && typeof item === 'object') collectMetrics(item, `${label} ${index + 1}`, output, depth + 1);
      });
    } else if (value && typeof value === 'object') {
      collectMetrics(value, label, output, depth + 1);
    }
    if (output.length >= 36) return output;
  }
  return output;
}
function renderStats(target, response) {
  if (!target) return;
  const root = response?.data ?? response?.stats ?? response?.accountStats ?? response;
  const metrics = collectMetrics(root).filter((metric) => !/^(true|false|null|undefined)$/i.test(String(metric.value)));
  if (!metrics.length) {
    target.innerHTML = '<div class="loading">The account was found, but the provider did not return readable public statistics. This can happen when stats are private or unavailable. No guessed values are shown.</div>';
    return;
  }
  target.innerHTML = `<div class="player-stat-grid">${metrics.slice(0, 24).map((metric) => `<div class="player-stat"><b>${escapeHTML(metric.value)}</b><small>${escapeHTML(metric.label)}</small></div>`).join('')}</div>`;
}
async function lookupPlayer() {
  const name = $('#playerName')?.value.trim() || '';
  const platform = $('#playerPlatform')?.value || 'epic';
  const out = $('#playerResult');
  if (!name) return toast('Enter a display name');
  if (!out) return;
  out.innerHTML = '<div class="loading">Looking up the Fortnite account…</div>';
  try {
    const account = await api('/v1/accounts/lookup-by-display-name', { displayName: name, platform }, 10000);
    const accountRecord = account?.accounts?.[0] || account;
    const accountId = valueAt(account, ['accountId'], valueAt(accountRecord, ['accountId'], null));
    if (!accountId) throw new Error('The provider did not return an account ID for that display name.');
    out.innerHTML = `<div class="player-card-head"><div class="player-avatar">${escapeHTML(name.charAt(0).toUpperCase())}</div><div><h2>${escapeHTML(name)}</h2><small>Account found · ${escapeHTML(platform.toUpperCase())}</small></div></div><div class="small-disclaimer">Epic account ID: ${escapeHTML(accountId)}</div><div id="playerStats"><div class="loading">Fetching available public statistics…</div></div><p class="small-disclaimer">Stats are provider-reported account statistics, not live match telemetry.</p>`;
    try {
      const stats = await api('/v1/stats/account', { accountId }, 15000);
      renderStats($('#playerStats'), stats);
    } catch (statsError) {
      showError($('#playerStats'), statsError, 'player statistics');
    }
  } catch (error) {
    showError(out, error, 'player lookup');
  }
}

async function loadTournaments() {
  const target = $('#eventTable');
  if (target) target.innerHTML = '<div class="loading">Fetching tournaments…</div>';
  try {
    const response = await api('/v1/tournaments', {}, 20000);
    eventsData = recordsFrom(response, EVENT_KEYS);
    filterEvents();
    renderEvents($('#homeEvents'), eventsData, true);
    if ($('#eventTotal')) $('#eventTotal').textContent = String(eventsData.length);
  } catch (error) {
    showError(target, error, 'tournament feed');
    showError($('#homeEvents'), error, 'tournament feed');
    if ($('#eventTotal')) $('#eventTotal').textContent = '—';
  }
}
async function rankLookup() {
  const name = $('#rankName')?.value.trim() || '';
  const target = $('#rankResult');
  if (!name) return toast('Enter a player name');
  if (!target) return;
  target.textContent = 'Looking up account rank…';
  try {
    const account = await api('/v1/accounts/lookup-by-display-name', { displayName: name, platform: 'epic' }, 10000);
    const id = valueAt(account, ['accountId'], valueAt(account?.accounts?.[0], ['accountId'], null));
    if (!id) throw new Error('No account ID was returned.');
    const rank = await api('/v1/ranked/account-ranks', { accountId: id }, 15000);
    renderStats(target, rank);
  } catch (error) {
    showError(target, error, 'rank data');
  }
}

function renderWeapons() {
  const query = ($('#weaponSearch')?.value || '').toLowerCase();
  const list = weaponsData.filter((item) => JSON.stringify(item).toLowerCase().includes(query));
  if ($('#weaponCountLabel')) $('#weaponCountLabel').textContent = `${list.length} matching records · provider catalogue`;
  const target = $('#weaponGrid');
  if (!target) return;
  target.innerHTML = list.length ? list.slice(0, 150).map((item) => `<div class="weapon"><div class="rarity">${escapeHTML(valueAt(item, ['rarity', 'tier', 'quality'], 'ITEM'))}</div><b>${escapeHTML(valueAt(item, ['name', 'displayName', 'title'], 'Unnamed item'))}</b><small>${escapeHTML(valueAt(item, ['type', 'category', 'weaponType'], 'Catalogue item'))}</small></div>`).join('') : '<div class="loading">No matching records returned.</div>';
}
async function loadWeapons() {
  try {
    weaponsData = recordsFrom(await api('/v1/weapons'), WEAPON_KEYS);
    renderWeapons();
  } catch (error) { showError($('#weaponGrid'), error, 'catalogue'); }
}
function renderNews() {
  const target = $('#newsGrid');
  if (!target) return;
  target.innerHTML = newsData.length ? newsData.map((item) => {
    const image = valueAt(item, ['image', 'imageUrl', 'tileImage'], null);
    const safeImage = typeof image === 'string' && /^https:\/\//i.test(image) ? `<img src="${escapeHTML(image)}" alt="" loading="lazy">` : '';
    return `<article class="news-card">${safeImage}<div><small>${escapeHTML(valueAt(item, ['mode', 'feed', 'type'], 'FORTNITE NEWS'))}</small><b>${escapeHTML(valueAt(item, ['title', 'headline', 'tabTitle', 'name'], 'Game update'))}</b><p>${escapeHTML(String(valueAt(item, ['body', 'message', 'description'], '')).slice(0, 300))}</p></div></article>`;
  }).join('') : '<div class="loading">No news records returned by the provider.</div>';
}
async function loadNews() {
  const mode = $('#newsMode')?.value || '';
  try {
    const response = await api('/v1/news', mode ? { mode } : {}, 20000);
    newsData = recordsFrom(response, NEWS_KEYS);
    renderNews();
    if ($('#homeNews')) $('#homeNews').innerHTML = newsData.slice(0, 3).map((item) => `<div class="news-mini"><div><b>${escapeHTML(valueAt(item, ['title', 'headline', 'tabTitle', 'name'], 'Fortnite update'))}</b><small>${escapeHTML(String(valueAt(item, ['body', 'message', 'description'], 'Official news item')).slice(0, 100))}</small></div></div>`).join('') || '<div class="loading">No news records returned.</div>';
  } catch (error) {
    showError($('#newsGrid'), error, 'news feed');
    showError($('#homeNews'), error, 'news feed');
  }
}
async function loadRankModes() {
  try {
    const modes = recordsFrom(await api('/v1/ranked/modes'), ['modes', 'items', 'results']);
    const target = $('#rankedModes');
    if (!target) return;
    target.innerHTML = modes.length ? modes.map((item) => `<div class="data-row"><b>${escapeHTML(valueAt(item, ['name', 'displayName', 'mode', 'id'], 'Ranked mode'))}</b><small class="small-disclaimer">${escapeHTML(valueAt(item, ['description', 'platform', 'type'], 'Ranked playlist'))}</small></div>`).join('') : '<div class="loading">No ranked modes returned.</div>';
  } catch (error) { showError($('#rankedModes'), error, 'ranked modes'); }
}
async function loadOverview() {
  const requests = await Promise.allSettled([
    api('/v1/version'), api('/v1/lightswitch'), api('/v1/maps'), api('/v1/weapons'), api('/v1/news')
  ]);
  const [version, status, map, weapons, news] = requests;
  if (version.status === 'fulfilled') {
    const data = version.value;
    if ($('#gameVersion')) $('#gameVersion').textContent = valueAt(data, ['cleanBuild', 'version', 'gameVersion'], 'Unavailable');
    if ($('#versionSub')) $('#versionSub').textContent = valueAt(data, ['publishedAt', 'datasetBuild'], 'Provider build data');
  } else if ($('#gameVersion')) $('#gameVersion').textContent = 'Unavailable';
  if (status.status === 'fulfilled') {
    const data = status.value;
    if ($('#serviceStatus')) $('#serviceStatus').textContent = String(valueAt(data, ['status', 'message', 'up'], 'Unknown')).toUpperCase();
    if ($('#serviceSub')) $('#serviceSub').textContent = valueAt(data, ['checkedAt', 'changedAt'], 'Provider status');
  } else if ($('#serviceStatus')) $('#serviceStatus').textContent = 'UNKNOWN';
  if (map.status === 'fulfilled') renderMap(map.value, '');
  else if ($('#mapSummary')) showError($('#mapSummary'), map.reason, 'map summary');
  if (weapons.status === 'fulfilled') {
    weaponsData = recordsFrom(weapons.value, WEAPON_KEYS);
    if ($('#weaponTotal')) $('#weaponTotal').textContent = String(weaponsData.length);
    renderWeapons();
  } else if ($('#weaponTotal')) $('#weaponTotal').textContent = '—';
  if (news.status === 'fulfilled') {
    newsData = recordsFrom(news.value, NEWS_KEYS);
    if ($('#homeNews')) $('#homeNews').innerHTML = newsData.slice(0, 3).map((item) => `<div class="news-mini"><div><b>${escapeHTML(valueAt(item, ['title', 'headline', 'tabTitle', 'name'], 'Fortnite update'))}</b><small>${escapeHTML(String(valueAt(item, ['body', 'message', 'description'], 'Official news item')).slice(0, 100))}</small></div></div>`).join('') || '<div class="loading">No news records returned.</div>';
  } else if ($('#homeNews')) showError($('#homeNews'), news.reason, 'news feed');
  if ($('#apiStatus')) $('#apiStatus').textContent = requests.some((item) => item.status === 'rejected') ? 'PARTIAL' : 'ONLINE';
  if ($('#updatedAt')) $('#updatedAt').textContent = `Updated ${new Date().toLocaleTimeString()}`;
}
async function loadStatusDetail() {
  try {
    const status = await api('/v1/lightswitch');
    const items = Array.isArray(status) ? status : (status.services || status.statuses || [status]);
    const target = $('#statusDetails');
    if (target) target.innerHTML = items.slice(0, 7).map((item) => `<div class="status-row"><span>${escapeHTML(valueAt(item, ['name', 'service', 'id'], 'Fortnite'))}</span><span>${escapeHTML(valueAt(item, ['status', 'state', 'message'], 'Unknown'))}</span></div>`).join('');
  } catch (error) { showError($('#statusDetails'), error, 'service status'); }
}

$('#loadMap')?.addEventListener('click', loadMap);
$('#mapMode')?.addEventListener('change', loadMap);
$('#loadEvents')?.addEventListener('click', loadTournaments);
$('#eventSearch')?.addEventListener('input', filterEvents);
$('#lookupPlayer')?.addEventListener('click', lookupPlayer);
$('#playerName')?.addEventListener('keydown', (event) => { if (event.key === 'Enter') lookupPlayer(); });
$('#rankLookup')?.addEventListener('click', rankLookup);
$('#loadWeapons')?.addEventListener('click', loadWeapons);
$('#weaponSearch')?.addEventListener('input', renderWeapons);
$('#loadNews')?.addEventListener('click', loadNews);
$('#refreshAll')?.addEventListener('click', async () => {
  cache.clear();
  toast('Refreshing provider data…');
  await Promise.allSettled([loadOverview(), loadStatusDetail(), loadRankModes(), loadTournaments(), loadWeapons(), loadNews(), loadMap()]);
});

loadOverview();
loadStatusDetail();
loadRankModes();
loadTournaments();
loadWeapons();
loadNews();
