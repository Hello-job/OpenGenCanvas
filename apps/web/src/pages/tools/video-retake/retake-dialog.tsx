export function videoTime(seconds: number) {
  const t = Math.floor(seconds)
  return [Math.floor(t / 60), t % 60].map((n) => String(n).padStart(2, '0')).join(':')
}
