import type { ReactNode } from 'react';

function Icon({ children, size = 18 }: { children: ReactNode; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

export const ExpandIcon = () => (
  <Icon>
    <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />
  </Icon>
);
export const CloseIcon = () => (
  <Icon>
    <path d="M18 6 6 18M6 6l12 12" />
  </Icon>
);
export const DownloadIcon = () => (
  <Icon>
    <path d="M12 3v12m0 0 4-4m-4 4-4-4M4 19h16" />
  </Icon>
);
export const FullscreenIcon = () => (
  <Icon>
    <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3" />
  </Icon>
);
export const ExitFullscreenIcon = () => (
  <Icon>
    <path d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3" />
  </Icon>
);
export const BarsIcon = () => (
  <Icon size={16}>
    <path d="M6 20V10M12 20V4M18 20v-7" />
  </Icon>
);
export const LineIcon = () => (
  <Icon size={16}>
    <path d="m3 17 6-6 4 4 8-8" />
  </Icon>
);
export const TableIcon = () => (
  <Icon size={16}>
    <path d="M3 5h18v14H3zM3 10h18M9 5v14" />
  </Icon>
);
