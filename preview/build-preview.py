"""Generate a self-contained offline demo with a single document and zero nested frames."""
from pathlib import Path
import re,base64,mimetypes,sys,subprocess,os
root=Path(__file__).resolve().parent.parent
dist=root/'preview-dist'
out=Path(sys.argv[1]).resolve() if len(sys.argv)>1 else root/'VINK_Track_Offline_Preview.html'
env={**os.environ,'VITE_STANDALONE_PREVIEW':'true','VITE_ANDROID_PILOT':'false','VITE_API_BASE':''}
subprocess.run(['npm','run','build','--','--outDir',str(dist),'--emptyOutDir'],cwd=root,env=env,check=True)
index=(dist/'index.html').read_text()
css_path=dist/re.search(r'href="(\./assets/[^"]+\.css)"',index).group(1)
js_path=dist/re.search(r'src="(\./assets/[^"]+\.js)"',index).group(1)
def embed_asset(m):
 url=m.group(1).strip('"\'')
 if url.startswith(('data:', '#')):return m.group(0)
 if url.startswith(('http:', 'https:')):raise ValueError('Remote CSS asset: '+url)
 f=css_path.parent/url
 if not f.is_file():raise FileNotFoundError(f)
 return 'url("data:'+mimetypes.guess_type(str(f))[0]+';base64,'+base64.b64encode(f.read_bytes()).decode()+'")'
css=re.sub(r'url\(([^)]+)\)',embed_asset,css_path.read_text())
# Reuse the actual responsive app rules at desktop viewport size for the same-document phone.
phone=[]
for m in re.finditer(r'@media\(max-width:(1180|950|700)px\)\{',css):
 start=m.end();pos=start;depth=1
 while depth:
  if css[pos]=='{':depth+=1
  elif css[pos]=='}':depth-=1
  pos+=1
 for rule in re.finditer(r'([^{}]+)\{([^{}]*)\}',css[start:pos-1]):
  phone.append(','.join('#demo-shell.demo-phone '+v.strip() for v in rule[1].split(','))+'{'+rule[2]+'}')
preview_css=(root/'preview/preview.css').read_text()
preview_js=(root/'preview/preview.js').read_text()
js=js_path.read_text()
out.write_text('<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>VINK Track | Offline interactive preview</title><meta http-equiv="Content-Security-Policy" content="default-src \'none\';script-src \'unsafe-inline\';style-src \'unsafe-inline\';img-src data: blob:;font-src data:;connect-src \'none\';frame-src \'none\';object-src \'none\';base-uri \'none\';form-action \'none\'"><style>'+css+'\n'+''.join(phone)+'\n'+preview_css+'</style><script>'+preview_js+'</script></head><body><div id="demo-shell"><div id="app"><section class="preview-load"><h1>VINK Track preview</h1><p>If this message stays visible, the file viewer has disabled interactive HTML. Download and extract the preview ZIP, then open index.html directly in Chrome, Edge, Safari or Firefox.</p><noscript><p>JavaScript must be enabled to explore this offline demo.</p></noscript></section></div></div><script type="module">'+js+'</script></body></html>')
print(out,out.stat().st_size)
