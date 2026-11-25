import base64,glob,os,json
d=os.path.dirname(os.path.abspath(__file__))
os.chdir(d)
def svg(path,stroke='currentColor',fill='none',size=18,sw=1.75):
    return f"<svg class='icon' width='{size}' height='{size}' viewBox='0 0 24 24' fill='{fill}' stroke='{stroke}' stroke-width='{sw}' stroke-linecap='round' stroke-linejoin='round' aria-hidden='true'>{path}</svg>"
X='<path d="M18 6 6 18"/><path d="m6 6 12 12"/>'
HEART='<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>'
I={
 'SEARCH':svg('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>'),
 'FILTER':svg('<path d="M4 6h16"/><path d="M7 12h10"/><path d="M10 18h4"/>'),
 'X':svg(X),'XSM':svg(X,size=16),'HEART':svg(HEART),'HEARTON':svg(HEART,fill='#161616',stroke='#161616'),
 'CHEVL':svg('<path d="m15 18-6-6 6-6"/>'),'CHEVD':svg('<path d="m6 9 6 6 6-6"/>',size=16,stroke='#5C5A55'),
 'EXT':svg('<path d="M7 7h10v10"/><path d="M7 17 17 7"/>',stroke='#FFFFFF',size=16,sw=2),
 'TRASH':svg('<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/>',size=20),
}
body=open('body.html').read()
js=open('app.js').read()
css=open('base.css').read()+'\n'+open('screens.css').read()
for k,v in I.items():
    body=body.replace('{{%s}}'%k,v); js=js.replace('{{%s}}'%k,v.replace("'","\\'"))
m={os.path.basename(f)[:-4]:'data:image/jpeg;base64,'+base64.b64encode(open(f,'rb').read()).decode() for f in glob.glob('img/*.jpg')}
html=f'''<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Muse D3 screens · Saved, Closet, Style (fixtures only)</title>
<style>
{css}
</style></head><body>
{body}
<script>
const IMGS={json.dumps(m)};
{js}
</script>
</body></html>'''
assert '{{' not in html
open('../muse-d3-screens.html','w').write(html)
print(len(html))
