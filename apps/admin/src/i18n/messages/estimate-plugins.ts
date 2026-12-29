export const estimatePlugins = {
  label: '预估插件',
  disabled: '预估插件已停用',
  edit: (model: string, channel: string) => `预估插件 · ${model} · ${channel}`,
  enable: '启用分档预估',
  scope: '仅影响当前渠道的这个模型。画布按档位显示预估，预占和结算保持不变。',
  off: '停用后，画布显示按用量预估的积分。已保存的档位会保留。',
  failed: '预估插件保存失败',
  stale: '模型、售价或插件配置已更新。请关闭后重新打开，核对最新设置。',
  saving: '保存中…',
  save: '保存',
}
