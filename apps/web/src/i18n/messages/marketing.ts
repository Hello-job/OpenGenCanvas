import { productTools } from '@opengencanvas/client/lib/product-set/tools'

export const productTabs = [
  {
    id: 'creative-suite',
    label: 'Creative Suite',
    title: 'From a first image to a finished shot',
    description:
      'Create an image, try a new camera angle, then use the result as the first frame of a video.',
    cta: 'Watch the demo',
    href: '#products',
    items: [
      {
        name: 'Image',
        icon: 'images',
        description: 'Combine a prompt with reference images and compare variations.',
        clip: 'product',
      },
      {
        name: 'Video',
        icon: 'video',
        description: 'Turn a still into a moving shot or extend a clip.',
        clip: 'fashion',
      },
      {
        name: '3D',
        icon: '3d',
        description: 'Arrange the scene and preview the camera move in the director’s studio.',
        clip: 'architecture',
      },
      {
        name: 'Canvas',
        icon: 'canvas',
        description: 'Connect text, image and video nodes to trace each step of a project.',
        clip: 'collage',
      },
    ],
  },
  {
    id: 'canvas',
    label: 'Canvas',
    title: 'Keep your references close',
    description: 'Build a storyboard from text, images and video on the OpenGenCanvas canvas.',
    cta: 'Open canvas',
    href: '/canvas',
    items: [
      {
        name: 'References',
        icon: 'images',
        description: 'Use images from your assets as visual references.',
        clip: 'scene',
      },
      {
        name: 'Branches',
        icon: 'canvas',
        description: 'Try different directions from the same starting point.',
        clip: 'architecture',
      },
      {
        name: 'Shots',
        icon: 'video',
        description: 'Compare takes side by side before choosing a direction.',
        clip: 'fashion',
      },
    ],
  },
  {
    id: 'connections',
    label: 'MCP',
    title: 'Use OpenGenCanvas from your AI client',
    description:
      'Connect a compatible client to OpenGenCanvas Agent through MCP and authorize it with your account.',
    cta: 'Manage connections',
    href: '/connections',
    items: [
      {
        name: 'Connect',
        icon: 'code',
        description: 'Find the server address and setup instructions in Connections.',
        clip: 'architecture',
      },
      {
        name: 'Delegate',
        icon: 'play',
        description: 'Send a brief to OpenGenCanvas Agent and follow the task from your client.',
        clip: 'collage',
      },
      {
        name: 'Access',
        icon: 'history',
        description: 'Review authorized clients and disconnect them when you finish.',
        clip: 'scene',
      },
    ],
  },
  {
    id: 'agents',
    label: 'Agent',
    title: 'Work with OpenGenCanvas Agent',
    description:
      'Share a brief and references. Develop a shot list, refine an idea or continue on the canvas.',
    cta: 'Open OpenGenCanvas Agent',
    href: '/agent',
    items: [
      {
        name: 'Briefs',
        icon: 'book',
        description: 'Start with a few lines or attach a document.',
        clip: 'collage',
      },
      {
        name: 'Creative skills',
        icon: 'play',
        description: 'Choose a skill for a storyboard, a product shoot or a campaign.',
        clip: 'fashion',
      },
      {
        name: 'Conversations',
        icon: 'history',
        description: 'Return to a previous conversation and refine the draft.',
        clip: 'beauty',
      },
    ],
  },
  {
    id: 'products',
    label: 'Product visuals',
    title: 'Create a product range',
    description: 'Start with a product photo and prepare a set of images for your store.',
    cta: 'Create a product set',
    href: '/tools/product-set',
    items: [
      {
        name: 'Product shots',
        icon: 'images',
        description: 'Plan close-ups, product views and lifestyle scenes.',
        clip: 'beauty',
      },
      {
        name: 'Retouching',
        icon: 'images',
        description: 'Refine color, texture and reflections.',
        clip: 'product',
      },
      {
        name: 'Detail pages',
        icon: 'canvas',
        description: 'Combine features, specifications and images on a single page.',
        clip: 'collage',
      },
    ],
  },
  {
    id: 'assets',
    label: 'Assets',
    title: 'Build your own library',
    description: 'Keep uploaded references and generated media in your OpenGenCanvas workspace.',
    cta: 'Browse assets',
    href: '/assets',
    items: [
      {
        name: 'Images',
        icon: 'images',
        description: 'Reuse an image as a reference for the next shot.',
        clip: 'scene',
      },
      {
        name: 'Videos',
        icon: 'video',
        description: 'Find clips from previous generations.',
        clip: 'fashion',
      },
      {
        name: 'Team assets',
        icon: 'canvas',
        description: 'Share materials in the team workspace.',
        clip: 'product',
      },
    ],
  },
]
export const tools = [
  {
    name: 'AI Image Generator',
    description: 'Generate images from a prompt and references',
    category: 'Image',
    icon: 'images',
    href: '/tools/image-generator',
    featured: true,
  },
  {
    name: 'Video Generator',
    description: 'Create videos from text, images or both',
    category: 'Video',
    icon: 'video',
    href: '/tools/video-generator',
    featured: true,
  },
  {
    name: 'Image Upscaler',
    description: 'Enlarge an image and enhance detail',
    category: 'Image',
    icon: 'expand',
    href: '/ai-tools?tool=enhance',
    featured: true,
  },
  {
    name: 'Image Editor',
    description: 'Retouch product photos',
    category: 'Image',
    icon: 'edit',
    href: '/tools/product-retouch',
    featured: true,
  },
  {
    name: 'Background Remover',
    description: 'Isolate a subject from the background',
    category: 'Image',
    icon: 'images',
    href: '/ai-tools?tool=cutout',
    featured: true,
  },
  {
    name: 'Image Extender',
    description: 'Extend a scene beyond its frame',
    category: 'Image',
    icon: 'expand',
    href: '/ai-tools?tool=expand',
    featured: false,
  },
  {
    name: 'Image Resize',
    description: 'Prepare images for a new format',
    category: 'Image',
    icon: 'expand',
    href: '/tools/image-resize',
    featured: false,
  },
  {
    name: 'Video Editor',
    description: 'Edit a clip with a prompt',
    category: 'Video',
    icon: 'edit',
    href: '/tools/video-generator?workflow=edit',
    featured: false,
  },
  {
    name: 'Video Retake',
    description: 'Reshoot part of a clip',
    category: 'Video',
    icon: 'video',
    href: '/tools/video-generator?workflow=retake',
    featured: false,
  },
  {
    name: 'Clip Editor',
    description: 'Trim a video to a selected range',
    category: 'Video',
    icon: 'video',
    href: '/tools/video-generator?workflow=trim',
    featured: false,
  },
  {
    name: 'Audio on canvas',
    description: 'Work with voice, music and sound effects in audio nodes',
    category: 'Audio',
    icon: 'headphones',
    href: '/canvas',
    featured: true,
  },
  {
    name: 'Change camera angle',
    description: 'Reframe an image from a new angle',
    category: '3D',
    icon: 'video',
    href: '/ai-tools?tool=multi-angle',
    featured: true,
  },
  {
    name: '3D Scenes',
    description: 'Stage a scene and plan camera moves',
    category: '3D',
    icon: '3d',
    href: '/studio',
    featured: false,
  },
]
export const categories = ['Featured', ...new Set(tools.map((tool) => tool.category))]
export const quickActions = [
  { name: 'Create image', href: '/tools/image-generator', icon: 'Image' },
  { name: 'Edit image', href: '/tools/product-retouch', icon: 'Image' },
  { name: 'Image Upscaler', href: '/ai-tools?tool=enhance', icon: 'Image' },
  { name: 'Open canvas', href: '/canvas', icon: 'Workflow' },
  { name: 'Create video', href: '/tools/video-generator', icon: 'Video' },
  { name: 'OpenGenCanvas Agent', href: '/agent', icon: 'Box' },
  { name: 'Explore creative skills', href: '/explore', icon: 'Image' },
] as const
export const publicNavigation = [
  ['文生图', '/tools/image-generator'],
  ['视频生成', '/tools/video-generator'],
  ['智能画布', '/canvas'],
  ['AI 工具', '/ai-tools'],
  ['探索', '/explore'],
  ['价格', '#pricing'],
]
export const footerGroups: [string, [string, string][]][] = [
  [
    'Create',
    [
      ['OpenGenCanvas Agent', '/agent'],
      ['Canvas', '/canvas'],
      ['AI Image Generator', '/tools/image-generator'],
      ['Video Generator', '/tools/video-generator'],
      ['3D Studio', '/studio'],
    ],
  ],
  ['Product visuals', productTools.map(({ name, path }) => [name, path])],
  [
    'Workspace',
    [
      ['Projects', '/workbench'],
      ['Assets', '/assets'],
      ['Teams', '/teams'],
      ['Credits', '/credits'],
    ],
  ],
  [
    'Connect',
    [
      ['MCP clients', '/connections'],
      ['Integrations', '/integrations'],
      ['Account', '/account'],
    ],
  ],
  [
    'Explore',
    [
      ['Creative skills', '/explore'],
      ['AI tools', '/ai-tools'],
      ['Models', '#models'],
      ['Video examples', '#originals'],
      ['FAQ', '#faq'],
    ],
  ],
]
export const useCases = [
  {
    title: 'Advertising',
    description: 'Explore lighting and camera angles for the same product.',
    image: 'scene-v1.webp',
  },
  {
    title: 'Product shots',
    description: 'Show the details that set a product apart.',
    image: 'product-v1.webp',
  },
  {
    title: 'Brand campaigns',
    description: 'Carry a color palette across a series of images.',
    image: 'campaign-v1.webp',
  },
]
export const originals = [
  {
    title: 'In motion',
    description: 'Follow a turn on the stairs as the folds of a yellow coat catch the light.',
    id: 'fashion',
  },
  {
    title: 'A change of scale',
    description: 'Follow the coastline past a lone figure on the cliffs.',
    id: 'scene',
  },
  {
    title: 'Cut paper',
    description: 'Layer torn paper and printed textures around a vintage radio.',
    id: 'collage',
  },
]
export const faqs = [
  [
    'What can I create with OpenGenCanvas?',
    'Generate images and video, retouch product photos or plan a scene in 3D. Connect the results on a canvas to build a storyboard.',
  ],
  [
    'How do I get started?',
    'Sign in with your OpenGenCanvas account. Choose a tool for a single task, or open a canvas to work with several references and shots.',
  ],
  [
    'Which models can I use?',
    'Open the model selector in the tool you want to use. The list depends on the models enabled for your workspace and the type of task.',
  ],
  [
    'How do credits work?',
    'Check the estimate for your selected model and settings before submitting a generation. The Credits page shows the balance and activity for each workspace.',
  ],
  [
    'Can I work with my team?',
    'Choose a team space to work with shared projects and assets. Your role determines what you can view and edit.',
  ],
]
export const creditOptions = {
  individual: [
    {
      title: 'Personal balance',
      description: 'See the credits available in your personal workspace.',
      cta: 'View balance',
      href: '/credits',
    },
    {
      title: 'Generation costs',
      description:
        'Select a model and adjust its settings to see the estimated cost before you generate.',
      cta: 'Choose a tool',
      href: '/ai-tools',
    },
    {
      title: 'Usage history',
      description: 'Review charges and refunds for your creative work.',
      cta: 'View transactions',
      href: '/credits',
    },
  ],
  teams: [
    {
      title: 'Team workspace',
      description: 'Open a team to manage members and review how credits are shared.',
      cta: 'Open teams',
      href: '/teams',
    },
    {
      title: 'Team balance',
      description: 'Select the team wallet on the Credits page to check its balance and activity.',
      cta: 'View credits',
      href: '/credits',
    },
  ],
}

