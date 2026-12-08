"""
Design + motion upgrade (v3). Builds on the theme you already applied.
Run once from the jayshree-hub folder:   python apply_final.py      (safe to run again)
Backups: static/index.html.v3.bak and static/theme.css.v3.bak
"""
import os, re, shutil, sys

HTML, CSS = os.path.join("static", "index.html"), os.path.join("static", "theme.css")
if not (os.path.isfile(HTML) and os.path.isfile(CSS)):
    sys.exit("static/index.html or static/theme.css not found. Run this from the jayshree-hub folder.")

DARK = "--bg:#0d1113;--card:#14191c;--tx:#ece9e0;--mu:#8d9892;--bd:#252d31;--ac:#3ed1b4;--ac2:#ff7a45;--hd:#0a0d0f;--hdt:#ece9e0;--grid:rgba(255,255,255,.035);--hero:#0a0d0f;--sh:0 1px 0 #0006,0 20px 38px -28px #000"
delays = "".join(f".kpi:nth-child({n}){{animation-delay:{round(.04 * n, 2)}s}}.grid.g2>.card:nth-child({n}){{animation-delay:{round(.1 + .07 * n, 2)}s}}" for n in range(1, 13))

LAYER = '''/*JX-V3-START*/
:root{--bg:#f2efe8;--card:#fbfaf6;--tx:#14181b;--mu:#667069;--bd:#d9d4c7;--ac:#0e6b5c;--ac2:#ff5a1f;--ac3:#2d5bd6;--ac4:#8a5cd6;--ac5:#c8372d;--hd:#101518;--hdt:#ece9e0;--grid:rgba(20,24,27,.045);--sh:0 1px 0 rgba(20,24,27,.04),0 20px 38px -28px rgba(20,24,27,.4);--hero:#101518;--disp:"Fraunces",Georgia,serif;--mono:"JetBrains Mono",ui-monospace,Consolas,monospace}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){%DARK%}}
:root[data-theme="dark"]{%DARK%}
body{font-family:"Instrument Sans","Segoe UI",system-ui,sans-serif;background-image:linear-gradient(var(--grid) 1px,transparent 1px),linear-gradient(90deg,var(--grid) 1px,transparent 1px);background-size:32px 32px}
h1,h2,h3,.brandline,.brand b{font-family:var(--disp);font-weight:600;letter-spacing:-.015em}
#login{background:none}.authwrap{background:none}
.btn:not(.ghost):not(.light):not(.gbtn){background:var(--tx);color:var(--bg);border-radius:4px;letter-spacing:.01em}
.btn:not(.ghost):not(.light):not(.gbtn):hover{background:var(--ac2);color:#fff;filter:none}
.btn.ghost{border-radius:4px}.gbtn{border-radius:4px}
input,select{border-radius:4px}
.card{position:relative;border-radius:6px}
.card::after{content:"";position:absolute;inset:0;pointer-events:none;border-radius:inherit;opacity:0;transition:opacity .25s;background:radial-gradient(260px circle at var(--mx,-999px) var(--my,-999px),color-mix(in srgb,var(--ac2) 13%,transparent),transparent 70%)}
.card:hover::after{opacity:1}
.kpi,.grid.g2>.card{animation:rise .55s var(--ease) both}
%DELAYS%
.kpi:nth-child(n)::before{inset:0 auto auto 0;width:30px;height:3px;background:var(--ac2)}
.kpi .v{font-family:var(--mono);font-size:27px;font-weight:500;letter-spacing:-.03em}
.sec h3{border-left:0;padding-left:0;font-size:20px;border-bottom:1px solid var(--bd);padding-bottom:8px}
header{background:var(--hd)}
header nav button.on{background:none;box-shadow:inset 0 -2px 0 var(--ac2)}
.hero{border-radius:6px;background:var(--hero);border:1px solid #ffffff14}
.hero::after{opacity:.16}
.hero h2{font-family:var(--disp);font-weight:600}
.tb{border-radius:4px;font-weight:500}.tb.on{background:var(--tx);color:var(--bg);border-color:var(--tx);box-shadow:none}
.bd{border-radius:3px}
.authwrap>.lg{position:relative;animation:rise .75s .22s var(--ease) both;border:1px solid var(--bd);border-radius:8px;background:var(--card);box-shadow:var(--sh)}
.authwrap>.lg::before{content:"";position:absolute;left:-1px;top:-1px;width:44px;height:3px;background:var(--ac2)}
.lg .btn:not(.gbtn)::after{display:none}
/* login panel: ink + blueprint grid, extruded strands in signal orange */
.lg-hero{background-color:#101518;background-image:linear-gradient(#ffffff0c 1px,transparent 1px),linear-gradient(90deg,#ffffff0c 1px,transparent 1px);background-size:40px 40px}
.lg-hero::before,.lg-hero::after{display:none}
.strand.a{stroke:#ff5a1f}.strand.b{stroke:#ece9e0}.strand.c{stroke:#ffffff44}
.lg-hero .jx-name{font-family:var(--disp);font-weight:600;letter-spacing:-.025em;animation:jx-wipe 1.1s .15s var(--ease) both}
.lg-hero .jx-name span{font-family:"Instrument Sans",sans-serif;font-weight:500;color:#a9b2ad}
.lg-hero .jx-card{fill:#ffffff0a;stroke:#ffffff30}
.lg-hero .jx-b{fill:#ece9e0}.lg-hero .jx-b:nth-of-type(3n){fill:#ff5a1f}.lg-hero .jx-b:nth-of-type(6n){fill:#ffffff88}
.lg-hero .jx-line,.lg-hero .jx-ring,.lg-hero .jx-dot{stroke:#ff5a1f}.lg-hero .jx-dot{fill:#ff5a1f;stroke:none}
.lg-hero .jx-link{stroke:#ece9e0}
#jxg stop{stop-color:#ff5a1f}
.lg-hero .jx-c{animation-name:jx-cell2}
.lg-hero .jx-tags li{border-radius:3px;font-family:var(--mono);font-size:12px}
@keyframes jx-cell2{0%,100%{opacity:.55}45%{opacity:1;fill:#ff5a1f}}
@keyframes jx-wipe{from{clip-path:inset(0 100% 0 0)}to{clip-path:inset(0 0 0 0)}}
@keyframes scanY{0%{top:0;opacity:0}12%,88%{opacity:1}100%{top:100%;opacity:0}}
/* upload: a scan line reads the drop zone */
.drop{animation:none;border:1.5px dashed color-mix(in srgb,var(--tx) 45%,transparent);border-radius:6px;background:color-mix(in srgb,var(--card) 70%,transparent)}
.drop:hover,.drop.over{animation:none;border-color:var(--ac2);background:color-mix(in srgb,var(--ac2) 6%,var(--card))}
.drop::before{display:none}
.drop::after{content:"";position:absolute;left:0;right:0;top:0;height:2px;background:linear-gradient(90deg,transparent,var(--ac2),transparent);animation:scanY 4.2s ease-in-out infinite;pointer-events:none}
.drop svg{color:var(--ac2)}
.steps span{border-radius:3px;font-family:var(--mono);font-weight:500}
/*JX-V3-END*/'''.replace("%DARK%", DARK).replace("%DELAYS%", delays)

