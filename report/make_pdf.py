#!/usr/bin/env python3
"""Render the teardown PDF from the n8n run output.

Usage
  python report/make_pdf.py run.json --out MySivi_Ad_Teardown.pdf [--repo URL] [--font path/to/font.ttf]
  python report/make_pdf.py --template --out template.pdf     # layout preview, placeholder text only

run.json = the JSON of the LAST node ("Reconcile and Build Report") copied from n8n.
It may be the item itself or the list n8n copies ([ {...} ]) or [ {"json": {...}} ].
Needs: pip install reportlab
"""
import argparse, html, json, os, sys
import reportlab
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.graphics.shapes import Drawing, Rect, String, Polygon
from reportlab.platypus import (BaseDocTemplate, Frame, PageTemplate, Paragraph, Spacer, Table,
                                TableStyle, KeepTogether, PageBreak)

INK, MUTE, LINE = colors.HexColor('#14171f'), colors.HexColor('#5b6372'), colors.HexColor('#e4e7ee')
BRAND, SOFT, HEAD = colors.HexColor('#1f5eff'), colors.HexColor('#eef3ff'), colors.HexColor('#f2f4f9')
CONF = {'High': '#1a7f4b', 'Medium': '#b7791f', 'Low': '#c0392b'}
W, H = A4
MARGIN = 18 * mm
CW = W - 2 * MARGIN


def register_fonts(custom=None):
    d = os.path.join(os.path.dirname(reportlab.__file__), 'fonts')
    reg, bold = (custom, custom) if custom else (os.path.join(d, 'Vera.ttf'), os.path.join(d, 'VeraBd.ttf'))
    try:
        pdfmetrics.registerFont(TTFont('Body', reg))
        pdfmetrics.registerFont(TTFont('Body-Bold', bold))
        return 'Body', 'Body-Bold'
    except Exception:
        return 'Helvetica', 'Helvetica-Bold'


def styles(F, FB):
    s = lambda n, **k: ParagraphStyle(n, fontName=k.pop('fontName', F), textColor=k.pop('textColor', INK), **k)
    return {
        'title': s('title', fontName=FB, fontSize=18, leading=22, spaceAfter=3),
        'sub': s('sub', fontSize=9, leading=12, textColor=MUTE),
        'h2': s('h2', fontName=FB, fontSize=12.5, leading=16, spaceBefore=14, spaceAfter=5),
        'p': s('p', fontSize=9.3, leading=13.2, spaceAfter=4),
        'pm': s('pm', fontSize=8.4, leading=11.5, textColor=MUTE),
        'cell': s('cell', fontSize=7.6, leading=9.8),
        'cellb': s('cellb', fontName=FB, fontSize=7.6, leading=9.8),
        'th': s('th', fontName=FB, fontSize=7.2, leading=9, textColor=MUTE),
        'k': s('k', fontName=FB, fontSize=8.2, leading=12, textColor=MUTE),
        'v': s('v', fontSize=9.6, leading=13.4),
        'b': s('b', fontSize=9.2, leading=13, leftIndent=10, bulletIndent=0, spaceAfter=2.5),
    }


e = lambda x: html.escape('' if x is None else str(x))
P = lambda t, st: Paragraph(t, st)


def load(path):
    d = json.load(open(path, encoding='utf-8'))
    if isinstance(d, list):
        d = d[0]
    if 'json' in d and 'winner' not in d:
        d = d['json']
    for k in ('winner', 'creatives', 'run', 'confidence'):
        if k not in d:
            sys.exit(f"run.json is missing '{k}'. Re-import the latest workflow JSON (its last node must output run + creatives) and run again.")
    return d


def template():
    ph = lambda s: f'[{s}]'
    cs = []
    for i in range(1, 5):
        cs.append({'creativeId': f'C{i}', 'evidenceRank': i, 'evidenceScore': ph('0.xxx'), 'daysActive': ph('days'),
                   'versions': ph('n'), 'bestImpressionRank': ph('n'), 'isActive': True, 'craftRank': ph(f'#{i}'),
                   'craftReason': ph('one-line reason from Gemini'), 'analysisMode': 'video',
                   'analysis': {'hook_text': ph('verbatim hook from the first 3 seconds'), 'hook_type': ph('hook type'),
                                'body_summary': ph('what the middle of the ad says or shows'), 'key_claim': ph('main claim'),
                                'proof_element': ph('proof type'), 'cta_text': ph('verbatim closing ask'),
                                'cta_type': ph('cta type'), 'cta_placement': ph('placement')}})
    return {'confidence': 'Medium', 'rule': ph('which rule picked the winner'), 'craftLeader': 'C1',
            'disagreement': ph('one or two sentences: do market evidence and craft agree, and if not, why it may be'),
            'craftTakeaway': ph('one-line craft takeaway from Gemini'),
            'winner': {'creativeId': 'C1', **cs[0]['analysis'], 'daysActive': ph('days'), 'versions': ph('n'),
                       'libraryUrl': 'https://www.facebook.com/ads/library/?id=[id]'},
            'run': {'adLibraryUrl': '[Ad Library URL]', 'geminiModel': '[model]', 'totalAdsScraped': ph('n'),
                    'uniqueCreatives': ph('n'), 'analysed': ph('n'), 'useRankSignal': True, 'date': '[YYYY-MM-DD]'},
            'creatives': cs}


