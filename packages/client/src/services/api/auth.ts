import { requestErrors } from '../../i18n/messages/request-errors'
import type { CreditConfirmation } from '@opengencanvas/client/types/credits'
import { sessionFetch } from '@opengencanvas/client/services/api/session-fetch'
export const apiErrorMessage = (code: string) => messages[code] || '操作失败，请重试'
export class APIError extends Error {
  constructor(
    public status: number,
    public code: string,
  ) {
    super(apiErrorMessage(code))
  }
}
const messages: Record<string, string> = {
  credit_confirmation_required: '请更新客户端并重新确认积分',
  credit_confirmation_cancelled: '已取消积分确认',
  credit_confirmation_changed: '报价已变化或过期，请重新提交并确认',
  google_not_configured: 'Google 登录尚未配置',
  google_unavailable: 'Google 登录服务暂时不可用，请稍后重试',
  google_invalid_credential: 'Google 登录校验失败，请重试',
  google_challenge_expired: 'Google 登录校验已过期，请重试',
  google_account_not_linked: '此 Google 账号尚未绑定，请先用邮箱密码登录，再在账号管理中绑定',
  google_binding_conflict: '此账号或 Google 账号已有绑定，请先核对并解除原绑定',
  ecommerce_tool_unavailable: '该功能当前不可用，请联系管理员检查模型配置',
  ecommerce_configuration_changed: '功能配置已更新，请重新载入配置后再生成',
  invalid_image_style: '此风格不可用，请重新选择风格',
  image_style_changed: '风格已更新，请重新选择风格',
  feishu_setup_expired: '连接已过期，请重新在飞书中继续',
  feishu_setup_denied: '已取消飞书连接',
  feishu_account_mismatch: '请使用创建应用的同一个飞书账号完成授权',

  feishu_not_configured: '连接加密服务不可用，请联系管理员',
  invalid_feishu_request: '请输入飞书 Docx 或知识库文档链接',
  feishu_reauthorization_required: '飞书授权已失效，请重新连接',
  feishu_additional_authorization_required: '请在飞书应用中开通对应权限，再补充授权',
  feishu_capability_disabled: '请在飞书连接中勾选并保存对应能力',
  feishu_connection_changed: '飞书连接已有变更，请核对连接后重新读取',
  feishu_connection_busy: '飞书授权正在刷新，请稍后重试',
  feishu_unavailable: '飞书服务暂时不可用，请稍后重试',
  feishu_document_forbidden: '没有此文档的读取权限，请核对飞书账号与应用授权',
  feishu_document_unsupported: '当前仅支持 Docx 文档和知识库中的 Docx',
  feishu_document_changed: '读取期间文档发生变化，请重新读取',

  canvas_node_locked: '节点正由其他页面编辑',
  payment_unconfirmed: '支付结果尚未确认，请查单核对',
  statement_invalid: '请核对派发序号、金额、币种、凭证和重复行',
  statement_conflict: '订单或派发无法唯一匹配、状态不符或凭证金额冲突',
  invalid_meter_program:
    '请核对公式和用量来源。预估与预占只能引用请求变量，预估不能高于预占，预占不能超过单次上限。',
  invalid_credit_request: '请检查积分、参数档位和调整原因',
  credit_forbidden: '没有积分管理权限',
  credit_version_changed: '积分或定价已有变更，请重新载入核对',
  credit_run_limit: '本轮剩余额度不足，请减少生成数量或新开一轮调整上限',
  credit_insufficient: '可用积分不足，不能占用在途额度',
  credit_conversation_busy: '有其他对话正在生成，请等回复完成后再试。',
  credit_ledger_inconsistent: '积分账本核对异常，已暂停操作',
  pricing_unavailable: '此模型或参数组合尚未配置有效价格',
  pricing_metered: '按实际 Token 用量计费',
  supplier_price_unavailable: '暂时无法取得供应商账号报价',
  supplier_cost_required: '所选规格须先录入供应商成本',
  invalid_credit_cost_inputs: '请核对费率、币种和报价单位',
  invalid_credit_conversion: '请核对计价货币、积分面值和换算参数',
  provider_catalog_check_failed: '连接验证未通过或已过期，请重新验证 API Key',
  credit_quote_changed: '报价已过期或输入已变更，请重新报价',
  team_resources_unavailable: '此空间尚未开放资源访问',
  scope_feature_unavailable: '此功能暂不支持团队空间',
  scope_not_found: '空间不存在或无权访问',
  scope_forbidden: '没有此空间的操作权限',
  team_archived: '团队已归档，请联系负责人恢复',
  invalid_team_request: '请检查团队名称、成员权限和版本',
  team_version_changed: '团队或成员已有变更，请重新载入核对',
  team_target_unavailable: '账号不可邀请或成员不可用，请核对邮箱与当前成员',
  team_invitation_unavailable: '邀请已失效或无权访问',
  invalid_studio_document: '场景数据不符合要求，请核对参数或 GLB 文件',
  studio_not_found: '项目或素材不存在，或无权访问',
  studio_revision_changed: '场景已有新版本，请保留草稿并重新载入核对',
  studio_sandbox_unavailable: '场景构建器不可用，请联系管理员',
  studio_build_failed: '场景构建失败，请核对代码或调整要求后重试',
  invalid_connector_request: '连接参数无效，请重新发起授权',
  connector_reauthorization_required: '请重新连接，授权外部直接执行',
  external_canvas_conflict: '画布正在编辑或输入已变化，未覆盖当前内容',
  external_execution_blocked: '外部执行未完成，请检查模型配置或账户额度',
  connector_not_found: '连接或授权请求已失效，请重新连接',
  director_inspection_required: '请先读取当前场景和可用道具',
  director_result_already_prepared: '本轮场景结果已准备',
  agent_tool_schema_invalid: '工具定义格式错误，请联系管理员修复。无需修改或重复发送需求。',
  agent_tool_not_allowed: '模型调用了当前任务不支持的工具',
  director_result_invalid: '生成的场景数据不合法，请调整后重试',
  script_native_video_model_required: '请选择支持原生视频和音轨的 Gemini 模型；抽帧备用需手动选择',
  script_native_video_delivery_required: '超过 16 MiB 的原生视频需要配置公网 HTTPS 服务地址',
  script_video_decoder_unavailable: '视频理解服务未安装 FFmpeg，请联系管理员',
  script_video_decode_failed: '视频无法解析或超过 5 分钟，请更换 MP4 视频',
  script_model_not_allowed: '此渠道模型未启用脚本创作，请重新选择',
  invalid_audio_voice: '音色或样本不可用：请核对模型、10 秒到 5 分钟的 MP3/WAV（20 MB 以内）',
  audio_voice_limit: '音色已达 50 个，请先移除不再使用的音色',
  audio_voice_removed: '音色已移除',
  audio_sample_unavailable: '克隆样本无法读取，请重新上传',
  audio_voice_not_found: '音色或样本不存在，或无权访问',
  audio_voice_conflict: '音色已有新版本或请求内容已变化，请重新载入核对',
  invalid_image_outputs: '图片结果不完整或格式不符合要求，请核对生成记录',
  invalid_platform_configuration: '配置不符合要求，请检查字段范围和必填项',
  platform_configuration_changed: '配置已被其他管理员更新，请重新载入核对',
  resource_quota_exceeded: '已达到资源配额，请联系管理员调整',
  platform_rate_limited: '操作过于频繁，请稍后重试',
  provider_circuit_open: '供应商连接暂时熔断，请稍后重试',
  generated_resource_too_large: '生成文件超过平台单文件上限',
  storage_unavailable: '存储服务不可用，请核对配置、密钥和网络',
  storage_test_failed: '存储测试未通过，请核对凭据、Bucket、Region 和读写删除权限',
  invalid_agent_request: '创作请求不符合要求，请检查输入',
  invalid_agent_file: '请上传有效的 PDF、Word（.docx）或 UTF-8 文本文件',
  agent_file_too_large: '文件超过平台大小上限、PDF 超过 100 页，或提取文字超过 32 KiB，请缩小文件',
  agent_file_no_text: '文件没有可读取的文字；扫描 PDF 请先转为可选中文字的文档',
  agent_file_not_found: '附件不存在或无权读取，请重新上传',
  agent_not_found: '创作记录不存在或无权访问',
  agent_session_canvas_mismatch: '会话不属于当前画布，请新建对话',
  agent_session_changed: '会话已有新版本，请核对最新内容后重新发送',
  agent_session_busy: '已有运行正在处理，请等待完成',
  agent_runtime_unavailable: '创作服务未配置，请联系管理员',
  creative_skill_not_found: '技能不存在，请重新选择',
  creative_skill_changed: '技能已有新版本，请刷新并核对后重新发送',
  invalid_skill_style: '风格不属于当前技能，请重新选择',
  skill_style_model_required: '所选风格需要两张参考图，请选择容量足够的图片生成模型',
  skill_style_requires_context: '请刷新画布后重新选择风格',
  invalid_skill_presentation: '请检查技能描述、分类和封面地址',
  skill_presentation_changed: '技能展示配置已被其他管理员修改，请重新加载后核对',
  agent_document_limit: '文档数量或大小超过所选渠道上限，请减少文档或更换模型',
  agent_image_limit:
    '图片数量超过当前模型上限，请减少引用或更换模型；文本模型需要先选择支持参考图的图片生成模型',
  agent_memory_failed: '记忆服务调用失败，当前输出已保留，请检查记忆模型配置',
  agent_memory_unavailable: '记忆服务尚未就绪，请检查后台配置',
  agent_memory_uncertain: '记忆更新结果待核对，未自动重复调用',
  agent_context_limit: '内容已超过当前模型上下文限制，请缩短输入或新建创作',
  agent_output_limit: '本次输出达到已配置的上限，内容未完整返回',
  agent_result_uncertain: '上游结果未知，未自动重发；已保存草稿仍可读取',
  agent_upstream_unauthorized: '推理服务鉴权失败，请联系管理员',
  agent_upstream_rate_limited: '推理服务限流，请稍后主动重试',
  agent_upstream_rejected: '推理服务拒绝请求，请联系管理员核对模型配置',
  agent_worker_interrupted: '运行中断，已保存的草稿仍保留',
  agent_execution_failed: '创作执行失败，已保存的草稿仍保留',
  agent_stopped: '运行已停止',

  invalid_canvas_document: '画布内容或大小不符合保存要求',
  canvas_not_found: '画布不存在或无权访问',
  canvas_revision_changed: '画布已有新版本，未覆盖当前草稿',
  canvas_read_only: '编辑资格已失效，当前草稿已保留',
  invalid_image_generation: '请检查提示词、模型参数和引用素材',
  image_task_not_found: '任务或素材不存在',
  image_request_conflict: '提交内容已变更，请重新确认',
  video_retake_duration_unavailable: '无法确定视频时长，请重新上传带有时长信息的 MP4',
  video_retake_media_unavailable: '无法读取原视频或片段，请检查素材存储后重试',
  video_retake_range_invalid: '请选择原片内 4 至 10 秒的连续片段',
  video_retake_clip_invalid: '剪辑时长或画幅与重拍要求不符，请重新裁剪',
  video_input_delivery_unavailable: '参考视频需要配置公网可访问的 HTTPS 服务地址',
  too_many_image_tasks: '任务过多，请等待已有任务完成',
  upstream_unauthorized: '上游鉴权失败，请检查 API Key 和权限',
  upstream_insufficient_balance: '上游余额不足',
  upstream_rate_limited: '上游请求限流，请稍后重试',
  upstream_invalid_input: '上游拒绝了生成参数',
  upstream_invalid_response: '上游返回格式异常',
  upstream_unavailable: '无法连接上游服务',
  upstream_generation_failed: '上游生成失败',
  upstream_content_rejected: '内容安全审核未通过，请调整提示词或参考图',
  image_task_lookup_unavailable: '上游未返回可查询的任务编号，暂时无法自动核对',
  upstream_audio_failed: '音频生成失败，请检查输入后重试',
  invalid_audio_generation: '请检查音频模式、模型和参数',
  invalid_audio_outputs: '上游音频格式无效或结果不完整',
  audio_archive_unconfirmed: '语音已返回但归档未确认，请先核对任务',
  upstream_task_unknown: '上游状态待确认，正在按原任务继续查询',
  outbound_address_blocked: '连接地址被拦截，请检查地址或代理 DNS',
  outbound_dns_failed: '无法解析上游域名，请检查服务端 DNS',
  outbound_fake_ip: '代理 DNS 返回了虚拟 IP，请配置服务端 DNS 或关闭该域名的 Fake-IP',
  generation_timeout: '任务超时，请核对上游任务',
  generation_cancelled: '任务已取消',
  generation_route_changed: '任务渠道已变更，请重新读取',
  media_cancel_not_supported: '当前上游协议不支持撤单',
  media_recovery_timeout: '上游结果待核对',
  media_recovery_unavailable: '当前任务无法恢复',
  submission_unconfirmed: '提交结果未知，请核对上游任务后再生成',
  image_upload_conflict: '上传内容与原请求不一致，请关闭后重新裁剪',
  invalid_media_asset: '素材格式或大小不支持',
  media_upload_conflict: '上传内容与原请求不一致，请重新打开工具',
  invalid_image_asset: '图片格式或大小不支持',
  image_asset_unavailable: '图片文件暂时无法读取',
  image_download_failed: '图片归档失败',
  invalid_model_configuration: '请检查连接、模型和启用状态',
  model_configuration_changed: '配置已被更新，请刷新后重试',
  model_binding_exists: '此连接已添加该上游模型，请编辑已有配置或使用其他型号',
  model_configuration_not_found: '配置不存在，请刷新',
  model_encryption_unavailable: '模型密钥不可用，请检查服务端配置',
  invalid_credentials: '邮箱或密码不正确',
  unauthorized: '登录已失效，请重新登录',
  forbidden: '没有权限执行此操作',
  invalid_input: requestErrors.invalidInput,
  account_conflict: '账户已存在',
  account_version_conflict: '用户权限已更新，请核对最新状态',
  last_admin: '至少需要保留一位启用的管理员',
  too_many_requests: '操作过于频繁，请稍后再试',
  invalid_or_expired_token: '链接已失效，请重新获取',
  internal_error: '服务暂时不可用，请稍后重试',
}
type Approve = (quote: CreditConfirmation, signal?: AbortSignal) => Promise<boolean>
let approve: Approve | undefined

