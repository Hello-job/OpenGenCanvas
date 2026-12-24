# 第三方许可与分发范围

[MIT 许可证](LICENSE)适用于 OpenGenCanvas 贡献者有权授权的项目代码。随项目提供的第三方作品保留原有版权与许可。模型服务、商标、示例素材和第三方依赖的使用权不随项目代码一并授予。

## 创作技能

项目保留完整的[技能目录](apps/server/internal/agent/skills/catalog.json)。其中包含第三方导入的技能、提示词、参考文件、示例、脚本和素材。根目录的 MIT 许可不覆盖这些第三方内容。

- [导入记录](apps/server/internal/agent/skills/provenance.json)列出来源、版本及文件校验值。[技能文档](docs/creative-skills.md)和[封面记录](docs/skill-cover-sources.json)提供补充来源信息。
- 请查看各技能目录内的 LICENSE、NOTICE、来源说明和所依赖组件的条款。部分目录没有附带许可文件，来源记录本身不构成授权。复制、修改、商用或再分发这些内容前需另行确认权限。
- [动效模板的说明](apps/server/internal/agent/skills/editable-product-motion-films/references/provenance.md)对演示角色、字体和动画库另有规定。演示专用形象仅供原始示例和兼容使用，制作宣传片请使用原创或已获授权的角色。

## 组件与素材

- [第三方声明目录](docs/licenses/)收录了使用或改编的界面组件、图标、媒体处理库和其他组件的许可文本及来源记录。请保留文件中的原作者声明。
- [视频处理说明](apps/web/public/third-party/ffmpeg-notice.txt)列出了浏览器端 FFmpeg 的版本、上游源码和构建方式。封装库使用 [MIT](apps/web/public/third-party/ffmpeg-wasm-MIT.txt)，按需加载的核心使用 [GPL-2.0-or-later](apps/web/public/third-party/ffmpeg-core-GPL-2.0.txt)。分发含该核心的构建产物时请单独核对相应源码和许可要求。
- 浏览器端的人脸检测使用 MediaPipe Tasks Vision，随附 [Apache 2.0 许可](apps/web/public/third-party/mediapipe-Apache-2.0.txt)。
- [Draco 解码器](apps/web/public/studio/draco/LICENSE)保留上游许可。供应商和模型图标用于标识对应的接入服务，各品牌名称及标识归相应权利人所有。
- [导演台模型](apps/web/public/director-assets/SOURCES.md)、[3D 工作室](apps/web/public/studio/licenses/SOURCES.md)和[超分辨率模型](apps/web/public/video-models/ESPCN-NOTICE.txt)分别保留来源说明。使用示例作品、品牌图标或自带模型前请核对对应的授权范围。
- 安装或构建时获取的其他依赖以各自版本附带的许可为准。对应版本见 [pnpm 锁文件](pnpm-lock.yaml)和 [Go 模块清单](apps/server/go.mod)。
