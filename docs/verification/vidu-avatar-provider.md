# Vidu S2 数字人接入

后台在媒体供应商中选择「Vidu 官方」，配置 Key，测试连接后发布「Vidu S2 数字人」。连接测试仅查询账户余额。启用后，数字人创作页读取已发布模型的 ID、修订及可用分辨率；普通视频生成和 Agent 媒体目录独立筛选。连接和供后续渲染使用的任务快照沿用加密存储。[Vidu 账户查询](https://platform.vidu.com/docs/api-reference/task-management/account-balance)

模型模板为 `vidu:s2-avatar`，修订为 `vidu-s2-avatar-v1`。上传的单人肖像支持 PNG、JPEG、WebP。配音可选用角色台词与系统音色，也可以直接使用 MP3 或 WAV 音频。模型支持 540p、720p，初始值 540p。填写动作时作为开场第 0 到 1 秒的一段动作指令；留空由模型根据配音生成动作。输出优先存档供应商返回的带标识版本。供应商结果地址有效期为 24 小时。[Vidu S2 离线数字人接口](https://platform.vidu.com/vidu-stream/doc/s2-avatar/async/parameters)

六个中文音色取自官方离线模式清单。当前清单公开了标识和名称，未提供这些音色的可访问试听文件，声音选项省略试听地址。[官方音色列表](https://platform.vidu.com/vidu-stream/doc/voice-list)

平台出售给用户的价格由管理员按次设置，可按分辨率分档。供应商以输入音频或实际合成语音的时长向上取整，每秒计 1 个 Vidu 积分。启用任务计费记录后，供应商查询回执中的实际积分与时长存入独立账单（`currency=VIDU_CREDIT`、`durationSeconds`）。管理员可查实际用量，用户仍按提交时冻结的按次售价结算。[Vidu 计费说明](https://platform.vidu.com/vidu-stream/doc/s2-avatar/async/parameters)

适配器通过模拟 HTTP 传输验证了两种生成请求、动作格式、Token 鉴权、无费用连接测试、任务 ID、真实查询格式、进度、审核失败、产物地址校验和供应商用量解析。未使用真实供应商凭据或验证真人口型效果。真实数据库、正式路由和素材存储的验证见本次数字人交付记录。