MOTION = '''<script>/*jx-motion*/(function(){
try{if(window.Chart){Chart.defaults.animation={duration:1100,easing:'easeOutQuart'}}}catch(e){}
var RM=matchMedia('(prefers-reduced-motion: reduce)').matches;
function fm(n,d){return n.toLocaleString('en-IN',{minimumFractionDigits:d,maximumFractionDigits:d})}
function count(el){if(RM||el.dataset.jx)return;var t=el.textContent.trim(),m=t.match(/^(-?\\u20b9?)([\\d,]+(?:\\.\\d+)?)(.*)$/);if(!m)return;el.dataset.jx=1;
var to=parseFloat(m[2].replace(/,/g,'')),d=(m[2].split('.')[1]||'').length,t0=null;
function step(ts){if(!t0)t0=ts;var p=Math.min(1,(ts-t0)/900),e=1-Math.pow(1-p,3);el.textContent=p<1?m[1]+fm(to*e,d)+m[3]:t;if(p<1)requestAnimationFrame(step)}
requestAnimationFrame(step)}
var dash=document.getElementById('dash');
if(dash)new MutationObserver(function(){document.querySelectorAll('.kpi .v').forEach(count)}).observe(dash,{childList:true,subtree:true});
document.addEventListener('pointermove',function(e){var c=e.target.closest&&e.target.closest('.card');if(!c)return;var r=c.getBoundingClientRect();c.style.setProperty('--mx',(e.clientX-r.left)+'px');c.style.setProperty('--my',(e.clientY-r.top)+'px')},{passive:true});
})();</script>'''

FONTS = '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,700&family=Instrument+Sans:wght@400;500;600&family=JetBrains+Mono:wght@500&display=swap">\n'
LINK = '<link rel="stylesheet" href="/static/theme.css">'

h = open(HTML, encoding="utf-8", newline="").read()
c = open(CSS, encoding="utf-8", newline="").read()
lm = re.search(r'<link[^>]*href="/static/theme\.css[^"]*"[^>]*>', h)
if not lm:
    sys.exit("theme.css is not linked in index.html. Nothing was changed.")
shutil.copyfile(HTML, HTML + ".v3.bak"); shutil.copyfile(CSS, CSS + ".v3.bak")
c = re.sub(r"/\*JX-V3-START\*/.*?/\*JX-V3-END\*/\s*", "", c, flags=re.S).rstrip() + "\n" + LAYER + "\n"
if "Fraunces" not in h:
    h = h[:lm.start()] + FONTS + h[lm.start():]
if "/*jx-motion*/" not in h:
    i = h.rfind("</body>")
    if i < 0:
        sys.exit("</body> not found in index.html. Nothing was changed.")
    h = h[:i] + MOTION + "\n" + h[i:]
open(CSS, "w", encoding="utf-8", newline="").write(c)
open(HTML, "w", encoding="utf-8", newline="").write(h)
print("Done. New design and motion applied (static/theme.css and static/index.html).")
