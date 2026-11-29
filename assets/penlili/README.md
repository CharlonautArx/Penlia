# Penlili source assets

## Shape and material

The supplied expression illustration is the primary reference. The turnaround is a check for garment and body volume. The mascot has an asymmetric cheek modeled in the head mesh, solid folded ears, rounded hands and feet, and a technical jacket with a separate lined hood, clothing panels, pocket seams, cuffs, studs and zipper. The mobile irises combine textured radial crystalline fibers with convex lens geometry and distinct catchlights. The three hair colors occupy separate translucency channels in a precomputed 3D density field. The WebGL shader ray marches that field, with real-time deformation, color mixing and an opaque scene gradient to keep WebView composition from darkening the transparent edges. The floating speech mark and color strokes have their own geometry. The original reference images were visible in the conversation. Their original files were unavailable on disk and are absent from this directory.

- **penlili.blend** is the editable source scene with a linked armature, shape keys, NLA tracks, optical volume materials and a turnaround studio. Unmute an NLA track for manual retiming or edit its Action. A shader and volume preview in Blender differ slightly from the mobile renderer.
- **penlili.glb** is the lower-density skinned glTF 2.0 export with one skeleton, 14 authored motion clips, 12 named facial morph targets spread over the head and eye parts, and a packed procedural iris texture.
- **mobile.html** is generated and packages the glTF bytes and the Three.js renderer together. The only fetchable resources inside the WebView are locally created blobs. The system WebView does the GPU rendering and presents an accessible fallback if context creation fails. See the versioned license notices in this directory.

No third-party character models, stock audio or external assets are used. The brand symbols are traced as paths from the supplied Penlili design. Sound is synthesized locally when the optional setting is enabled.

## Reproduce

From the root, using Blender 4.3.2 and Node 24:

```sh
npm ci
blender -b --factory-startup --python-exit-code 1 --python scripts/penlili/model.py -- assets/penlili
blender -b --factory-startup --python-exit-code 1 --python scripts/penlili/model.py -- assets/penlili --mobile
npm run build:penlili
npm run typecheck
node --test --test-isolation=none tests/*.test.mjs
```

Lightweight mode lowers the render target and optical sampling budget. It can be selected in the rules sheet and is also applied automatically after a slow frame window. The focus, background and reduced-motion controls are in `src/features/pet/penlili/Stage.native.tsx`. The shader, iris highlight response, hit testing, sound synthesis and motion mixer are in `scripts/penlili/viewer.js`.

The isolated preview package is `app.penlia.mobile.liquidglass.penlili`. Its Android release workflow verifies the signature, ABI, package, exact bundled model viewer and original startup artwork. The prior voice preview and the formal version use independent data stores.

## Chat energy and interaction

The native pet page retains shared naming and stored pet data. The pet module consumes only the demo message event ID, direction and timestamp. It removes legacy stored message fingerprints during migration. Unique events and two-sided exchanges are capped by a two-minute cooldown, four grants per rolling day and a maximum balance of 99. Feeding writes the balance and a bounded operation-ID ledger together before playing the response. A storage failure leaves the balance unchanged. No decay, notification, streak or paid feed is present.

The current delivery is the existing isolated on-device demo. A future online integration must authorize the same friend pair on the server, deduplicate by message and operation ID, and debit the balance atomically. Benchmarks from the emulator or software-rendered browser do not establish physical-device frame rates or battery usage.