export function registerCreditConfirmation(handler: Approve) {
  approve = handler
  return () => {
    if (approve === handler) approve = undefined
  }
}

function validConfirmation(value?: CreditConfirmation): value is CreditConfirmation {
  return (
    !!value &&
    typeof value.id === 'string' &&
    /^[a-f0-9-]{36}$/i.test(value.id) &&
    typeof value.amount === 'string' &&
    /^[1-9][0-9]{0,18}$/.test(value.amount) &&
    Number.isSafeInteger(value.count) &&
    value.count > 0 &&
    typeof value.reserveOnly === 'boolean' &&
    (value.runLimit === undefined || /^[1-9][0-9]{0,15}$/.test(value.runLimit)) &&
    (value.remaining === undefined || /^[0-9]{1,16}$/.test(value.remaining)) &&
    Number.isFinite(Date.parse(value.expiresAt))
  )
}

// The shared JSON decoder also returns invalid_input for non-account requests.
function invalidInputMessage(path: string) {
  const endpoint = path.split('?')[0]
  if (/^canvases\/[^/]+\/batch$/.test(endpoint)) return requestErrors.canvasSave
  switch (endpoint) {
    case 'auth/login':
      return requestErrors.login
    case 'auth/forgot-password':
      return requestErrors.email
    case 'auth/password':
    case 'auth/reset-password':
      return requestErrors.password
    default:
      return requestErrors.invalidInput
  }
}

