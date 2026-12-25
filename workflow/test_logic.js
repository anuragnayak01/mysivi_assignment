// Offline logic test for the Code nodes. Mock data is SYNTHETIC and only used to exercise the logic.
const fs = require('fs');
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const read = (f) => fs.readFileSync(__dirname + '/code/' + f, 'utf8');
const run = (file, { nodes = {}, input = [], json = {}, helpers = {} }) => {
  const $ = (name) => {
    const items = nodes[name] || [];
    return { first: () => ({ json: items[0] }), all: () => items.map(j => ({ json: j })), item: { json: items[0] } };
  };
  const fn = new AsyncFunction('$', '$input', '$json', read(file));
  return fn.call({ helpers }, $, { all: () => input.map(j => ({ json: j })) }, json);
};
const assert = (c, m) => { if (!c) { console.error('FAIL:', m); process.exitCode = 1; } else console.log('ok  :', m); };

const day = 86400;
const now = Math.floor(Date.now() / 1000);
const ad = (id, daysAgo, video, extra = {}) => ({
  adArchiveID: id, pageName: 'TestPage', startDate: now - daysAgo * day, endDate: null, isActive: true,
  collationCount: extra.collationCount || 1,
  snapshot: { body: { text: 'shared caption' }, title: 'T' + id, cta_text: 'Install Now', link_url: 'https://x.test',
    display_format: 'VIDEO', videos: [{ video_hd_url: `https://video.fbcdn.net/v/t42/${video}.mp4?sig=${id}&exp=1` }] },
});
(async () => {
  const cfg = { maxCreatives: 8, useRankSignal: true };
  // 1) normalize: 6 ads, but ads 2 and 3 reuse the same video as ad 1 -> 4 unique creatives
  const raw = [ad('1', 90, 'vidA'), ad('2', 30, 'vidA'), ad('3', 10, 'vidA'), ad('4', 60, 'vidB'), ad('5', 5, 'vidC'), ad('6', 200, 'vidD')];
  const norm = await run('normalize.js', { nodes: { Config: [cfg] }, input: raw });
  const n = norm.map(x => x.json);
  assert(n.length === 4, 'six ads collapse into 4 creative families (got ' + n.length + ')');
  const fam = n.find(x => x.familySize === 3);
  assert(fam && fam.daysActive === 90 && fam.memberAdIds.length === 3, 'family keeps longest-running rep (90 days) and 3 members');
  assert(n[0].evidenceRank === 1 && n[0].evidenceScore >= n[1].evidenceScore, 'sorted by evidence score desc');
  assert(n.every(x => x.evidenceScore >= 0 && x.evidenceScore <= 1), 'scores within 0..1');
  assert(n[0].creativeId === 'C1', 'creative ids assigned in evidence order');
  // key-name drift: snake_case + ISO dates
  const drift = await run('normalize.js', { nodes: { Config: [cfg] }, input: [{ ad_archive_id: 'z', start_date: '2026-01-01', end_date: '2026-03-02', is_active: false, snapshot: { body: 'plain string body', images: [{ original_image_url: 'https://i.fbcdn.net/a.jpg?x=1' }] } }] });
  assert(drift[0].json.daysActive === 60 && drift[0].json.isActive === false, 'handles snake_case keys + ISO dates (60 days)');
  let threw = false; try { await run('normalize.js', { nodes: { Config: [cfg] }, input: [] }); } catch (e) { threw = true; }
  assert(threw, 'empty Apify result throws a clear error');

  // 2) prepare gemini: video path and failure path
  const okHelpers = { httpRequest: async () => Buffer.from('fakevideo') };
  const p1 = (await run('prepare_gemini.js', { json: n[0], helpers: okHelpers }))[0].json;
  assert(p1.analysisMode === 'video' && p1.geminiBody.contents[0].parts[0].inline_data.mime_type === 'video/mp4', 'video attached inline');
  assert(p1.geminiBody.generationConfig.responseSchema.required.length === 11, 'schema has 11 required fields');
  const badHelpers = { httpRequest: async () => { throw new Error('403'); } };
  const p2 = (await run('prepare_gemini.js', { json: n[0], helpers: badHelpers }))[0].json;
  assert(p2.analysisMode.startsWith('text_only') && p2.geminiBody.contents[0].parts.length === 1, 'download failure falls back to text-only');

  // 3) parse: good + bad responses
  const analysis = { hook_text: 'Stop saying "I am fine"', hook_type: 'bold_claim', body_summary: 'AI tutor demo', key_claim: 'Speak fluently fast', proof_element: 'live_demo', cta_text: 'Download now', cta_type: 'download_app', cta_placement: 'end', visual_format: 'screen_recording', language: 'en', confidence: 'high' };
  const good = await run('parse_analysis.js', { nodes: { 'Prepare Gemini Request': [p1] }, json: { candidates: [{ content: { parts: [{ text: JSON.stringify(analysis) }] } }] } });
  assert(good[0].json.analysis.hook_type === 'bold_claim' && !good[0].json.geminiBody, 'parse merges analysis and drops the request body');
  const bad = await run('parse_analysis.js', { nodes: { 'Prepare Gemini Request': [p1] }, json: { error: { message: 'quota' } } });
  assert(bad[0].json.analysis === null && bad[0].json.analysisError === 'quota', 'API error captured, does not throw');

  // 4) craft request + report
  const analysed = n.map((c, i) => ({ ...c, analysisMode: 'video', analysis: { ...analysis, hook_text: 'hook ' + c.creativeId }, analysisError: null }));
  analysed[3].analysis = null; analysed[3].analysisError = 'quota';
  const craftReq = (await run('craft_request.js', { input: analysed }))[0].json;
  assert(craftReq.finalistIds.length === 3 && !craftReq.craftBody.contents[0].parts[0].text.includes('days'), 'top-3 finalists, prompt carries no run-time data');
  const mkCraft = (order) => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ craft_ranking: order.map((id, i) => ({ creative_id: id, craft_rank: i + 1, reason: 'r' + id })), craft_takeaway: 'tk' }) }] } }] });
  const rep = async (craft) => (await run('report.js', { nodes: { 'Build Craft Request': [craftReq], Config: [cfg] }, json: craft, helpers: { prepareBinaryData: async (b, name) => ({ data: b.toString('base64'), fileName: name }) } }))[0];
  const r1 = await rep(mkCraft(['C1', 'C2', 'C3']));
  assert(r1.json.winner.creativeId === 'C1' && r1.json.confidence !== 'Low' && /agree/.test(r1.json.disagreement), 'agreement case: C1 wins');
  const r2 = await rep(mkCraft(['C3', 'C1', 'C2']));
  assert(r2.json.craftLeader === 'C3' && /favours C1, but craft favours C3/.test(r2.json.disagreement), 'disagreement flagged');
  const r3 = await rep({ error: { message: 'quota' } });
  assert(r3.json.winner.creativeId === 'C1' && /unavailable/.test(r3.json.disagreement), 'craft failure still yields a report');
  assert(r1.json.creatives.length === 4 && r1.json.run.analysed === 3 && r1.json.craftTakeaway === 'tk' && r1.json.creatives[0].analysis, 'JSON output carries run metadata + full creatives for the PDF');
  assert(Buffer.from(r1.binary.data.data, 'base64').toString().includes('Best ad: C1'), 'HTML report renders winner');
  console.log(process.exitCode ? 'SOME TESTS FAILED' : 'ALL TESTS PASSED');
})();