export const teamWorkspaces = [
  {
    title: 'Team projects',
    description: 'Share a canvas with teammates and work from the same references and shot list.',
    cta: 'Open teams',
    href: '/teams',
  },
  {
    title: 'Team credits',
    description: 'Check the balance and activity for the workspace before starting the next batch.',
    cta: 'View credits',
    href: '/credits',
  },
]
export const teamFeatures = [
  {
    title: 'Model access',
    description: 'Choose from the models your administrator has enabled.',
    icon: 'settings',
  },
  {
    title: 'Member roles',
    description: 'Manage who can open and edit team projects.',
    icon: 'shield',
  },
  {
    title: 'Team assets',
    description: 'Keep approved images and clips available for future shoots.',
    icon: 'images',
  },
  {
    title: 'Shared canvases',
    description: 'Open a project to see its nodes, references and connections.',
    icon: 'canvas',
  },
  {
    title: 'Project history',
    description: 'Return to recent projects from the workspace.',
    icon: 'history',
  },
  {
    title: 'Generation records',
    description: 'Review the results of previous generation tasks.',
    icon: 'list',
  },
] as const
export const marketingMessages = {
  exploreSkills: 'Explore skills',
  productDescription:
    'Choose a tool, bring in your references and keep the project together on one canvas.',
  footerDescription:
    'Plan a shoot, generate images and video, and bring the results together on an OpenGenCanvas canvas.',
  modelsTitle: 'Explore creative models',
  modelsDescription:
    'Choose a model for your image, video or audio project. Availability depends on your workspace.',
  workflowTitle: 'From a single frame to a shared project',
  workflowDescription:
    'Take a quick edit onto the canvas and invite your team to finish the sequence.',
  toolboxTitle: 'Start with an image',
  canvasTitle: 'Plan the next shot on the canvas',
  canvasDescription:
    'Connect a reference image to a storyboard, try another camera angle and compare both versions side by side.',
  sharedTitle: 'Work on different shots together',
  sharedDescription:
    'Share the same canvas and assets. Live cursors show which shot each teammate is editing.',
  startWorkflow: 'Start with an image or video, add sound on the canvas or plan a scene in 3D.',
  shotTitle: 'Plan your next shot',
  shotDescription:
    'Ask OpenGenCanvas Agent to turn a brief into a shot list and refine it together.',
  pricingTitle: 'OpenGenCanvas credits and usage',
  pricingDescription:
    'Generation costs depend on the model and settings you choose. Sign in to see the credits available to you.',
  personal: 'Individual',
  teams: 'Teams',
  wallet: 'Workspace type',
  teamTitle: 'Creative work in a shared workspace',
  teamHeading: 'Managing an OpenGenCanvas project',
  examplesTitle: 'Video examples',
  examplesDescription: 'Explore framing, movement and color in three short clips.',
  createVideo: 'Create a video',
  exampleLabel: 'OpenGenCanvas · Video',
  useCasesTitle: 'From a product shot to a campaign',
  useCasesDescription: 'Explore ideas for product photography, advertising and film.',
}
