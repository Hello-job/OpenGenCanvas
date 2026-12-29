import type { AgentStep } from '@opengencanvas/client/types/agent'
import { apiErrorMessage } from '@opengencanvas/client/services/api/auth'

const labels: Record<string, string> = {
  director_read_scene: '读取当前场景',
  director_list_assets: '查看可用道具',
  director_prepare_scene: '搭建场景',
  director_apply: '编辑导演场景',
  director_build_model: '构建三维模型',
}
const assets: Record<string, string> = {
  cube: '方体',
  sphere: '球体',
  cylinder: '圆柱',
  chair: '椅子',
  table: '桌子',
  sofa: '沙发',
  crate: '木箱',
  'floor-lamp': '落地灯',
  procedural: '参数人偶',
  'ue4-mannequin': 'UE 人偶',
  xbot: 'Xbot',
  'robot-expressive': '机器人',
}

/** Only public receipt fields become process UI; scene payloads remain private. */
export function directorToolActivity(step: AgentStep, live: boolean) {
  const details = step.result?.details as Record<string, unknown> | undefined
  const working = live && step.outcome === 'pending'
  const failed =
    !!step.result?.isError ||
    ['error', 'interrupted', 'uncertain', 'cancelled'].includes(step.outcome) ||
    (!live && step.outcome === 'pending')
  const options = [details?.props, details?.characters].flatMap((values) =>
    Array.isArray(values) ? values.filter((item): item is string => typeof item === 'string') : [],
  )
  const summary = failed
    ? '未完成'
    : working
      ? '进行中'
      : typeof details?.triangleCount === 'number'
        ? `${details.triangleCount.toLocaleString()} 个三角面`
        : typeof details?.objectCount === 'number'
          ? `${details.objectCount} 个对象`
          : step.name === 'director_list_assets'
            ? `${options.length} 项`
            : '已就绪'
  const detail = step.errorCode
    ? apiErrorMessage(step.errorCode)
    : options.length
      ? options.map((name) => assets[name] ?? name).join(' · ')
      : !working && !failed && ['director_prepare_scene', 'director_apply'].includes(step.name)
        ? '场景结果已就绪'
        : ''
  return {
    id: String(step.id),
    icon: ['director_read_scene', 'director_list_assets'].includes(step.name) ? 'read' : 'write',
    label: labels[step.name] ?? step.name,
    chip: summary,
    pending: working && !failed,
    failed,
    detail: detail ? [{ text: detail }] : [],
  }
}
