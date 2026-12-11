// NODE: Prepare Gemini Request
// Downloads the ad video (if any) and builds a schema-constrained generateContent body.
const c = $json;
const E = (vals) => ({ type: 'STRING', enum: vals });
const schema = {
  type: 'OBJECT',
  properties: {
    hook_text: { type: 'STRING' },
    hook_type: E(['question', 'bold_claim', 'problem_agitation', 'social_proof', 'curiosity_gap', 'demo', 'offer', 'other']),
    body_summary: { type: 'STRING' },
    key_claim: { type: 'STRING' },
    proof_element: E(['none', 'testimonial', 'live_demo', 'statistic', 'authority', 'other']),
    cta_text: { type: 'STRING' },
    cta_type: E(['download_app', 'learn_more', 'sign_up', 'buy_or_subscribe', 'free_trial', 'offer_urgency', 'none', 'other']),
    cta_placement: E(['first_half', 'end', 'throughout', 'none']),
    visual_format: E(['talking_head', 'ugc_selfie', 'screen_recording', 'animation', 'text_on_screen', 'mixed', 'other']),
    language: { type: 'STRING' },
    confidence: E(['high', 'medium', 'low']),
  },
  required: ['hook_text', 'hook_type', 'body_summary', 'key_claim', 'proof_element', 'cta_text', 'cta_type', 'cta_placement', 'visual_format', 'language', 'confidence'],
};

let mode = 'text_only';
const parts = [];
const MAX_BYTES = 18 * 1024 * 1024; // keep inline request comfortably small
if (c.videoUrl) {
  try {
    const buf = await this.helpers.httpRequest({
      method: 'GET',
      url: c.videoUrl,
      encoding: 'arraybuffer',
      returnFullResponse: false,
      timeout: 60000,
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36' },
    });
    const b = Buffer.from(buf);
    if (b.length <= MAX_BYTES) {
      parts.push({ inline_data: { mime_type: 'video/mp4', data: b.toString('base64') } });
      mode = 'video';
    } else {
      mode = 'text_only (video too large: ' + Math.round(b.length / 1048576) + ' MB)';
    }
  } catch (e) {
    mode = 'text_only (video download failed)';
  }
}

const videoLine = mode === 'video'
  ? 'The ad video is attached. WATCH and LISTEN to it. Base hook, body and CTA on what is spoken and shown in the video, not only on the caption.'
  : 'No video could be attached (' + mode + '). Use the text only and set confidence to "low".';

const prompt = [
  'You are doing a competitive teardown of ONE Facebook/Instagram ad creative.',
  'Ad Library copy (may be truncated, and may be shared by several different videos, so do not rely on it alone):',
  'Headline: ' + (c.headline || '(none)'),
  'Primary text: ' + (c.body || '(none)'),
  'Button: ' + (c.ctaButton || '(none)'),
  'Landing page: ' + (c.landingUrl || '(none)'),
  videoLine,
  '',
  'Definitions:',
  '- hook = the first ~3 seconds: the spoken line plus on-screen text/visual meant to stop the scroll. Quote it verbatim.',
  '- body = the middle: the claim, demo or proof that builds the case.',
  '- cta = the closing ask, as spoken/shown in the video AND the button label. Quote verbatim.',
  'Rules: quote in the ad\'s own language; invent nothing; use "none" where something is absent.',
].join('\n');
parts.push({ text: prompt });

return [{
  json: {
    ...c,
    analysisMode: mode,
    geminiBody: {
      contents: [{ parts }],
      generationConfig: { temperature: 0.2, responseMimeType: 'application/json', responseSchema: schema },
    },
  },
}];
