export const getStaticAssetUrl = (path: string) =>
  `/director-assets/${path.replace(/^models\//, '').split('?')[0]}`
