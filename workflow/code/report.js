// NODE: Reconcile + Build Report
// Winner = highest market-evidence score. Craft ranking only breaks near-ties and flags disagreement.
const prev = $('Build Craft Request').first().json;
const cfg = $('Config').first().json;
const creatives = prev.creatives || [];
if (!creatives.length) throw new Error('No creatives to report.');

let craft = null;
try {
  const text = ($json.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('');
  craft = JSON.parse(text);
} catch (e) { craft = null; }
const craftRank = {};
const craftReason = {};
((craft && craft.craft_ranking) || []).forEach(r => { craftRank[r.creative_id] = r.craft_rank; craftReason[r.creative_id] = r.reason; });
const haveCraft = Object.keys(craftRank).length >= 2;
const craftLeader = haveCraft ? Object.keys(craftRank).find(k => craftRank[k] === 1) : null;

const ranked = creatives.slice().sort((a, b) => a.evidenceRank - b.evidenceRank);
const top = ranked[0];
const second = ranked[1];
const margin = second ? top.evidenceScore - second.evidenceScore : 1;

let winner = top;
let rule = 'Highest market-evidence score.';
if (second && haveCraft && margin < 0.05 && craftRank[second.creativeId] === 1 && craftRank[top.creativeId] > 1) {
  winner = second;
  rule = 'Evidence scores were within ' + margin.toFixed(3) + ' of each other, so the craft ranking broke the tie.';
}
const agree = haveCraft ? craftLeader === winner.creativeId : null;
let confidence;
if (!haveCraft) confidence = margin >= 0.15 ? 'Medium' : 'Low';
else if (margin >= 0.15 && agree) confidence = 'High';
else if (margin >= 0.05 || agree) confidence = 'Medium';
else confidence = 'Low';

const esc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const a = (c) => c.analysis || {};
const pct = (v) => Math.round(v * 100) + '%';

const disagreement = (haveCraft && craftLeader && craftLeader !== top.creativeId)
  ? 'Market evidence favours ' + top.creativeId + ', but craft favours ' + craftLeader + '. Longevity can reflect budget, launch timing or a brand-led format rather than creative quality, so treat ' + craftLeader + ' as the one to test against ' + top.creativeId + '.'
  : (haveCraft ? 'Market evidence and craft ranking agree on the leader.' : 'Craft ranking unavailable for this run (Gemini call failed or too few analysed ads).');

const rows = ranked.map(c => `
<tr>
  <td><b>${esc(c.creativeId)}</b><br><a href="${esc(c.libraryUrl)}">view</a></td>
  <td>${esc(c.evidenceScore)}<br><small>days ${esc(c.daysActive)} · versions ${esc(c.versions)} · impr. rank ${esc(c.bestImpressionRank)}${c.isActive ? ' · active' : ''}</small></td>
  <td>${esc(a(c).hook_text)}<br><small>${esc(a(c).hook_type)}</small></td>
  <td>${esc(a(c).body_summary)}<br><small>${esc(a(c).key_claim)} · proof: ${esc(a(c).proof_element)}</small></td>
  <td>${esc(a(c).cta_text)}<br><small>${esc(a(c).cta_type)} · ${esc(a(c).cta_placement)}</small></td>
  <td>${craftRank[c.creativeId] ? '#' + craftRank[c.creativeId] : '-'}</td>
  <td><small>${esc(c.analysisMode)}${c.analysisError ? ' · ERROR: ' + esc(c.analysisError) : ''}</small></td>
</tr>`).join('');

const w = winner;
const html = `<!doctype html><html><head><meta charset="utf-8"><title>Ad Library teardown</title>
<style>
body{font:14px/1.5 -apple-system,Segoe UI,Roboto,sans-serif;max-width:1100px;margin:32px auto;padding:0 16px;color:#1a1a1a}
h1{font-size:22px;margin:0 0 4px}h2{font-size:16px;margin:28px 0 8px}
.card{border:2px solid #1877f2;border-radius:10px;padding:16px;background:#f5f9ff}
table{border-collapse:collapse;width:100%}th,td{border:1px solid #ddd;padding:6px 8px;vertical-align:top;text-align:left}th{background:#f2f2f2}
small{color:#666}.k{display:inline-block;min-width:90px;color:#666}
@media print{body{margin:8px}a{color:inherit;text-decoration:none}}
</style></head><body>
<h1>Facebook Ad Library teardown</h1>
<small>${esc(prev.creatives[0].totalAdsScraped)} ads scraped, ${esc(prev.creatives[0].uniqueCreatives)} unique creatives after de-duplication, ${creatives.length} analysed. Generated ${esc(new Date().toISOString().slice(0, 10))}.</small>
<h2>Best ad: ${esc(w.creativeId)} <small>(confidence: ${esc(confidence)})</small></h2>
<div class="card">
<div><span class="k">Hook</span>${esc(a(w).hook_text)} <small>(${esc(a(w).hook_type)})</small></div>
<div><span class="k">Body</span>${esc(a(w).body_summary)}</div>
<div><span class="k">CTA</span>${esc(a(w).cta_text)} <small>(${esc(a(w).cta_type)}, ${esc(a(w).cta_placement)})</small></div>
<div><span class="k">Why</span>Ran ${esc(w.daysActive)} days${w.isActive ? ' and is still active' : ''}, ${esc(w.versions)} version(s), best Ad Library impressions position ${esc(w.bestImpressionRank)} of ${esc(w.totalAdsScraped)} scraped. ${esc(rule)}</div>
<div><span class="k">Craft view</span>${esc(craftReason[w.creativeId] || 'n/a')}</div>
<div><span class="k">Link</span><a href="${esc(w.libraryUrl)}">${esc(w.libraryUrl)}</a></div>
</div>
<h2>Where market evidence and craft disagree</h2>
<p>${esc(disagreement)}</p>
${craft && craft.craft_takeaway ? '<p><b>Craft takeaway:</b> ' + esc(craft.craft_takeaway) + '</p>' : ''}
<h2>All analysed creatives (ranked by market evidence)</h2>
<table><tr><th>ID</th><th>Evidence score</th><th>Hook</th><th>Body</th><th>CTA</th><th>Craft rank</th><th>Mode</th></tr>${rows}</table>
<h2>Method and limits</h2>
<ul>
<li>Ads sharing the same media file are collapsed into one creative family, so a reused video is analysed once and counted as a signal.</li>
<li>Evidence score = 0.45 longevity + 0.25 Ad Library impressions position + 0.20 versions (log) + 0.10 still-active${cfg.useRankSignal === false ? ' (impressions position disabled for this run)' : ''}. Computed in code, no LLM.</li>
<li>Hook, body and CTA come from Gemini watching the video, constrained to fixed categories. Craft ranking is a separate, blind Gemini call on the top 3.</li>
<li>Ad Library exposes no spend, CTR or ROAS for commercial ads, so "best" means most likely to be a winner, not proven.</li>
</ul></body></html>`;

const bin = await this.helpers.prepareBinaryData(Buffer.from(html, 'utf8'), 'ad-library-teardown.html', 'text/html');
return [{
  json: {
    winner: { creativeId: w.creativeId, ...a(w), daysActive: w.daysActive, versions: w.versions, libraryUrl: w.libraryUrl },
    confidence,
    rule,
    craftLeader,
    disagreement,
    craftTakeaway: (craft && craft.craft_takeaway) || null,
    run: {
      adLibraryUrl: cfg.adLibraryUrl,
      geminiModel: cfg.geminiModel,
      totalAdsScraped: creatives[0].totalAdsScraped,
      uniqueCreatives: creatives[0].uniqueCreatives,
      analysed: creatives.filter(c => c.analysis).length,
      useRankSignal: cfg.useRankSignal !== false,
      date: new Date().toISOString().slice(0, 10),
    },
    creatives: ranked.map(c => ({
      creativeId: c.creativeId, evidenceRank: c.evidenceRank, evidenceScore: c.evidenceScore, signals: c.signals,
      daysActive: c.daysActive, versions: c.versions, bestImpressionRank: c.bestImpressionRank, isActive: c.isActive,
      familySize: c.familySize, libraryUrl: c.libraryUrl, analysisMode: c.analysisMode, analysisError: c.analysisError || null,
      craftRank: craftRank[c.creativeId] || null, craftReason: craftReason[c.creativeId] || null, analysis: c.analysis || null,
    })),
  },
  binary: { data: bin },
}];
