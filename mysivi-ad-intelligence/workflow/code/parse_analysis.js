// NODE: Parse Analysis
// Merges Gemini's structured answer back onto the creative it belongs to. Never throws,
// so one bad ad cannot stop the loop.
let base = {};
try { base = $('Prepare Gemini Request').item.json; } catch (e) { base = {}; }
const { geminiBody, ...creative } = base;

let analysis = null;
let analysisError = null;
try {
  const text = ($json.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('');
  if (!text) throw new Error($json.error?.message || $json.message || 'empty Gemini response');
  analysis = JSON.parse(text);
} catch (e) {
  analysisError = e.message;
}
return [{ json: { ...creative, analysis, analysisError } }];
