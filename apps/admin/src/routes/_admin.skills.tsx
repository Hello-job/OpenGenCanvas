import { createFileRoute } from '@tanstack/react-router'
import { CreativeSkillsAdmin } from '@/pages/admin/creative-skills/creative-skills-page'

export const Route = createFileRoute('/_admin/skills')({ component: CreativeSkillsAdmin })
