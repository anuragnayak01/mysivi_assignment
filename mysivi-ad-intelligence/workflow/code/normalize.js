// NODE: Normalize + Cluster + Evidence Score
// 1) normalise raw Apify items (tolerant to key-name drift between actors)
// 2) collapse ads that reuse the same media into "creative families"
// 3) compute a deterministic market-evidence score (no LLM involved)
const cfg = $('Config').first().json;
const raw = $input.all().map(i => i.json).filter(r => r && !r.error);
if (!raw.length) throw new Error('Apify returned no ads. Check the actor input / Ad Library URL / Apify credit.');
const nowSec = Date.now() / 1000;

const first = (o, keys) => { for (const k of keys) { const v = o && o[k]; if (v !== undefined && v !== null && v !== '') return v; } return undefined; };
const toSec = (v) => {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  if (!Number.isNaN(n)) return n > 1e12 ? n / 1000 : n;
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : t / 1000;
};
const pathKey = (u) => { try { return new URL(u).pathname; } catch (e) { return String(u).split('?')[0]; } };
const hash = (s) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };

const ads = raw.map((r, idx) => {
  const snap = r.snapshot || {};
  const card = (snap.cards || [])[0] || {};
  const vid = (snap.videos || [])[0] || {};
  const img = (snap.images || [])[0] || {};
  const videoUrl = first(vid, ['video_hd_url', 'videoHdUrl', 'video_sd_url', 'videoSdUrl'])
    || first(card, ['video_hd_url', 'video_sd_url']) || null;
  const imageUrl = first(img, ['original_image_url', 'resized_image_url'])
    || first(card, ['original_image_url', 'resized_image_url'])
    || first(vid, ['video_preview_image_url']) || null;
  const bodyRaw = snap.body;
  const body = (bodyRaw && typeof bodyRaw === 'object' ? bodyRaw.text : bodyRaw) || card.body || '';

  const start = toSec(first(r, ['startDate', 'start_date']));
  const end = toSec(first(r, ['endDate', 'end_date']));
  const activeFlag = first(r, ['isActive', 'is_active']);
  const isActive = activeFlag === undefined ? !end : (activeFlag === true || activeFlag === 'true');
  let days = start ? (((isActive || !end) ? nowSec : end) - start) / 86400 : null;
  const tat = Number(first(r, ['totalActiveTime', 'total_active_time']));
  if ((days === null || days < 0) && tat) days = tat / 86400;

  const adId = String(first(r, ['adArchiveID', 'adArchiveId', 'ad_archive_id', 'adId']) ?? ('ad_' + idx));
  return {
    adId,
    rank: idx + 1, // scrape order = Ad Library order (your link sorts by total impressions)
    pageName: first(r, ['pageName', 'page_name']) || snap.page_name || '',
    isActive,
    startDate: start ? new Date(start * 1000).toISOString().slice(0, 10) : null,
    daysActive: days === null ? 0 : Math.max(0, Math.round(days * 10) / 10),
    versions: Number(first(r, ['collationCount', 'collation_count'])) || 1,
    displayFormat: snap.display_format || snap.displayFormat || (videoUrl ? 'VIDEO' : imageUrl ? 'IMAGE' : 'TEXT'),
    headline: snap.title || card.title || '',
    body,
    ctaButton: snap.cta_text || card.cta_text || '',
    landingUrl: snap.link_url || card.link_url || '',
    videoUrl,
    imageUrl,
    libraryUrl: 'https://www.facebook.com/ads/library/?id=' + adId,
  };
});

// ---- creative families: same media file => same creative, whatever the caption says
const famKey = (a) => a.videoUrl ? 'v:' + pathKey(a.videoUrl)
  : a.imageUrl ? 'i:' + pathKey(a.imageUrl)
  : 't:' + hash((a.body || '') + '|' + (a.headline || ''));
const fam = new Map();
for (const a of ads) { const k = famKey(a); if (!fam.has(k)) fam.set(k, []); fam.get(k).push(a); }

const clusters = [...fam.values()].map(m => {
  const rep = m.slice().sort((x, y) => y.daysActive - x.daysActive)[0];
  return {
    rep,
    familySize: m.length,
    versions: Math.max(m.length, ...m.map(x => x.versions)),
    bestRank: Math.min(...m.map(x => x.rank)),
    maxDays: Math.max(...m.map(x => x.daysActive)),
    anyActive: m.some(x => x.isActive),
    memberAdIds: m.map(x => x.adId),
  };
});

// ---- market-evidence score (documented in the report; weights are config-free on purpose)
const nAds = ads.length;
const maxDays = Math.max(1, ...clusters.map(c => c.maxDays));
const maxVersions = Math.max(1, ...clusters.map(c => c.versions));
const W = { longevity: 0.45, rank: 0.25, versions: 0.20, active: 0.10 };
if (cfg.useRankSignal === false) W.rank = 0;
const sumW = Object.values(W).reduce((a, b) => a + b, 0);

const scored = clusters.map(c => {
  const sig = {
    longevity: c.maxDays / maxDays,
    rank: nAds > 1 ? 1 - (c.bestRank - 1) / (nAds - 1) : 1,
    versions: Math.log2(1 + c.versions) / Math.log2(1 + maxVersions),
    active: c.anyActive ? 1 : 0,
  };
  const score = (W.longevity * sig.longevity + W.rank * sig.rank + W.versions * sig.versions + W.active * sig.active) / sumW;
  return { ...c, signals: sig, evidenceScore: Math.round(score * 1000) / 1000 };
}).sort((a, b) => b.evidenceScore - a.evidenceScore || b.maxDays - a.maxDays);

const keep = scored.slice(0, Number(cfg.maxCreatives) || 8);
return keep.map((c, i) => ({
  json: {
    creativeId: 'C' + (i + 1),
    evidenceRank: i + 1,
    evidenceScore: c.evidenceScore,
    signals: Object.fromEntries(Object.entries(c.signals).map(([k, v]) => [k, Math.round(v * 1000) / 1000])),
    weights: W,
    familySize: c.familySize,
    versions: c.versions,
    bestImpressionRank: c.bestRank,
    daysActive: c.maxDays,
    isActive: c.anyActive,
    memberAdIds: c.memberAdIds,
    totalAdsScraped: nAds,
    uniqueCreatives: clusters.length,
    ...c.rep,
  },
}));
