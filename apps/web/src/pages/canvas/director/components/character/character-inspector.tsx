import { Tabs, TabsContent, TabsList, TabsTrigger } from '@opengencanvas/ui/components/ui/beui/tabs'

import type { DirectorSceneObject } from '@/types/director'
import { DirectorCharacterActionTab } from '@/pages/canvas/director/components/character/character-action-tab'
import { DirectorCharacterPoseTab } from '@/pages/canvas/director/components/character/character-pose-tab'
import { DirectorCharacterPropertiesTab } from '@/pages/canvas/director/components/character/character-properties-tab'
import {
  useDirectorDeskSessionStore,
  type DirectorCharacterInspectorTab,
} from '@/pages/canvas/director/store/director-session'

export function DirectorCharacterInspector({ character }: { character: DirectorSceneObject }) {
  const activeTab = useDirectorDeskSessionStore((state) => state.characterInspectorTab)
  const setActiveTab = useDirectorDeskSessionStore((state) => state.setCharacterInspectorTab)

  return (
    <Tabs
      variant="segment"
      value={activeTab}
      onValueChange={(value) => setActiveTab(value as DirectorCharacterInspectorTab)}
    >
      <TabsList className="mx-3 mt-3 grid w-[calc(100%-1.5rem)] grid-cols-3 bg-transparent">
        <TabsTrigger
          value="properties"
          className="h-8 w-full rounded-lg px-2 py-0 text-sm text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 aria-selected:text-contrast"
          indicatorClassName="rounded-lg bg-contrast/10"
        >
          属性
        </TabsTrigger>
        <TabsTrigger
          value="pose"
          className="h-8 w-full rounded-lg px-2 py-0 text-sm text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 aria-selected:text-contrast"
          indicatorClassName="rounded-lg bg-contrast/10"
        >
          姿势
        </TabsTrigger>
        <TabsTrigger
          value="action"
          className="h-8 w-full rounded-lg px-2 py-0 text-sm text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 aria-selected:text-contrast"
          indicatorClassName="rounded-lg bg-contrast/10"
        >
          动作
        </TabsTrigger>
      </TabsList>
      <TabsContent value="properties" className="mt-0">
        <DirectorCharacterPropertiesTab character={character} />
      </TabsContent>
      <TabsContent value="pose" className="mt-0">
        <DirectorCharacterPoseTab character={character} />
      </TabsContent>
      <TabsContent value="action" className="mt-0">
        <DirectorCharacterActionTab character={character} />
      </TabsContent>
    </Tabs>
  )
}
