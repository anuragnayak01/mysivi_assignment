// NODE: Build Craft Request
// One text-only Gemini call that ranks the top-3 evidence leaders on CRAFT ONLY.
// It is deliberately NOT told how long each ad ran, so craft stays independent of market evidence.
const all = $input.all().map(i => i.json);
const byEvidence = all.slice().sort((a, b) => a.evidenceRank - b.evidenceRank);
const finalists = byEvidence.filter(c => c.analysis).slice(0, 3);

const block = (c) => {
  const a = c.analysis;
  return [
    'Creative ' + c.creativeId,
    '  hook (' + a.hook_type + '): ' + a.hook_text,
    '  body: ' + a.body_summary + ' | key claim: ' + a.key_claim + ' | proof: ' + a.proof_element,
    '  cta (' + a.cta_type + ', ' + a.cta_placement + '): ' + a.cta_text,
    '  format: ' + a.visual_format,
  ].join('\n');
};

const prompt = [
  'Rank these ad creatives by CREATIVE CRAFT ONLY, best first.',
  'Judge: does the hook stop the scroll in 3 seconds; is there one clear message; is the claim backed by proof or demo; does the CTA fit the ask.',
  'You are not given performance or run-time data. Do not guess it.',
  '',
  finalists.map(block).join('\n\n') || '(no analysed creatives)',
].join('\n');

const schema = {
  type: 'OBJECT',
  properties: {
    craft_ranking: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          creative_id: { type: 'STRING' },
          craft_rank: { type: 'INTEGER' },
          reason: { type: 'STRING' },
        },
        required: ['creative_id', 'craft_rank', 'reason'],
      },
    },
    craft_takeaway: { type: 'STRING' },
  },
  required: ['craft_ranking', 'craft_takeaway'],
};

return [{
  json: {
    creatives: all,
    finalistIds: finalists.map(f => f.creativeId),
    craftBody: {
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.2, responseMimeType: 'application/json', responseSchema: schema },
    },
  },
}];
