# The Concrete TV's pillars

The pictures behind the Concrete order board are rendered from a small 3D scene (no
photo, no paid generation). To make them again, from the repository root:

    blender -b -P scripts/tv/concrete-pillars/scene.py -- on  /tmp/on.png  100 72     # Blender 4.5 LTS, free; about 75 s each on an M4
    blender -b -P scripts/tv/concrete-pillars/scene.py -- off /tmp/off.png 100 72
    node scripts/tv/concrete-pillars/cut.mjs /tmp/off.png /tmp/on.png

`scene.py` needs `inter/extras/ttf/Inter-SemiBold.ttf` (Inter 4.1, SIL Open Font License) beside it
and `ffmpeg`. `geom.json` is where everything stands; `src/components/tv/concretePillars.js`
holds the same numbers so the live order numbers lie in the stone. Change both or neither
(`concretePillars.test.js` checks that they agree).
