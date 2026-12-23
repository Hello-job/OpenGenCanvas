# AffectUI Gradient Floor 实现分析与独立复刻

研究日期：2026-11-06。用户指定 Craft Anything Deep 模式；会话确认 `analysis_mode=deep`。分析对象为[公开页面](https://www.affectui.com/motion/gradient-floor)、浏览器实际加载的 `demo-B-TgH1P-.js` 及其 DOM。没有访问账户或付费源码入口。

## 实现结论（直接观察）

它由 **SVG 路径变形 + 两层模糊合成 + CSS 漂移** 构成，不需要 Canvas、Three.js、WebGL 或视频。

| 层/行为 | 原版实现 |
| --- | --- |
| 彩色层 | SVG path 填充竖直 linearGradient；橙 `#FF7700`、粉 `#FF0055`、蓝 `#0073FF`；色标 0 / 0.302885 / 0.673077 |
| 柔光层 | 第二张 SVG，白色填充、0.8 不透明度，`mix-blend-mode: plus-lighter` |
| 波形变形 | 同一个 requestAnimationFrame 循环重算两条 path 的 `d`；用不同相位的 sin 改变峰谷高度；至少间隔 32ms 更新 |
| 默认周期 | `speed=3`：路径变形周期 3 秒；CSS 漂移独立固定为 2.5 秒 |
| 横向漂移 | 两层分别 translate + scale，ease-in-out，无限循环；白色层移动幅度较小 |
| 尺寸 | `container-type: inline-size` 与 cqw 按容器宽度缩放；贴底、超出裁切、容器需显式高度 |
| 模糊 | SVG 自身以 25% 宽高绘制后放大 4 倍；blur 先除以 4。减小滤镜绘制尺寸可能是性能优化，这是推断，没有性能基准证实 |
| 可访问性 | 装饰层 aria-hidden、pointer-events:none；内容独立置于上层 |
| 节能 | IntersectionObserver 离屏暂停；prefers-reduced-motion 开启时静止 |

静态证据：`ev_38abc8752603b27becc6b6dd33ee9fbd4c978ab86bd1bdf389f1372c372d8e10`。Craft Anything 对完整 4,768 字节预览 chunk 恢复可读代码，覆盖 1/1 输入；输入 SHA-256 为 `5cbbdd239a1b8af4eb4c7fcc7d21fa38e0c08d4cca102868048c38821a7a9848`。

浏览器实际 DOM 也观察到两张 SVG、上述渐变和白色叠加；Web Animations API 读取到两个 2,500ms 的 CSS 动画。初始“CSS 圆角变形”假设已被反证，实际变形的是 SVG 路径。

### 原版 speed=0 的边界

代码中 `speed>0` 只控制 requestAnimationFrame；CSS 动画没有绑定 speed，所以设置 0 仍保留漂移。这与页面“形状保持不动”的描述并非完整静止。本次复刻明确让 `period=0` 和暂停均停止两种运动。

## 独立实现

文件位于 `prototypes/gradient-floor/`，入口 `index.html`，核心 `gradient-floor.js`，使用 Shadow DOM 自定义元素，不新增依赖。以自主生成的 9 个波形锚点和三次曲线绘制起伏，没有复制原组件的 path 坐标或源码。保留双 SVG、渐变、白色加亮、按宽度缩放的模糊、路径变形与漂移的组合原理。

```sh
python3 -m http.server 4187 --bind 127.0.0.1 --directory prototypes/gradient-floor
```

打开 [本地示例](http://127.0.0.1:4187)。支持换色、周期、暂停和深浅主题；组件使用说明见该目录 README。原型和原始研究资料按现有 `.gitignore` 忽略，没有改动产品路由、权限或保存链路。

## 验证范围

- **静态阅读**：Craft Anything Deep 恢复公开预览 chunk，核对 DOM 与动画参数。
- **代码检查**：根 Oxfmt 配置格式化，JS `node --check`，根 Oxlint 配置检查；零依赖静态示例无需生产构建，没有运行全仓库回归。
- **浏览器运行**：动画确实改变 path；暂停及 0 周期停止运动；换色与非法参数拒绝正常；滚出暂停、返回恢复；系统减少动画变更后 path 静止且 CSS 动画数为 0。
- **响应式**：804px 桌面容器及 390px 视口（358px 容器）实测，窄屏文档宽度 390px，无横向溢出；浅色、深色截图已保存；浏览器未报告脚本错误。

原型清单及运行记录证据：`ev_2bbb2ad03ce7fa9824bf5fd3fee76b78937aef8e0d36512260a1a9542425b8a9`。具体断言见 `prototypes/gradient-floor/verification.json`；清单只证明记录与文件的完整性，运行结果来自实际浏览器检查，不将静态分析当作运行证明。

本次交付是同类视觉效果的可运行近似。未做逐像素一致性评分、Safari/Firefox 或真实手机 GPU 性能测试；未接入 React、TanStack Start 或验证 SSR。

## 来源与许可边界

原组件是 Pro。[官方许可页](https://www.affectui.com/license)区分成品使用与组件源码再分发；本次交付使用独立编写的代码，不分发原版组件。仓库已有的 `docs/licenses/affectui-MIT.txt` 属于此前单独核对的组件，不能套用给 Gradient Floor。捕获页面清单证据：`ev_62a5d4baeb256656a9e4d67404532f9111becc2703a69217291cceebcf7b0a87`。

原始资料、Deep 可读恢复、证据账本及 `.cany` 项目位于 `docs/research/gradient-floor/`，均为本地研究产物。完整调查报告与 handoff 同存于该目录。

## 后续产品接入

同日已将独立实现提炼为 `apps/web/src/components/ui/gradient-floor.tsx` 并接入共享 AgentWorkspace，作为打开对话时的短暂底部光晕；当前实现、四组配色和验收范围见 UI 组件记录。上文“未接入 React / SSR”的范围描述属于初版静态原型，不代表后续产品实现状态。
