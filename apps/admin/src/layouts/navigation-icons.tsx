// Each mark shares its foreground with the current navigation state.
const glyphs = {
  layers: (
    <>
      <g className="admin-icon-tint">
        <path d="m2.7 15.7 7.1 3.6c1.4.7 3 .7 4.4 0l7.1-3.6a1.18 1.18 0 1 1 1.06 2.1l-7.1 3.64a7.3 7.3 0 0 1-6.52 0l-7.1-3.64a1.18 1.18 0 0 1 1.06-2.1Z" />
      </g>
      <path d="M2.4 6.6 10.5 2.4a3.3 3.3 0 0 1 3 0l8.1 4.2c1 .5 1 1.7 0 2.2L13.5 13a3.3 3.3 0 0 1-3 0L2.4 8.8c-1-.5-1-1.7 0-2.2Z" />
      <path d="m2.7 11.2 7.1 3.6c1.4.7 3 .7 4.4 0l7.1-3.6a1.04 1.04 0 1 1 .95 1.85l-7.1 3.6a6.97 6.97 0 0 1-6.3 0l-7.1-3.6a1.04 1.04 0 1 1 .95-1.85Z" />
    </>
  ),
  pulse: (
    <>
      <g className="admin-icon-tint">
        <rect x="1.8" y="2.35" width="20.4" height="19.3" rx="5.5" />
      </g>
      <path
        d="M2.7 13h4.15l2.4-5.3c.42-.91 1.55-.88 1.92.05l3.05 8.55 2.2-5.15h4.85"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.35"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </>
  ),
  routing: (
    <>
      <g className="admin-icon-tint">
        <path
          d="M5 18v-5c0-3.4 2.4-5 5.1-5h6.7M5 12c0-2 2.3-4 5.1-4 3.8 0 5.9 3.5 5.9 9"
          stroke="currentColor"
          strokeWidth="3.1"
          strokeLinecap="round"
          fill="none"
        />
      </g>
      <circle cx="5" cy="18.4" r="3.6" />
      <circle cx="16" cy="19" r="2.85" />
      <path d="m16 2.5 6 4.23c.95.7.95 1.82 0 2.54l-6 4.24c-.8.58-1.98.15-1.98-.94V3.44c0-1.1 1.18-1.52 1.98-.94Z" />
    </>
  ),
  price: (
    <>
      <g className="admin-icon-tint">
        <path d="M9.25 4.2A5.3 5.3 0 0 1 14.3 1h3.61a4.95 4.95 0 0 1 4.91 4.92v4.65c0 1.79-.39 2.91-1.7 4.28L15.2 21c-1.36 1.4-3.05 1.75-4.5.89l7.28-10.43Z" />
      </g>
      <path
        fillRule="evenodd"
        d="M11.75 3.8H15a4 4 0 0 1 4 4v3.02c0 1.1-.46 2.2-1.24 2.97l-6.69 6.69a3.52 3.52 0 0 1-4.97 0L2 16.39a3.52 3.52 0 0 1 0-4.97l6.45-6.45A4.7 4.7 0 0 1 11.75 3.8Zm4.03 5a1.76 1.76 0 1 0-3.52 0 1.76 1.76 0 0 0 3.52 0Z"
      />
    </>
  ),
  wallet: (
    <>
      <g className="admin-icon-tint">
        <path d="M2.1 9.9V7.3a3.9 3.9 0 0 1 3.06-3.8l9.46-2.04c2.14-.45 3.12 1.04 3.12 2.84v3.4Z" />
        <rect x="13.8" y="11.38" width="8.6" height="5.24" rx="2.62" />
      </g>
      <path d="M1.9 8.9a3.2 3.2 0 0 1 3.2-3.2h12.1a4.1 4.1 0 0 1 4.2 4.1h-5.13a4.2 4.2 0 1 0 0 8.4h5.12c-.27 2.38-1.85 3.7-4.13 3.7H6.05C3.42 21.9 1.9 20.21 1.9 17.7Z" />
      <circle cx="16.9" cy="14" r="1.18" />
    </>
  ),
  memory: (
    <>
      <g className="admin-icon-tint">
        <path d="M5.4 3.9h13A4.5 4.5 0 0 1 23 8.5v6.1a4.5 4.5 0 0 1-4.5 4.5H11L6.2 22c-.86.5-1.65-.05-1.65-.93v-2.09C2.2 18.62 1 17.12 1 14.6V8.5a4.45 4.45 0 0 1 4.4-4.6Z" />
      </g>
      <path d="M7.4 8h9.2a3.75 3.75 0 0 1 0 7.5H7.4a3.75 3.75 0 0 1 0-7.5Z" />
      <path
        stroke="var(--color-shell)"
        strokeWidth="2.1"
        strokeLinecap="round"
        d="M8.8 11v1.45M15.2 11v1.45"
      />
    </>
  ),
  store: (
    <>
      <g className="admin-icon-tint">
        <path d="M3.1 8.35C3.3 6.9 4.35 6 5.9 6h12.2c1.55 0 2.65.95 2.8 2.35l1.02 9.3c.25 2.75-1.04 4.4-3.9 4.4H5.98c-2.86 0-4.15-1.65-3.9-4.4Z" />
      </g>
      <path
        d="M8.1 9V6A3.9 3.9 0 0 1 16 6v3M8.5 13.1a3.66 3.66 0 0 0 7 0"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </>
  ),
  media: (
    <>
      <g className="admin-icon-tint">
        <rect x="1.5" y="3.4" width="21" height="17.2" rx="5.1" />
      </g>
      <path d="M9.08 8.38a1.1 1.1 0 0 1 1.67-.94l6.01 3.65a1.08 1.08 0 0 1 0 1.85l-6.01 3.65c-.74.43-1.67-.11-1.67-.97Z" />
    </>
  ),
  image: (
    <>
      <g className="admin-icon-tint">
        <rect x="2" y="2.2" width="20" height="19.6" rx="5" />
      </g>
      <circle cx="8" cy="8.2" r="2.22" />
      <path d="M2.1 17.65 6.7 13.7a2.2 2.2 0 0 1 3-.05l1.95 1.61 4.6-4.73a2.4 2.4 0 0 1 3.5 0L22 12.87v3.9c0 3.1-1.95 5.03-5 5.03H7c-2.86 0-4.57-1.52-4.9-4.15Z" />
    </>
  ),
  sparkles: (
    <>
      <g className="admin-icon-tint">
        <path d="M19.03 1.05c.1-.3.65-.3.75 0l.8 2.3 2.33.81a.4.4 0 0 1 0 .76l-2.33.8-.8 2.32a.4.4 0 0 1-.75 0l-.8-2.32-2.34-.8a.4.4 0 0 1 0-.76l2.34-.8ZM18.9 15.1a.46.46 0 0 1 .88 0l.8 2.42 2.45.83c.43.12.43.73 0 .88l-2.45.82-.8 2.43c-.14.4-.74.4-.88 0l-.83-2.43-2.44-.82a.46.46 0 0 1 0-.88l2.44-.83Z" />
      </g>
      <path d="M8.55 3.05a1.15 1.15 0 0 1 2.19 0c1.25 5.02 2.57 6.56 6.96 7.83 1.1.3 1.1 1.91 0 2.22-4.39 1.26-5.71 2.8-6.96 7.82a1.15 1.15 0 0 1-2.19 0c-1.26-5.02-2.57-6.56-6.95-7.82-1.13-.32-1.13-1.92 0-2.22 4.38-1.27 5.7-2.81 6.95-7.83Z" />
    </>
  ),
  users: (
    <>
      <g className="admin-icon-tint">
        <circle cx="16.8" cy="8.4" r="3.68" />
        <path d="M11.7 19.8c0-3.74 2.35-6.28 5.67-6.28 3.4 0 5.67 2.47 5.67 5.5 0 1.1-.78 1.68-1.95 1.68h-7.75c-1.03 0-1.64-.4-1.64-.9Z" />
      </g>
      <circle cx="8.72" cy="6.94" r="4.48" />
      <path d="M1.02 19.28c0-3.7 3.14-6.39 7.7-6.39 4.52 0 7.7 2.69 7.7 6.39 0 1.51-1.12 2.22-2.67 2.22H3.68c-1.53 0-2.66-.71-2.66-2.22Z" />
    </>
  ),
  announcement: (
    <>
      <g className="admin-icon-tint">
        <path d="M7.5 7.2c4.2-.6 7.12-2.33 10.12-4.25C19.02 2.12 20 2.87 20 4.46v13.1c0 1.5-1.16 2.25-2.45 1.39-3.26-2.08-6.19-3.65-10.05-4.1Z" />
        <ellipse cx="20.4" cy="11" rx="2.65" ry="3.48" />
      </g>
      <path d="M5.15 7.18h3.7v7.75H8l1.82 4.58c.47 1.25-.1 2.2-1.25 2.2H7.4c-1.08 0-1.7-.46-2.12-1.5l-2.06-5.55C1.77 14.1.98 13.1.98 11.3v-.62c0-2.05 1.66-3.5 4.17-3.5Z" />
      <rect x="17.4" y="2.55" width="2.7" height="16.92" rx="1.35" />
    </>
  ),
  settings: (
    <>
      <g className="admin-icon-tint">
        <rect x="2" y="5.52" width="20" height="3.15" rx="1.575" />
        <rect x="2" y="15.32" width="20" height="3.15" rx="1.575" />
      </g>
      <circle cx="8" cy="7.1" r="4.08" />
      <circle cx="16" cy="16.9" r="4.08" />
    </>
  ),
  storage: (
    <>
      <g className="admin-icon-tint">
        <path d="M2.6 6.2h18.8v11.86c0 2.3-4.25 4.13-9.4 4.13s-9.4-1.83-9.4-4.13Z" />
      </g>
      <ellipse cx="12" cy="6.2" rx="9.4" ry="4.24" />
      <path d="M2.6 11.26c2.83 1.9 6.41 2.44 9.4 2.44 3.09 0 6.61-.54 9.4-2.44v2.43c-2.68 1.6-6.27 2.22-9.4 2.22-3.04 0-6.63-.62-9.4-2.22Z" />
    </>
  ),
}
export type NavigationIconName = keyof typeof glyphs

export function NavigationIcon({ name }: { name: NavigationIconName }) {
  return (
    <svg
      className="admin-navigation-icon"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      {glyphs[name]}
    </svg>
  )
}
