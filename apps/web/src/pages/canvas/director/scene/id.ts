export const createId = (prefix = 'director') => `${prefix}-${crypto.randomUUID()}`
