#!/usr/bin/env python3
"""Render current bilingual UI guides without relabelling an older APK or screenshots."""
import hashlib
import json
from pathlib import Path
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Image, KeepTogether, PageBreak, Paragraph, SimpleDocTemplate, Spacer

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'apps/web/public/guides'
ASSETS = ROOT / 'apps/web/public/product'
INK, MUTED, BRAND = '#0F172A', '#475569', '#4F46E5'
SCREENSHOTS = {
    ('broker', 'inventory'): 'ui125-web-broker-inventory.webp',
    ('broker', 'requirements'): 'ui125-web-broker-requirement.webp',
    ('super-admin', 'access'): 'ui125-web-admin-system.webp',
    ('super-admin', 'operations'): 'ui125-web-admin-system.webp',
    ('super-admin', 'policy'): 'ui125-web-admin-modules.webp',
}


def render(data, lang):
    font = 'GuideHindi' if lang == 'hi' else 'GuideLatin'
    styles = getSampleStyleSheet()
    for key, size, leading, color in [('Title', 28, 36, INK), ('Heading1', 22, 30, INK), ('Heading2', 15, 21, INK), ('BodyText', 11, 17, MUTED)]:
        styles[key].fontName = font
        styles[key].fontSize, styles[key].leading = size, leading
        styles[key].textColor = colors.HexColor(color)
        styles[key].spaceAfter = 12
        styles[key].shaping = True
    styles.add(ParagraphStyle('caption', fontName=font, fontSize=8, leading=12, textColor=colors.HexColor(MUTED), shaping=True))

    def p(value, style='BodyText'):
        return Paragraph(escape(value), styles[style])

    title = data['title'][lang]
    edition = 'Current interface guide · 04 December 2026' if lang == 'en' else 'मौजूदा interface की गाइड · 04 दिसंबर 2026'
    story = [Image(str(ROOT / 'apps/mobile/assets/icon.png'), width=60, height=60), Spacer(1, 18), p('BrokerIQ', 'Title'), p(title, 'Title'), p(data['subtitle'][lang]), p(edition), Spacer(1, 18)]
    note = ('Screenshots show the current UI with private identity values concealed. Blank forms contain no sample records. '
            'For the signed Android version and checksum, use the published release information on the BrokerIQ website. '
            '')
    if lang == 'hi':
        note = 'Screenshots में मौजूदा UI है और private identity values छिपी हैं। खाली forms में sample records नहीं हैं। Signed Android version और checksum के लिए BrokerIQ website की प्रकाशित release जानकारी देखें।'
    story += [p(note), Spacer(1, 20), p('Contents' if lang == 'en' else 'विषय-सूची', 'Heading2')]
    story += [p(f"{i + 1}. {chapter['title'][lang]}") for i, chapter in enumerate(data['chapters'])]
    for chapter in data['chapters']:
        story += [PageBreak(), p(chapter['title'][lang], 'Heading1'), p(chapter['summary'][lang])]
        image = SCREENSHOTS.get((data['role'], chapter['id']))
        if image:
            story += [Image(str(ASSETS / image), width=500, height=347.22, kind='proportional'), Spacer(1, 8), p('Current Web interface · Private details concealed' if lang == 'en' else 'मौजूदा Web interface · Private details छिपी हैं', 'caption'), Spacer(1, 14)]
        for index, step in enumerate(chapter['steps'], 1):
            story += [KeepTogether([p(f'{index}. {step[lang]}')])]
        story += [Spacer(1, 8), p(chapter['tip'][lang])]
    if data['role'] == 'broker':
        story += [PageBreak(), p('Native Android workflows' if lang == 'en' else 'Native Android workflows', 'Heading1')]
        for name, label in [('000-add-property', 'Property form'), ('001-capture', 'Document capture'), ('003-privacy', 'Privacy choices')]:
            story += [KeepTogether([p(label, 'Heading2'), Image(str(ASSETS / f'ui125-native-{name}.webp'), width=186, height=413.33, kind='proportional')])]
    destination = OUT / f"BrokerIQ-{data['role']}-{lang}.pdf"

    def footer(canvas, doc):
        canvas.saveState()
        canvas.setStrokeColor(colors.HexColor('#E4E7F0'))
        canvas.line(44, 38, A4[0] - 44, 38)
        canvas.setFont('GuideLatin', 8)
        canvas.setFillColor(colors.HexColor(MUTED))
        canvas.drawString(44, 25, 'BrokerIQ / UI guide / 04 Dec 2026')
        canvas.drawRightString(A4[0] - 44, 25, str(doc.page))
        canvas.restoreState()

    SimpleDocTemplate(str(destination), pagesize=A4, leftMargin=44, rightMargin=44, topMargin=44, bottomMargin=54,
                      title=f'BrokerIQ | {title}', author='BrokerIQ').build(story, onFirstPage=footer, onLaterPages=footer)
    return {'file': str(destination.relative_to(ROOT)), 'sha256': hashlib.sha256(destination.read_bytes()).hexdigest()}


def main():
    provenance = json.loads((ROOT / 'docs/ui-redesign-20261203/GALLERY-PROVENANCE.json').read_text())
    for item in provenance:
        if hashlib.sha256((ROOT / item['asset']).read_bytes()).hexdigest() != item['sha256']:
            raise ValueError('Reviewed gallery asset changed: ' + item['asset'])
    pdfmetrics.registerFont(TTFont('GuideLatin', str(ROOT / 'apps/mobile/assets/fonts/Montserrat-Regular.ttf')))
    pdfmetrics.registerFont(TTFont('GuideHindi', str(ROOT / 'apps/api/assets/fonts/BrokerIQSans-Regular.ttf')))
    OUT.mkdir(parents=True, exist_ok=True)
    result = [render(json.loads((ROOT / f'docs/production/manuals/{role}.json').read_text()), lang)
              for role in ('broker', 'super-admin') for lang in ('en', 'hi')]
    (ROOT / 'docs/ui-redesign-20261203/GUIDES.json').write_text(json.dumps(result, indent=2) + '\n')
    print(json.dumps(result, indent=2))


if __name__ == '__main__':
    main()
