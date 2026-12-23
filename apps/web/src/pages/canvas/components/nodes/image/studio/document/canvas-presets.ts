export const EXPORT_RESOLUTIONS = [
  { aspect: 'custom', label: 'custom', ratio: null, size: null },
  { aspect: '16:9', label: '16:9', ratio: 16 / 9, size: { w: 1280, h: 720 } },
  { aspect: '9:16', label: '9:16', ratio: 9 / 16, size: { w: 720, h: 1280 } },
  { aspect: '4:3', label: '4:3', ratio: 4 / 3, size: { w: 1280, h: 960 } },
  { aspect: '3:4', label: '3:4', ratio: 3 / 4, size: { w: 960, h: 1280 } },
  { aspect: '3:2', label: '3:2', ratio: 3 / 2, size: { w: 1200, h: 800 } },
  { aspect: '2:3', label: '2:3', ratio: 2 / 3, size: { w: 800, h: 1200 } },
  { aspect: '5:4', label: '5:4', ratio: 5 / 4, size: { w: 1120, h: 896 } },
  { aspect: '4:5', label: '4:5', ratio: 4 / 5, size: { w: 896, h: 1120 } },
  { aspect: '21:9', label: '21:9', ratio: 21 / 9, size: { w: 1792, h: 768 } },
  { aspect: '1:1', label: '1:1', ratio: 1, size: { w: 1280, h: 1280 } },
] as const

export const DEFAULT_CANVAS = { width: 720, height: 480 }