def pipeline(F, FB):
    labels = [('Apify', 'scrape ads', 0), ('De-duplicate', 'creative families', 0), ('Evidence score', 'computed in code', 0),
              ('Gemini', 'watches each video', 1), ('Gemini', 'blind craft rank', 1), ('Reconcile', 'winner + report', 0)]
    bw, gap, bh = 26 * mm, (CW - 6 * 26 * mm) / 5, 15 * mm
    d = Drawing(CW, bh + 4)
    for i, (t1, t2, ai) in enumerate(labels):
        x = i * (bw + gap)
        d.add(Rect(x, 2, bw, bh, rx=4, ry=4, strokeColor=BRAND if ai else LINE, strokeWidth=1.2 if ai else 0.8,
                   fillColor=SOFT if ai else colors.white))
        d.add(String(x + bw / 2, 2 + bh - 6.5 * mm * 0.62 - 1, t1, fontName=FB, fontSize=8, fillColor=BRAND if ai else INK, textAnchor='middle'))
        d.add(String(x + bw / 2, 2 + 3.4 * mm, t2, fontName=F, fontSize=6.6, fillColor=MUTE, textAnchor='middle'))
        if i < 5:
            ax = x + bw + 0.6 * mm
            d.add(Polygon([ax, 2 + bh / 2 + 2, ax + gap - 1.2 * mm, 2 + bh / 2, ax, 2 + bh / 2 - 2], fillColor=MUTE, strokeColor=MUTE))
    return d


