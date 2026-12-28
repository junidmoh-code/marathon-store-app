// Drawn product pictures for the QA build: small studio-style SVG silhouettes, as data: URIs.
// Original shapes, no real product, brand mark or photograph.
const DARK = [["#2a2f3a", "#0e1014"], ["#3a2c24", "#120d0a"], ["#1f3138", "#0a1114"], ["#33263a", "#100b14"]];
const LIGHT = [["#fbfaf7", "#d9d5cc"], ["#eef3f6", "#c4d0d8"], ["#f7efe8", "#dccbbb"], ["#eff4ec", "#c9d5c2"]];
const svg = (bg, body) => "data:image/svg+xml;charset=utf-8," + encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" width="400" height="400"><defs><radialGradient id="g" cx="50%" cy="36%" r="75%"><stop offset="0" stop-color="${bg[0]}"/><stop offset="1" stop-color="${bg[1]}"/></radialGradient><radialGradient id="s"><stop offset="0" stop-color="#000" stop-opacity=".34"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient><linearGradient id="h" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".22"/><stop offset=".6" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".16"/></linearGradient></defs><rect width="400" height="400" fill="url(#g)"/>${body}</svg>`);
const shadow = (y, rx) => `<ellipse cx="200" cy="${y}" rx="${rx}" ry="16" fill="url(#s)"/>`;
const lit = (d, fill) => `<path d="${d}" fill="${fill}"/><path d="${d}" fill="url(#h)"/>`;

