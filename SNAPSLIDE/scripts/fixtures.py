import os, subprocess, zipfile, shutil, sys
from pptx import Presentation
from pptx.util import Inches, Pt
from pptx.dml.color import RGBColor
from PIL import Image, ImageDraw
d = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'tests', 'fixtures')
os.makedirs(d, exist_ok=True)
p = lambda n: os.path.join(d, n)
for n, col in [('1.png', '#2244aa'), ('2.jpg', '#883366'), ('3.webp', '#117755')]:
    im = Image.new('RGB', (1280, 720), col); ImageDraw.Draw(im).rectangle([100, 100, 500, 400], fill='white'); im.save(p(n))
prs = Presentation(); prs.slide_width, prs.slide_height = Inches(13.333), Inches(7.5)
s = prs.slides.add_slide(prs.slide_layouts[0]); s.shapes.title.text = 'SNAPSLIDE test deck'; s.placeholders[1].text = 'Title and subtitle'
s.notes_slide.notes_text_frame.text = 'Remember to greet the audience'
s = prs.slides.add_slide(prs.slide_layouts[1]); s.shapes.title.text = 'Bullets'; s.placeholders[1].text = 'First point\nSecond point that is long enough to wrap onto another line of the slide body area for sure'
s = prs.slides.add_slide(prs.slide_layouts[5]); s.shapes.title.text = 'Picture and table'
s.shapes.add_picture(p('1.png'), Inches(0.5), Inches(2), width=Inches(5))
t = s.shapes.add_table(3, 3, Inches(6.5), Inches(2), Inches(6), Inches(2)).table
for r in range(3):
    for c in range(3): t.cell(r, c).text = f'R{r+1} C{c+1}'
prs.save(p('deck.pptx'))
for fmt in ('pdf', 'odp', 'ppt'):
    subprocess.run(['soffice', '--headless', '--convert-to', fmt, '--outdir', d, p('deck.pptx')], check=True, capture_output=True)
open(p('evil.svg'), 'w').write('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" onload="window.__pwned=1"><script>window.__pwned=1</script><image href="https://evil.example/x.png" width="10" height="10"/><foreignObject><iframe src="https://evil.example"></iframe></foreignObject><rect width="400" height="300" fill="teal"/></svg>')
open(p('spoof.pdf'), 'wb').write(open(p('1.png'), 'rb').read())
open(p('corrupt.pptx'), 'wb').write(open(p('deck.pptx'), 'rb').read()[:3000])
open(p('corrupt.pdf'), 'wb').write(b'%PDF-1.7\nnot really a pdf')
open(p('notes.txt'), 'w').write('plain text')
with zipfile.ZipFile(p('bomb.pptx'), 'w', zipfile.ZIP_DEFLATED) as z:
    z.writestr('ppt/presentation.xml', b'0' * (50 * 1024 * 1024))

# Fake-microphone input for the browser tests: band-limited synthetic clicks (NOT real finger snaps).
import wave, numpy as np
r = 48000; x = np.zeros(r * 4, np.float32); rng = np.random.default_rng(1)
for t in (0.5, 1.5, 1.8, 3.0):
    n = int(r * .04); i = int(t * r); f = np.fft.rfftfreq(n, 1 / r); S = np.fft.rfft(rng.standard_normal(n)) * np.exp(-((f - 2800) / 1200) ** 2)
    s = np.fft.irfft(S, n) * np.exp(-np.arange(n) / (r * .006)); x[i:i + n] = 0.7 * s / np.abs(s).max()
with wave.open(p('clicks.wav'), 'wb') as w:
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(r); w.writeframes((x * 32767).astype(np.int16).tobytes())