def build(data, out, is_template, repo, font):
    F, FB = register_fonts(font)
    S = styles(F, FB)
    run, w = data['run'], data['winner']
    conf = data['confidence']
    cc = CONF.get(conf, '#5b6372')
    story = []

    def stamp(c, doc):
        c.saveState()
        c.setFont(F, 7.5); c.setFillColor(MUTE)
        c.drawString(MARGIN, 10 * mm, f"MySivi Ad Library teardown · run {run.get('date', '')}")
        c.drawRightString(W - MARGIN, 10 * mm, f'Page {doc.page}')
        if is_template:
            c.setFillAlpha(0.06); c.setFillColor(colors.HexColor('#c0392b')); c.setFont(FB, 46)
            c.translate(W / 2, H / 2); c.rotate(35)
            c.drawCentredString(0, 10, 'SAMPLE LAYOUT')
            c.setFont(FB, 20); c.drawCentredString(0, -22, 'placeholder text, not real results')
        c.restoreState()

    doc = BaseDocTemplate(out, pagesize=A4, leftMargin=MARGIN, rightMargin=MARGIN, topMargin=16 * mm, bottomMargin=17 * mm,
                          title='Facebook Ad Library teardown: MySivi (India)', author='')
    doc.addPageTemplates([PageTemplate(id='p', frames=[Frame(MARGIN, 17 * mm, CW, H - 33 * mm, id='f', leftPadding=0, rightPadding=0, topPadding=0, bottomPadding=0)], onPage=stamp)])

    # ---- page 1: answer
    story += [P('Facebook Ad Library teardown: MySivi (India)', S['title']),
              P(f"{e(run['totalAdsScraped'])} ads scraped · {e(run['uniqueCreatives'])} unique creatives after de-duplication · "
                f"{e(run['analysed'])} analysed by Gemini · {e(run['date'])}", S['sub']), Spacer(1, 8)]

    why = (f"Ran <b>{e(w.get('daysActive'))}</b> days, <b>{e(w.get('versions'))}</b> version(s). {e(data.get('rule'))}")
    card = Table([
        [P(f'BEST AD · {e(w["creativeId"])}', S['k']), P(f'Confidence: <font color="{cc}"><b>{e(conf)}</b></font>', ParagraphStyle('r', parent=S['k'], alignment=2))],
        [P('HOOK', S['k']), ''], [P(e(w.get('hook_text')) + f' <font color="#5b6372" size="8">({e(w.get("hook_type"))})</font>', S['v']), ''],
        [P('BODY', S['k']), ''], [P(e(w.get('body_summary')), S['v']), ''],
        [P('CTA', S['k']), ''], [P(e(w.get('cta_text')) + f' <font color="#5b6372" size="8">({e(w.get("cta_type"))}, {e(w.get("cta_placement"))})</font>', S['v']), ''],
        [P('WHY IT WON', S['k']), ''], [P(why, S['v']), ''],
    ], colWidths=[CW * 0.62, CW * 0.38 - 4 * mm])
    ts = [('BACKGROUND', (0, 0), (-1, -1), SOFT), ('LINEBEFORE', (0, 0), (0, -1), 3, BRAND),
          ('LEFTPADDING', (0, 0), (-1, -1), 10), ('RIGHTPADDING', (0, 0), (-1, -1), 10),
          ('TOPPADDING', (0, 0), (-1, -1), 1.5), ('BOTTOMPADDING', (0, 0), (-1, -1), 1.5),
          ('TOPPADDING', (0, 0), (-1, 0), 8), ('BOTTOMPADDING', (0, -1), (-1, -1), 9)]
    for r in range(1, 9):
        ts.append(('SPAN', (0, r), (1, r)))
    card.setStyle(TableStyle(ts))
    story += [card]
    if w.get('libraryUrl'):
        story += [Spacer(1, 3), P(f'<a href="{e(w["libraryUrl"])}" color="#1f5eff">{e(w["libraryUrl"])}</a>', S['pm'])]

    story += [P('Approach: survival first, craft second', S['h2']),
              P('The Ad Library shows no spend, CTR or ROAS for commercial ads, so an LLM score would only be an opinion. '
                'The one public signal that an ad works is that its advertiser keeps paying for it. That signal is measured in code; '
                'Gemini is used for what it is good at: watching the video and structuring hook, body and CTA.', S['p']),
              Spacer(1, 4), pipeline(F, FB), Spacer(1, 6)]

    wt = [['Evidence signal', 'Weight', 'Meaning'],
          ['Longevity', '0.45', 'Days running, relative to the longest-running creative'],
          ['Impressions position', '0.25' if run.get('useRankSignal', True) else '0 (disabled)', "Position in the Ad Library's own total-impressions ordering"],
          ['Versions', '0.20', 'Ads/versions sharing the creative (log scale)'],
          ['Still active', '0.10', 'Advertiser is paying for it today']]
    t = Table([[P(c, S['th'] if i == 0 else S['cell']) for c in r] for i, r in enumerate(wt)], colWidths=[CW * .24, CW * .14, CW * .62])
    t.setStyle(TableStyle([('BACKGROUND', (0, 0), (-1, 0), HEAD), ('LINEBELOW', (0, 0), (-1, -1), .5, LINE), ('BOX', (0, 0), (-1, -1), .5, LINE),
                           ('VALIGN', (0, 0), (-1, -1), 'TOP'), ('TOPPADDING', (0, 0), (-1, -1), 3.5), ('BOTTOMPADDING', (0, 0), (-1, -1), 3.5)]))
    story += [t, Spacer(1, 4), P('Ads reusing the same video file are collapsed into one creative family and analysed once. '
              'The top three by evidence are then ranked on craft alone by a separate Gemini call that is never shown run-time data. '
              'The evidence leader wins; craft only breaks near-ties (score gap below 0.05).', S['p'])]

    # ---- results table
    story += [PageBreak(), P('All analysed creatives, ranked by market evidence', S['h2'])]
    rows = [[P(c, S['th']) for c in ['ID', 'Evidence', 'Hook', 'Body', 'CTA', 'Craft']]]
    for c in data['creatives']:
        a = c.get('analysis') or {}
        ev = (f"<b>{e(c.get('evidenceScore'))}</b><br/>{e(c.get('daysActive'))} days · {e(c.get('versions'))} ver.<br/>"
              f"impr. pos. {e(c.get('bestImpressionRank'))}{' · active' if c.get('isActive') else ''}")
        if c.get('analysisError'):
            hook = body = cta = f'<font color="#c0392b">analysis failed: {e(c["analysisError"])}</font>'
        else:
            hook = f"{e(a.get('hook_text'))}<br/><font color='#5b6372'>{e(a.get('hook_type'))}</font>"
            body = f"{e(a.get('body_summary'))}<br/><font color='#5b6372'>{e(a.get('key_claim'))} · proof: {e(a.get('proof_element'))}</font>"
            cta = f"{e(a.get('cta_text'))}<br/><font color='#5b6372'>{e(a.get('cta_type'))} · {e(a.get('cta_placement'))}</font>"
        cr = f"#{c['craftRank']}" if isinstance(c.get('craftRank'), int) else e(c.get('craftRank') or '-')
        mode = '' if c.get('analysisMode') == 'video' else f"<br/><font color='#c0392b'>{e(c.get('analysisMode'))}</font>"
        rows.append([P(f"<b>{e(c['creativeId'])}</b>", S['cell']), P(ev, S['cell']), P(hook, S['cell']), P(body, S['cell']), P(cta, S['cell']), P(cr + mode, S['cell'])])
    rt = Table(rows, colWidths=[CW * .06, CW * .17, CW * .25, CW * .26, CW * .19, CW * .07], repeatRows=1)
    rt.setStyle(TableStyle([('BACKGROUND', (0, 0), (-1, 0), HEAD), ('BOX', (0, 0), (-1, -1), .5, LINE), ('LINEBELOW', (0, 0), (-1, -1), .5, LINE),
                            ('VALIGN', (0, 0), (-1, -1), 'TOP'), ('TOPPADDING', (0, 0), (-1, -1), 4), ('BOTTOMPADDING', (0, 0), (-1, -1), 4),
                            ('BACKGROUND', (0, 1), (-1, 1), SOFT)]))
    story += [rt]

    # ---- evidence vs craft
    story += [P('Where market evidence and craft disagree', S['h2']), P(e(data.get('disagreement')), S['p'])]
    if data.get('craftTakeaway'):
        story += [P(f"<b>Craft takeaway:</b> {e(data['craftTakeaway'])}", S['p'])]

    # ---- limits
    textonly = [c['creativeId'] for c in data['creatives'] if c.get('analysisMode') != 'video']
    lim = [
        '"Best" means most likely to be a winner, not proven. Commercial ads expose no spend, CTR or ROAS in the Ad Library.',
        'The evidence weights (0.45 / 0.25 / 0.20 / 0.10) are a judgement call, not tuned on data. Changing them can change the ranking.',
        ("The impressions-position signal assumes the scraper returned ads in the link's sort order (total impressions, descending)."
         if run.get('useRankSignal', True) else 'The impressions-position signal was disabled for this run.'),
        'Hook, body and CTA come from Gemini and are not ground truth; the verbatim quotes should be spot-checked against the video.',
        f"{len(textonly)} creative(s) were analysed from text only because the video could not be used: {', '.join(textonly)}." if textonly
        else 'All analysed creatives were processed from the video itself.',
        f"Sample: {e(run['analysed'])} of {e(run['uniqueCreatives'])} unique creatives were analysed, by design (the brief does not require scraping every ad).",
    ]
    story += [KeepTogether([P('Limits and assumptions', S['h2'])] + [Paragraph(t, S['b'], bulletText='•') for t in lim])]

    rep = [['Ad Library link', e(run.get('adLibraryUrl'))], ['Gemini model', e(run.get('geminiModel'))],
           ['Stack', 'n8n (free), Apify free credit, Gemini API free tier'],
           ['Workflow', 'mysivi_ad_library_teardown.n8n.json (12 nodes, manual trigger)']]
    if repo:
        rep.append(['Repository', f'<a href="{e(repo)}" color="#1f5eff">{e(repo)}</a>'])
    rtab = Table([[P(k, S['th']), P(v, S['cell'])] for k, v in rep], colWidths=[CW * .2, CW * .8])
    rtab.setStyle(TableStyle([('LINEBELOW', (0, 0), (-1, -1), .5, LINE), ('BOX', (0, 0), (-1, -1), .5, LINE), ('VALIGN', (0, 0), (-1, -1), 'TOP'),
                              ('TOPPADDING', (0, 0), (-1, -1), 3), ('BOTTOMPADDING', (0, 0), (-1, -1), 3)]))
    story += [KeepTogether([P('Run details', S['h2']), rtab])]
    doc.build(story)
    print('wrote', out)


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('run_json', nargs='?')
    ap.add_argument('--out', default='ad_teardown.pdf')
    ap.add_argument('--template', action='store_true')
    ap.add_argument('--repo')
    ap.add_argument('--font', help='TTF with the glyphs your ads use (default: bundled Vera, Latin only)')
    a = ap.parse_args()
    if not a.template and not a.run_json:
        ap.error('give run.json or --template')
    build(template() if a.template else load(a.run_json), a.out, a.template, a.repo, a.font)