const SHAPES = {
  sneaker: (a, b, c) => shadow(290, 170) +
    lit("M52 252C50 214 62 170 84 160c14-6 22 16 48 14 22-2 30-30 50-30 14 0 30 26 62 46 34 20 80 24 100 42 10 9 12 18 10 26H56z", a) +
    lit("M84 160c-16 8-30 44-32 92l66 2c-4-36-14-72-34-94z", b) +
    lit("M250 194c36 18 76 22 94 38 8 8 10 14 10 22l-78-1c-4-25-12-42-26-59z", b) +
    `<path d="M112 250c36-8 80-20 124-52l16 14c-36 30-86 46-136 46z" fill="${b}"/><path d="M168 172l28-10M188 186l28-11M208 200l28-12" stroke="${c}" stroke-width="9" stroke-linecap="round"/>` +
    lit("M50 250h306c4 24-8 34-30 36H86c-26-1-37-12-36-36z", c) + `<path d="M62 268h284" stroke="#000" stroke-opacity=".14" stroke-width="3"/>`,
  boot: (a, b, c) => shadow(318, 160) +
    lit("M110 96h96c2 62 14 92 52 112 34 18 82 20 90 62l2 14H100z", a) +
    lit("M110 96h96l2 30h-98z", b) + `<path d="M196 150h-40M204 176h-40M220 200h-40" stroke="${c}" stroke-width="9" stroke-linecap="round"/>` +
    lit("M96 282h256c2 24-10 34-30 34H122c-22 0-30-12-26-34z", c),
  slide: (a, b, c) => shadow(296, 168) + lit("M48 250c60-10 110-14 180-10 60 3 110 8 124 22 6 24-14 32-40 32H86c-30 0-46-20-38-44z", c) +
    lit("M128 246c8-62 40-92 92-90 46 2 72 30 80 92-60-10-112-10-172-2z", a) + `<path d="M150 214c34-16 92-18 128-2" stroke="${b}" stroke-width="16" fill="none" stroke-linecap="round"/>`,
  tee: (a, b) => shadow(352, 120) + lit("M140 62l-78 38-22 76 52 18 12-30v174h192V164l12 30 52-18-22-76-78-38c-10 22-30 34-60 34s-50-12-60-34z", a) +
    `<path d="M140 62c10 22 30 34 60 34s50-12 60-34" fill="none" stroke="${b}" stroke-width="12"/><rect x="232" y="142" width="34" height="34" rx="17" fill="${b}"/>`,
  hoodie: (a, b) => shadow(354, 124) + lit("M140 80c6-54 114-54 120 0l66 34 32 190-48 8-18-112v138H108V200l-18 112-48-8 32-190z", a) +
    lit("M140 80c6-54 114-54 120 0-8 40-34 62-60 62s-52-22-60-62z", b) + `<path d="M134 262h132l18 56H116z" fill="#000" opacity=".16"/><path d="M180 136v56M220 136v56" stroke="${b}" stroke-width="7" stroke-linecap="round"/>`,
  jacket: (a, b, c) => SHAPES.hoodie(a, b) + `<path d="M200 140v198" stroke="${c}" stroke-width="6"/>`,
  pants: (a, b) => shadow(362, 110) + lit("M128 56h144l22 298h-64l-30-200-30 200h-64z", a) + lit("M128 56h144l2 28H126z", b) + `<path d="M200 84v70M140 120c14 2 24-4 30-26M260 120c-14 2-24-4-30-26" stroke="#000" stroke-opacity=".22" stroke-width="4" fill="none"/>`,
  shorts: (a, b) => shadow(312, 130) + lit("M118 96h164l30 200h-86l-26-96-26 96H88z", a) + lit("M118 96h164l4 30H114z", b),
  cap: (a, b, c) => shadow(304, 150) + lit("M70 240c0-80 52-128 124-128s112 46 118 128c-80-18-160-18-242 0z", a) +
    lit("M236 232c60-6 112 10 128 36 2 12-10 16-22 12-30-12-72-20-118-18z", b) + `<path d="M194 112c-26 26-40 66-42 118M194 112c34 24 52 62 56 118" stroke="#000" stroke-opacity=".18" stroke-width="3" fill="none"/><circle cx="194" cy="112" r="9" fill="${b}"/><circle cx="160" cy="188" r="16" fill="${c}"/>`,
  beanie: (a, b) => shadow(324, 120) + lit("M106 270c-6-110 34-170 94-170s100 60 94 170z", a) + lit("M96 254h208v58H96z", b) + `<circle cx="200" cy="92" r="24" fill="${b}"/>`,
  bag: (a, b, c) => shadow(334, 140) + `<path d="M150 148c0-86 100-86 100 0" fill="none" stroke="${b}" stroke-width="16"/>` + lit("M92 142h216l20 180c0 8-6 12-14 12H86c-8 0-14-4-14-12z", a) + lit("M122 232h156v62H122z", b) + `<rect x="184" y="222" width="32" height="14" rx="4" fill="${c}"/>`,
  belt: (a, b, c) => shadow(300, 130) + `<circle cx="200" cy="196" r="92" fill="none" stroke="${a}" stroke-width="42"/><circle cx="200" cy="196" r="92" fill="none" stroke="#000" stroke-opacity=".2" stroke-width="4" stroke-dasharray="3 12"/><rect x="164" y="262" width="72" height="54" rx="8" fill="none" stroke="${c}" stroke-width="12"/>`,
  watch: (a, b, c) => shadow(344, 90) + lit("M166 50h68l6 90h-80zM160 260h80l-6 90h-68z", a) + `<circle cx="200" cy="200" r="84" fill="${c}"/><circle cx="200" cy="200" r="66" fill="${b}"/><path d="M200 156v44l30 18" stroke="${c}" stroke-width="8" fill="none" stroke-linecap="round"/>`,
  perfume: (a, b, c) => shadow(342, 100) + `<rect x="170" y="66" width="60" height="58" rx="8" fill="${c}"/><rect x="182" y="120" width="36" height="26" fill="#b9bcc2"/>` +
    lit("M128 146h144c12 0 20 8 20 20v150c0 12-8 20-20 20H128c-12 0-20-8-20-20V166c0-12 8-20 20-20z", a) + `<rect x="140" y="208" width="120" height="70" rx="4" fill="#f4efe6" opacity=".92"/><path d="M162 234h76M176 252h48" stroke="${b}" stroke-width="7" stroke-linecap="round"/><path d="M128 164v150" stroke="#fff" stroke-opacity=".35" stroke-width="10" stroke-linecap="round"/>`,
};
const INKS = [["#e8632b", "#1f2430", "#f2efe9"], ["#f1ede4", "#2e6f5e", "#d8d3c8"], ["#2d4a7a", "#e9e4d8", "#f4f1ea"], ["#22242a", "#c9a15a", "#e8e5de"], ["#a3332f", "#f1e9dc", "#24262c"], ["#7d8b6f", "#2b2d31", "#efeadf"], ["#c9b79c", "#4a3b31", "#fbf8f2"], ["#5b6470", "#e4e7ea", "#1c1e23"]];
export function photo(shape, i) {
  const [a, b, c] = INKS[i % INKS.length];
  const darkInk = parseInt(a.slice(1, 3), 16) < 100;
  const bg = (darkInk ? LIGHT : i % 3 === 0 ? DARK : LIGHT)[i % 4];
  return svg(bg, (SHAPES[shape] || SHAPES.sneaker)(a, b, c));
}
