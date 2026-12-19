// L'icône de chaque genre de bloc, au trait de components/icones.tsx.
import type { ReactNode } from 'react';
import type { TypeBloc } from '@/lib/studio/tunnels/pages';

const TRACES: Record<TypeBloc, ReactNode> = {
  heading: <path d="M6 5v14M18 5v14M6 12h12" />,
  text: <path d="M4 6h16M4 12h16M4 18h10" />,
  image: <><rect x="3" y="4.5" width="18" height="15" rx="3" /><path d="M8.5 9.5h.01" strokeWidth={2.6} /><path d="M4 17.5l4.6-4.3 3.5 3.1 3.4-3.6 4.8 4.6" /></>,
  video: <><rect x="2.5" y="5" width="19" height="14" rx="4" /><path d="M10 9.2v5.6l4.8-2.8z" fill="currentColor" stroke="none" /></>,
  button: <><rect x="2.5" y="7" width="19" height="10" rx="5" /><path d="M8.5 12h7" /></>,
  optin: <><rect x="3" y="5" width="18" height="14" rx="3" /><path d="M4 7.5l8 6 8-6" /></>,
  checkout: <><rect x="2.5" y="5" width="19" height="14" rx="3" /><path d="M2.5 10h19M6.5 15h4" /></>,
  offer: <><rect x="2.5" y="4" width="19" height="9" rx="4.5" /><path d="M8.5 8.5h7M8.5 19h7" /></>,
  receipt: <><path d="M5 3v18l2.4-1.6L9.7 21l2.3-1.6 2.3 1.6 2.3-1.6L19 21V3z" /><path d="M9 8h6M9 12.5h6" /></>,
  countdown: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.2 2" /></>,
  bullets: <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />,
  testimonial: <path d="M21 12a8 8 0 0 1-11.6 7.1L3 21l1.9-6.4A8 8 0 1 1 21 12z" />,
  faq: <><circle cx="12" cy="12" r="9" /><path d="M9.5 9.3a2.6 2.6 0 1 1 3.8 2.4c-.9.4-1.3 1-1.3 1.8" /><path d="M12 16.8h.01" strokeWidth={2.6} /></>,
  pricing: <><path d="M12.6 3H5a2 2 0 0 0-2 2v7.6a2 2 0 0 0 .6 1.4l7 7a2 2 0 0 0 2.8 0l7.6-7.6a2 2 0 0 0 0-2.8l-7-7a2 2 0 0 0-1.4-.6z" /><path d="M8 8h.01" strokeWidth={2.6} /></>,
  columns: <><rect x="3" y="4" width="7.5" height="16" rx="2" /><rect x="13.5" y="4" width="7.5" height="16" rx="2" /></>,
  divider: <path d="M3 12h18" />,
  spacer: <path d="M12 4v16M8.5 7.5L12 4l3.5 3.5M8.5 16.5L12 20l3.5-3.5" />,
  section: <><path d="M3 4h18M3 20h18" /><rect x="3" y="8" width="18" height="8" rx="2" /></>,
};

export default function IconeBloc({ type, size = 17 }: { type: TypeBloc; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>{TRACES[type]}</svg>;
}