export async function accountRequest<T = void>(
  path: string,
  body?: unknown,
  method = body === undefined ? 'GET' : 'POST',
  options: {
    keepalive?: boolean
    acceptedBody?: boolean
    signal?: AbortSignal
    /** Only for an explicit creation action. Never accept a subsequent price challenge. */
    submitCreation?: boolean
  } = {},
): Promise<T> {
  const { acceptedBody, submitCreation, ...fetchOptions } = options
  const payload =
    method === 'GET' || method === 'HEAD' || body === undefined ? undefined : JSON.stringify(body)
  const page = typeof window === 'undefined' ? undefined : window.location.href
  const send = (approval: string) =>
    sessionFetch(`/api/v1/${path}`, {
      ...fetchOptions,
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      headers:
        method === 'GET'
          ? { 'X-OpenGenCanvas-Credit-Scale': '1000000' }
          : {
              'X-OpenGenCanvas-Credit-Scale': '1000000',
              'Content-Type': 'application/json',
              'X-OpenGenCanvas-Request': '1',
              ...(method === 'POST' ? { 'X-OpenGenCanvas-Credit-Confirmation': approval } : {}),
            },
      body: payload,
    })
  let response = await send(submitCreation ? 'submit' : 'request')
  if (!submitCreation && method === 'POST' && response.status === 409 && approve) {
    const data = (await response
      .clone()
      .json()
      .catch(() => null)) as { error?: string; confirmation?: CreditConfirmation } | null
    if (data?.error === 'credit_confirmation_required' && validConfirmation(data.confirmation)) {
      const handler = approve
      const accepted = await handler(data.confirmation, options.signal)
      if (
        !accepted ||
        handler !== approve ||
        options.signal?.aborted ||
        (page && window.location.href !== page)
      )
        throw new APIError(409, 'credit_confirmation_cancelled')
      response = await send(data.confirmation.id)
      if (
        response.status === 409 &&
        (
          await response
            .clone()
            .json()
            .catch(() => null)
        )?.error === 'credit_confirmation_required'
      )
        throw new APIError(409, 'credit_confirmation_changed')
    }
  }
  if (!response.ok) {
    const data = (await response.json().catch(() => ({ error: 'internal_error' }))) as {
      error: string
      statementRow?: number
    }
    const error = new APIError(response.status, data.error)
    if (data.error === 'invalid_input') error.message = invalidInputMessage(path)
    if (Number.isSafeInteger(data.statementRow))
      error.message = '账单第 ' + data.statementRow + ' 条 · ' + error.message
    throw error
  }
  return response.status === 204 || (response.status === 202 && !acceptedBody)
    ? (undefined as T)
    : (response.json() as Promise<T>)
}
