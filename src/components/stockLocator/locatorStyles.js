// CSS for the Stock Locator (one <style> block; every class is prefixed sl-).
export const LOCATOR_CSS = `
.sl-page{position:relative;min-height:100vh;overflow-x:hidden;overflow-x:clip;color:#fff;background:linear-gradient(180deg,#0b1020 0%,#070a14 55%,#05070f 100%);-webkit-font-smoothing:antialiased}
.sl-wave{-webkit-mask-image:linear-gradient(180deg,#000 55%,transparent);mask-image:linear-gradient(180deg,#000 55%,transparent);position:absolute;top:0;left:0;right:0;height:380px;pointer-events:none;overflow:hidden;z-index:0}
.sl-wave i{position:absolute;display:block;border-radius:50%;filter:blur(34px)}
.sl-wave .w1{width:150%;height:300px;left:-20%;top:-150px;background:radial-gradient(closest-side,rgba(120,140,185,.34),rgba(120,140,185,0));transform:rotate(-8deg)}
.sl-wave .w2{width:90%;height:240px;right:-35%;top:-30px;background:radial-gradient(closest-side,rgba(95,115,170,.30),rgba(95,115,170,0));transform:rotate(24deg)}
.sl-wave .w3{width:120%;height:170px;left:-30%;top:70px;background:radial-gradient(closest-side,rgba(70,90,140,.22),rgba(70,90,140,0));transform:rotate(-14deg)}
.sl-wave svg{position:absolute;inset:0;width:100%;height:100%}
.sl-header{position:sticky;top:0;z-index:10;padding:14px 14px 10px;background:linear-gradient(180deg,rgba(11,16,32,.62),rgba(11,16,32,.30));}
.sl-inner{position:relative;z-index:1;max-width:640px;margin:0 auto}
.sl-top{position:relative;margin-bottom:12px;min-height:44px}
.sl-slot{position:absolute;top:0;left:0;display:flex;align-items:flex-start}
.sl-slot.r{left:auto;right:0}
.sl-title{text-align:center;pointer-events:none}
.sl-title b{display:block;font-size:22px;font-weight:800;letter-spacing:-.2px;line-height:32px;padding:0 90px}
.sl-title span{display:block;font-size:13px;color:rgba(255,255,255,.6);margin-top:2px;line-height:1.25;white-space:nowrap;padding:0 50px;overflow:hidden;text-overflow:ellipsis}
.sl-glass{background:linear-gradient(180deg,rgba(255,255,255,.075),rgba(255,255,255,.035));border:1px solid rgba(255,255,255,.12);box-shadow:0 8px 24px rgba(0,0,0,.35),inset 0 1px 0 rgba(255,255,255,.06)}
.sl-back{width:44px;height:44px;border-radius:50%;display:flex;align-items:center;justify-content:center;color:#fff;cursor:pointer;padding:0;font-family:inherit}
.sl-live{display:inline-flex;align-items:center;gap:6px;height:32px;padding:0 12px;border-radius:16px;font-size:14px;font-weight:600;color:#4ade80;background:linear-gradient(180deg,rgba(34,120,70,.34),rgba(20,80,50,.22));border:1px solid rgba(74,222,128,.45);box-shadow:0 4px 16px rgba(0,0,0,.3)}
.sl-live i{width:8px;height:8px;border-radius:50%;background:currentColor;box-shadow:0 0 8px currentColor}
.sl-live.off{color:#fbbf24;background:linear-gradient(180deg,rgba(150,100,20,.34),rgba(100,70,15,.22));border-color:rgba(251,191,36,.45)}
.sl-search{position:relative;display:block}
.sl-search .ic{position:absolute;left:18px;top:50%;transform:translateY(-50%);color:rgba(255,255,255,.7);pointer-events:none;display:flex}
.sl-input{width:100%;box-sizing:border-box;height:54px;border-radius:27px;color:#fff;font-size:17px;padding:0 56px 0 52px;outline:none;-webkit-appearance:none;appearance:none;font-family:inherit}
.sl-input::placeholder{color:rgba(255,255,255,.42)}
.sl-input:focus{border-color:rgba(255,255,255,.28)}
.sl-clear{position:absolute;right:9px;top:50%;transform:translateY(-50%);width:44px;height:44px;border:none;background:transparent;padding:0;display:flex;align-items:center;justify-content:center;cursor:pointer}
.sl-clear span{width:28px;height:28px;border-radius:50%;background:#d6d8de;color:#1b1f2a;display:flex;align-items:center;justify-content:center}
.sl-body{padding:6px 14px 24px}
/* Search step: fill the visible screen, header on top, list stacked from the bottom. */
.sl-fit{position:fixed;left:0;right:0;top:0;height:100vh;height:100dvh;min-height:0;display:flex;flex-direction:column;overflow:hidden;overscroll-behavior:none;touch-action:manipulation}
.sl-fit .sl-header{position:relative;flex:0 0 auto}
.sl-fit .sl-body{flex:1 1 auto;min-height:0;width:100%;box-sizing:border-box;overflow-y:auto;overscroll-behavior:contain;display:flex;flex-direction:column;padding-bottom:12px}
.sl-stack{margin-top:auto}
.sl-input::-webkit-search-cancel-button,.sl-input::-webkit-search-decoration{-webkit-appearance:none;appearance:none;display:none}
.sl-card{border-radius:28px;padding:16px;display:flex;align-items:center;gap:12px;margin:8px 0 16px;position:relative;overflow:hidden;background:linear-gradient(135deg,rgba(255,255,255,.15),rgba(255,255,255,.05) 50%,rgba(60,80,130,.10));box-shadow:0 8px 24px rgba(0,0,0,.35),inset 0 1px 0 rgba(255,255,255,.12),inset 0 0 24px rgba(150,170,230,.05)}
.sl-card:before{content:"";position:absolute;right:-60px;top:-70px;width:240px;height:170px;border-radius:50%;background:radial-gradient(closest-side,rgba(170,190,240,.2),rgba(170,190,240,0));pointer-events:none}
.sl-photo{width:104px;height:104px;border-radius:18px;object-fit:cover;flex-shrink:0;background:rgba(255,255,255,.06)}
.sl-mid{flex:1;min-width:0;position:relative}
.sl-brand{font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.08em;color:rgba(255,255,255,.72);margin-bottom:4px}
.sl-name{font-size:17px;font-weight:800;line-height:1.2;letter-spacing:-.2px;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;word-break:break-word}
.sl-meta{font-size:14px;color:rgba(255,255,255,.6);margin-top:6px;font-variant-numeric:tabular-nums;white-space:normal}
.sl-total{flex-shrink:0;width:96px;box-sizing:border-box;border-radius:20px;padding:12px 6px;text-align:center;background:linear-gradient(135deg,rgba(255,255,255,.07),rgba(6,10,20,.55));border:1px solid rgba(255,255,255,.1);box-shadow:inset 0 1px 0 rgba(255,255,255,.1);position:relative}
.sl-total b{display:block;font-size:40px;font-weight:800;line-height:1;font-variant-numeric:tabular-nums;letter-spacing:-1px}
.sl-total .a{font-size:12px;color:rgba(255,255,255,.72);margin-top:6px}
.sl-total .b{font-size:12px;color:rgba(255,255,255,.6);margin-top:1px}
.sl-total .b.warn{color:#fbbf24}
.sl-sizes{display:flex;gap:6px;overflow-x:auto;margin:-6px -14px 2px;padding:10px 14px 12px;scrollbar-width:none;-ms-overflow-style:none}
.sl-sizes::-webkit-scrollbar{display:none}
.sl-pill{flex:0 0 auto;position:relative;min-width:60px;height:36px;box-sizing:border-box;padding:0 16px;margin:4px 0;border-radius:18px;font-size:15px;font-weight:700;color:#fff;font-variant-numeric:tabular-nums;font-family:inherit;cursor:pointer;-webkit-tap-highlight-color:transparent;white-space:nowrap;background:linear-gradient(180deg,rgba(40,46,62,.9),rgba(14,18,30,.9));border:1px solid rgba(255,255,255,.12);box-shadow:0 6px 18px rgba(0,0,0,.35),inset 0 1px 0 rgba(255,255,255,.06)}.sl-pill:before{content:"";position:absolute;left:-3px;right:-3px;top:-4px;bottom:-4px}
.sl-pill.on{background:linear-gradient(180deg,#f4f4f6,#cfd2da);color:#12151d;border-color:rgba(255,255,255,.7);box-shadow:0 0 14px rgba(255,255,255,.18),0 6px 18px rgba(0,0,0,.35)}
.sl-rows{display:flex;flex-direction:column;gap:10px}
.sl-row{display:flex;align-items:center;gap:6px;min-height:56px;box-sizing:border-box;border-radius:22px;padding:12px 14px;background:linear-gradient(180deg,rgba(255,255,255,.07),rgba(255,255,255,.03));transition:opacity .15s}
.sl-row.sl-top{border-color:rgba(214,150,90,.65);box-shadow:0 0 24px rgba(214,140,70,.22),0 8px 24px rgba(0,0,0,.35),inset 0 1px 0 rgba(255,255,255,.06);background:linear-gradient(90deg,rgba(214,140,70,.18),rgba(255,255,255,.04) 45%),linear-gradient(180deg,rgba(255,255,255,.06),rgba(255,255,255,.03))}
.sl-row.sl-zero{opacity:.55}
.sl-row.sl-zero .sl-ico{color:rgba(255,255,255,.4)}
.sl-row.sl-nosize{opacity:.5}
.sl-loc{flex:0 0 138px;width:138px;display:flex;align-items:center;gap:10px;min-width:0}
.sl-ico{color:#e8b36a;display:flex;flex-shrink:0}
.sl-locname{font-size:16px;font-weight:700;line-height:1.2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sl-locsub{font-size:12.5px;color:rgba(255,255,255,.55);margin-top:1px;white-space:nowrap}
.sl-chips{flex:1;display:flex;flex-wrap:wrap;gap:5px;min-width:0;align-items:center}
.sl-chip{height:27px;box-sizing:border-box;padding:0 8px;border-radius:14px;display:inline-flex;align-items:center;font-size:14px;font-weight:700;font-variant-numeric:tabular-nums;white-space:nowrap;background:linear-gradient(180deg,rgba(255,255,255,.1),rgba(255,255,255,.04));border:1px solid rgba(255,255,255,.12);box-shadow:0 2px 8px rgba(0,0,0,.25);transition:opacity .15s}
.sl-chip small{font-size:12px;font-weight:600;margin-left:2px;color:rgba(255,255,255,.88)}
.sl-chip.hi{background:linear-gradient(180deg,rgba(255,255,255,.3),rgba(255,255,255,.14));border-color:rgba(255,255,255,.85)}
.sl-chip.dim{opacity:.35}
.sl-none{color:rgba(255,255,255,.55);font-size:15px}
.sl-warn{color:#fbbf24;font-size:14px}
.sl-div{width:1px;height:32px;background:rgba(255,255,255,.18);flex-shrink:0}
.sl-qty{min-width:30px;text-align:right;font-size:28px;font-weight:800;font-variant-numeric:tabular-nums;line-height:1}
.sl-zero .sl-qty{color:rgba(255,255,255,.5)}
.sl-skel{height:24px;width:120px;border-radius:12px;background:rgba(255,255,255,.1)}
@keyframes sl-shimmer{0%{opacity:.35}50%{opacity:.8}100%{opacity:.35}}
@media (prefers-reduced-motion:no-preference){.sl-skel{animation:sl-shimmer 1.2s ease-in-out infinite}}
.sl-banner{display:flex;align-items:center;gap:10px;border-radius:22px;padding:10px 14px;margin-bottom:12px;font-size:14px;color:#fbbf24;background:linear-gradient(180deg,rgba(251,191,36,.16),rgba(251,191,36,.07));border:1px solid rgba(251,191,36,.35);}
.sl-banner span{flex:1}
.sl-btn{min-height:44px;padding:0 18px;border-radius:22px;color:#fff;font-size:14px;font-weight:600;cursor:pointer;font-family:inherit}
.sl-note{border-radius:22px;padding:10px 14px;margin-bottom:12px;font-size:13.5px;color:#fbbf24;background:rgba(251,191,36,.08);border:1px solid rgba(251,191,36,.25)}
.sl-hint{color:rgba(255,255,255,.6);font-size:14px;margin:10px 2px 14px}
.sl-h{font-size:12px;font-weight:700;color:rgba(255,255,255,.55);letter-spacing:.6px;text-transform:uppercase;margin:0 2px 8px}
.sl-list{display:flex;flex-direction:column;gap:10px}
.sl-hit{width:100%;box-sizing:border-box;border-radius:22px;padding:10px 14px 10px 10px;min-height:68px;display:flex;align-items:center;gap:12px;cursor:pointer;text-align:left;color:#fff;font-family:inherit;transition:border-color .15s}
.sl-hit:hover{border-color:rgba(255,255,255,.28)}
.sl-hit .sl-rname{font-size:16px;font-weight:600;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.sl-hit .sl-rmeta{font-size:13px;color:rgba(255,255,255,.55);margin-top:2px;font-variant-numeric:tabular-nums}
.sl-thumb{width:52px;height:52px;border-radius:14px;object-fit:cover;flex-shrink:0;background:rgba(255,255,255,.06)}
@media (max-width:400px){
  .sl-card{gap:8px;padding:12px}
  .sl-photo{width:76px;height:76px;border-radius:16px}
  .sl-name{-webkit-line-clamp:3}
  .sl-meta{font-size:12px}.sl-total .a,.sl-total .b{font-size:11px;white-space:nowrap}
  .sl-total{width:88px;padding:10px 2px}
  .sl-total b{font-size:34px}
  .sl-loc{flex-basis:126px;width:126px;gap:7px}.sl-locname{font-size:15px}
  .sl-ico svg{width:22px;height:22px}
  .sl-row{padding:11px 12px;gap:6px}
  .sl-chips{gap:4px}
  .sl-chip{padding:0 7px}
  .sl-qty{font-size:26px;min-width:26px}
  .sl-title b{font-size:20px;padding:0 84px}
  .sl-title span{font-size:11.5px;padding:0 48px;white-space:normal;text-wrap:balance}
  .sl-pill{padding:0 14px}
}
/* S161: the sky's day and night. Under the app header, colour from the skin tokens only. */
html[data-sky="on"] .sl-page{background:transparent;color:var(--sky-ink-deep)}
html[data-sky="on"] .sl-wave{display:none}
html[data-sky="on"] .sl-fit{box-sizing:border-box;padding-top:var(--sky-shell-h,0px)}
html[data-sky="on"] .sl-header{background:none;-webkit-backdrop-filter:none;backdrop-filter:none;padding:4px 18px 10px}
html[data-sky="on"] .sl-page:not(.sl-fit) .sl-header{top:var(--sky-shell-h,0px)}
/* Under the app header: one row on the photo, the search box and the Live pill. The header has the name and the Back. */
html[data-sky="on"] .sky-shellbar ~ .sl-page .sl-header>.sl-inner{display:flex;align-items:center;gap:8px}
html[data-sky="on"] .sky-shellbar ~ .sl-page .sl-inner>.sl-top{display:contents}
html[data-sky="on"] .sky-shellbar ~ .sl-page .sl-title{display:none}
html[data-sky="on"] .sky-shellbar ~ .sl-page .sl-search{flex:1;min-width:0}
html[data-sky="on"] .sky-shellbar ~ .sl-page .sl-slot.r{order:1;flex:0 0 auto}
html[data-sky="on"] .sl-body{padding-inline:18px}
html[data-sky="on"] .sl-inner>.sl-top{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:40px;margin-bottom:8px}
html[data-sky="on"] .sl-slot{position:static}
html[data-sky="on"] .sl-title{order:0;flex:1;min-width:0;text-align:left}
html[data-sky="on"] .sl-title b{padding:0;font-size:19px;font-weight:600}
html[data-sky="on"] .sl-title span{display:none}
html[data-sky="on"] :is(.sl-glass,.sl-card,.sl-total,.sl-row,.sl-chip,.sl-pill){background:var(--id-card);border-color:var(--id-line);color:var(--sky-ink-deep);box-shadow:none}
html[data-sky="on"] .sl-card:before{display:none}
html[data-sky="on"] :is(.sl-hit,.sl-btn,.sl-back){color:var(--sky-ink-deep)}
html[data-sky="on"] #root .sl-input{color:var(--sky-ink-deep);background:var(--id-ctl-bg);height:50px}
html[data-sky="on"] #root .sl-input::placeholder{color:var(--id-quiet)}
html[data-sky="on"] :is(.sl-search .ic,.sl-hint,.sl-h,.sl-title span,.sl-brand,.sl-meta,.sl-total .a,.sl-total .b,.sl-locsub,.sl-none,.sl-hit .sl-rmeta,.sl-chip small,.sl-zero .sl-qty,.sl-zero .sl-ico,.sl-ico){color:var(--id-quiet)}
html[data-sky="on"] :is(.sl-total .b.warn,.sl-warn,.sl-note,.sl-banner){color:var(--id-amber)}
html[data-sky="on"] :is(.sl-note,.sl-banner){background:var(--id-card);border-color:var(--id-line)}
html[data-sky="on"] .sl-live{color:var(--sky-good);background:var(--id-ctl-bg);border-color:var(--sky-good-rim);box-shadow:none}
html[data-sky="on"] .sl-live.off{color:var(--id-amber);border-color:var(--id-line)}
html[data-sky="on"] :is(.sl-name,.sl-locname,.sl-total b,.sl-qty){font-weight:500}
html[data-sky="on"] .sl-total b,html[data-sky="on"] .sl-qty{font-weight:300}
html[data-sky="on"] .sl-pill.on{background:var(--sky-fill);border-color:transparent;color:var(--sky-on-fill);box-shadow:none}
html[data-sky="on"] .sl-row.sl-top{border-color:var(--sky-fill);box-shadow:none;background:var(--id-card)}
html[data-sky="on"] .sl-chip.hi{border-color:var(--sky-fill);border-width:2px}
html[data-sky="on"] .sl-div{background:var(--id-line)}
html[data-sky="on"] .sl-skel{background:var(--id-ctl-bg)}
html[data-sky="on"] :is(.sl-photo,.sl-thumb){background:var(--id-ctl-bg)}
`;
