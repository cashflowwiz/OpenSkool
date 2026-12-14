'use client';
// Un bouton de formulaire qui se désactive pendant l'envoi : pas de double clic, pas de doublon.
import { useFormStatus } from 'react-dom';
import type { ReactNode } from 'react';

export default function BoutonEnvoi({ children, className = 'btn primaire', enCours, disabled, ...rest }: { children: ReactNode; className?: string; enCours?: string; disabled?: boolean; name?: string; value?: string; 'aria-pressed'?: boolean; title?: string; 'aria-label'?: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={className} disabled={pending || disabled} {...rest}>
      {pending && enCours ? enCours : children}
    </button>
  );
}
