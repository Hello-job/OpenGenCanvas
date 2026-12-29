export const agentClients = [
  {
    id: 'chatgpt',
    name: 'ChatGPT',
    introduction:
      '在 ChatGPT 中接着这张画布聊创意、完善提示词，或生成图片和视频。OpenGenCanvas 会执行你确认的创作需求，并把生成结果保存回当前画布。',
    connection:
      '首次使用，在 ChatGPT 桌面端的「设置 → MCP servers」添加 opengencanvas，选择 Streamable HTTP 并填入下方地址，再在浏览器中登录 OpenGenCanvas、授权账号。已连接过可以直接继续。',
    continuation:
      '点击「在 ChatGPT 打开」会预填当前画布提示词。使用网页版时，先复制提示词，再打开网页版粘贴。检查画布名称后手动发送，让 ChatGPT 先读取画布。',
    localNotice:
      '当前地址是本机服务，可在同一台电脑的 ChatGPT 桌面端接入；网页版需要云端可访问的 HTTPS 服务地址。',
    icon: '/model-icons/openai.svg',
    helpUrl: 'https://developers.openai.com/api/docs/guides/custom-mcp-server',
  },
  {
    id: 'claude',
    name: 'Claude',
    introduction:
      '把这张画布交给 Claude 或 Claude Code 继续创作。你可以让它结合已有内容完善方案、生成配图或视频，完成后回到 OpenGenCanvas 继续编辑。',
    connection:
      '首次使用，在 Claude 的「自定义 → 连接器」添加 OpenGenCanvas 自定义连接器，填入 MCP 地址并选择自动注册，再登录授权。Claude Code 可复制「接入帮助」中的命令添加服务。',
    continuation:
      '选择「在 Claude 打开」或「在 Claude Code 打开」，当前画布提示词会放进输入框。确认目标画布后手动发送；客户端未打开时，也可以复制提示词自行粘贴。',
    localNotice:
      '当前是本机服务地址，请使用同机 Claude Code；Claude 的远程连接器由云端访问，需要公网可达的 HTTPS 地址。',
    icon: '/model-icons/claude.svg',
    helpUrl:
      'https://support.claude.com/en/articles/11175166-getting-started-with-custom-connectors-using-remote-mcp',
  },
  {
    id: 'workbuddy',
    name: 'WorkBuddy',
    introduction:
      '在 WorkBuddy 的办公对话里调用 OpenGenCanvas，为方案、文档或演示制作图片和视频。创作需求在 WorkBuddy 中提出，生成结果保存到这张 OpenGenCanvas 画布。',
    connection:
      '首次使用，进入 WorkBuddy 的「连接器 → 自定义连接器 → MCP 服务管理」，粘贴「接入帮助」中的 MCP 配置，保存并信任服务，再点击连接、登录 OpenGenCanvas 完成账号授权。',
    continuation:
      '复制当前画布提示词，回到 WorkBuddy 客户端的对话中粘贴并发送，先检查连接和目标画布。「打开 WorkBuddy」前往官网，可用于下载或进入 WorkBuddy。',
    localNotice:
      '当前地址只在本机可用。若 WorkBuddy 使用云端认证或云端执行，需要改用公网可访问的 HTTPS 地址。',
    icon: '/agent-clients/workbuddy.svg',
    helpUrl: 'https://docs.ardot.tencent.com/ardot-mcp/ide-integration.html',
  },
  {
    id: 'other',
    name: '更多 Agent',
    introduction:
      '支持 MCP HTTP 和 OAuth 授权的客户端，都可以通过同一个 OpenGenCanvas 服务接入。连接后可读取你的画布，把创作任务交给 OpenGenCanvas 执行，并查看生成与保存结果。',
    connection:
      '在客户端的 MCP 设置中添加 opengencanvas，填入下方服务地址，或复制「接入帮助」中的通用 HTTP 配置。具体字段以该客户端为准，然后在浏览器中登录 OpenGenCanvas 授权账号。',
    continuation:
      '复制当前画布提示词，在已启用 OpenGenCanvas 工具的对话中粘贴并手动发送。先确认客户端读到正确的画布；切换其他画布时，在聊天中明确指定名称或画布 ID 即可。',
    localNotice:
      '当前是本机服务地址，只适合同机可访问本地服务的客户端；云端 Agent 需要公网可访问的 HTTPS 地址。',
    icon: null,
    helpUrl: 'https://modelcontextprotocol.io/docs/learn/client-concepts',
  },
] as const

export type AgentClientId = (typeof agentClients)[number]['id']
