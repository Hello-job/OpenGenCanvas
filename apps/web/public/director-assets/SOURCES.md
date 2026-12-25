# Director assets

The director desk uses local copies of the three character models referenced by tamen-web.
Keep the notices and verify redistribution rights before public release.

- `ue-mannequin-retopology.glb`: William Luque, UE Mannequin (Retopology). Preserve the accompanying `ue-mannequin-retopology.license.txt` (Sketchfab Standard) with redistributions.
- `characters/xbot.glb`: Mixamo Xbot, bundled by the reference from the Three.js examples. [Adobe Mixamo FAQ](https://helpx.adobe.com/creative-cloud/faq/mixamo-faq.html) and [Mixamo additional terms](https://wwwimages2.adobe.com/content/dam/cc/en/legal/servicetou/Mixamo-Addl-Terms-en_US-20210623.pdf).
- `characters/robot-expressive.glb`: Robot Expressive by Tomás Laulhé (Quaternius), CC0 1.0; modifications by Don McCurdy (facial morph targets, FBX2GLTF conversion and material cleanup). [Three.js upstream source and notice](https://github.com/mrdoob/three.js/tree/dev/examples/models/gltf/RobotExpressive).

The resource library's 128 × 100 WebP thumbnails in `previews/` are local renders. Character bodies, poses and action frames use the credited UE mannequin, the editor's skeleton adjustments and action samples. Prop cards use the built-in geometry. Camera cards show the mannequin and chair through the corresponding camera preset.

## Prop library

The 148 model and thumbnail pairs were copied from the [tamen-web production catalog](https://tamen.neone.com.cn/static/director-desk/props/manifest.json).
The source catalog supplies the names, categories, byte lengths and SHA-256 checksums stored in `src/pages/canvas/director/model-library/prop-catalog.json`. Its entries do not specify a redistribution license.
The app loads the local `props/<category>/<id>.glb` only when used. The villa model is split into two parts to keep each file below 100 MiB. Concatenating part0 and part1 recovers the original byte stream.
