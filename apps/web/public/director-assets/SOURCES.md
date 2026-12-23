# Director assets

The original assets were referenced by the `3d-director-desk/public/models` reference. This distribution ships the CC0 robot and procedural figures. Neither the standalone UE mannequin nor the Xbot mesh is included. Credits for historical renders and compatibility follow.

- `ue-mannequin-retopology.glb`: William Luque, UE Mannequin (Retopology). Preserve the accompanying `ue-mannequin-retopology.license.txt` (Sketchfab Standard) with redistributions.
- `characters/xbot.glb`: Mixamo Xbot, bundled by the reference from the Three.js examples. [Adobe Mixamo FAQ](https://helpx.adobe.com/creative-cloud/faq/mixamo-faq.html) and [Mixamo additional terms](https://wwwimages2.adobe.com/content/dam/cc/en/legal/servicetou/Mixamo-Addl-Terms-en_US-20210623.pdf). The original mesh is not included.
- `characters/robot-expressive.glb`: Robot Expressive by Tomás Laulhé (Quaternius), CC0 1.0; modifications by Don McCurdy (facial morph targets, FBX2GLTF conversion and material cleanup). [Three.js upstream source and notice](https://github.com/mrdoob/three.js/tree/dev/examples/models/gltf/RobotExpressive).

Built-in props and procedural figures are rendered from code-defined geometry. No external model CDN is needed at runtime.

The resource library's 128 × 100 WebP thumbnails in `previews/` are local renders. Character bodies, poses and action frames use the credited UE mannequin, the editor's skeleton adjustments and action samples. Prop cards use the built-in geometry. Camera cards show the mannequin and chair through the corresponding camera preset.
