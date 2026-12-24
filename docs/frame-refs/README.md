# Frame references — the WhatsApp group frame's safe area (Junid, 1 Dec 2026)

Junid's approved examples of the group-photo frame (copied from marathon-photo-service
`assets/frame-v2/`), all 1086 × 1448 (3:4):

| file | product | product's lowest point | stand / plinth foot | size block starts |
|---|---|---|---|---|
| `ref-sizes-boot.png` | Adidas boot on the plinth | **63.9 %** (the studs) | ~78 % (plinth) | **84.6 %** ("AVAILABLE SIZES") |
| `ref-sizes-tracksuit.png` | Nike tracksuit on the T-bar | **75.6 %** (trouser cuffs, IS-Net outline) | ~84 % (stand foot) | **86.3 %** |
| `ref-free-size-cap.png` | cap, FREE SIZE | — | — | ~87.2 % (the pill) |

How: the tracksuit's lowest point from the rembg IS-Net outline (`~/.u2net/isnet-general-use.onnx`); the boot's
from the lowest saturated (non-plinth) row in the centre 80 %; the size block from the first near-white text row
below 80 % of the height.

**FRAME_SAFE_BOTTOM = 0.22**: the product must end above 78 % of a 3:4 photo. Every reference product ends above that
line, and it leaves ≥ 6.6 % of the card (~96 px on 1448) before the earliest size block. A stand or plinth may go
below the line (as in both examples); the product may not. The same line is frame v2.1's `clearTop` (0.78).

The constant, the crisp enhancement and the local fix live in `functions/lib/frame-headroom.mjs`, byte for byte the
same file as marathon-photo-service `src/frame-headroom.mjs` (both repos' tests pin its sha256).
