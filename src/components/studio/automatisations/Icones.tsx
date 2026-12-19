// Les icônes des étapes, sur le modèle de src/components/icones.tsx : grille de 24, trait de 2, couleur du texte.
import type { TypeEtape } from '@/lib/studio/automatisations/modele';

const TRACES: Record<TypeEtape | 'trigger', React.ReactNode> = {
  trigger: <path d="M13 2.5L4.5 13.5H11l-1 8 8.5-11H12z" />,
  send_email: <><rect x="3" y="5" width="18" height="14" rx="2.5" /><path d="M4 7.5l8 6 8-6" /></>,
  send_sms: <><rect x="7" y="2.5" width="10" height="19" rx="2.5" /><path d="M11 18h2" /></>,
  notify_team: <><path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></>,
  wait: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.2 2" /></>,
  if: <><path d="M12 3v6" /><path d="M12 9c0 5-6 4-6 11" /><path d="M12 9c0 5 6 4 6 11" /></>,
  goal: <><path d="M5 21.5V3.5" /><path d="M5 4h13l-2.5 4.5L18 13H5" /></>,
  start_automation: <><circle cx="12" cy="12" r="9" /><path d="M10 8.5v7l5.5-3.5z" /></>,
  exit: <><path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4" /><path d="M15 8l4 4-4 4M19 12H9" /></>,
  add_tag: <><path d="M3 11V5a2 2 0 0 1 2-2h6l9.5 9.5a2 2 0 0 1 0 2.8l-5.2 5.2a2 2 0 0 1-2.8 0z" /><path d="M7.8 7.8h.01" strokeWidth={3} /></>,
  remove_tag: <><path d="M3 11V5a2 2 0 0 1 2-2h6l9.5 9.5a2 2 0 0 1 0 2.8l-5.2 5.2a2 2 0 0 1-2.8 0z" /><path d="M9.5 13.5h5" /></>,
  set_field: <><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z" /><path d="M13.5 6.5l4 4" /></>,
  enroll_sequence: <><path d="M4 6h16M4 12h9M4 18h9" /><path d="M18.5 13v7M15 16.5h7" /></>,
  leave_sequence: <><path d="M4 6h16M4 12h9M4 18h9" /><path d="M15 16.5h7" /></>,
  give_course: <><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z" /><path d="M20 18v3H6.5A2.5 2.5 0 0 1 4 18.5" /></>,
  call_url: <><path d="M9 17H7A5 5 0 0 1 7 7h2" /><path d="M15 7h2a5 5 0 0 1 0 10h-2" /><path d="M8 12h8" /></>,
};

export default function IconeEtape({ type, size = 18 }: { type: TypeEtape | 'trigger'; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {TRACES[type]}
    </svg>
  );
}
