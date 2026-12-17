'use client';
// Le paiement Whop intégré à la page de vente : e-mail et carte, sans compte. Paiement fait : on part sur /merci.
// « essai » vise le bac à sable de Whop (sandbox.whop.com) : cartes de test, aucun argent réel.
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Checkout, CheckoutElement, WhopElements } from '@whop/elements-react';
import { loadWhop } from '@whop/elements';

export default function CaisseWhop({ plan, retour, source, essai }: { plan: string; retour: string; source: string; essai: boolean }) {
  const router = useRouter();
  const [sombre, setSombre] = useState<boolean | null>(null);
  useEffect(() => {
    const choix = document.documentElement.dataset.theme;
    setSombre(choix ? choix === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches);
  }, []);
  if (sombre === null) return <div className="caisse-attente">Loading checkout…</div>;
  return (
    <WhopElements elements={loadWhop()} environment={essai ? 'sandbox' : 'production'} appearance={{ theme: { appearance: sombre ? 'dark' : 'light', accentColor: 'gray', grayColor: 'gray' } }} locale="en">
      <Checkout
        plan={plan}
        returnUrl={retour}
        attribution={{ utmSource: source, utmMedium: 'page-de-vente' }}
        onComplete={(c) => router.push(c.result === 'payment' ? `/merci?payment=${encodeURIComponent(c.paymentId)}&status=succeeded` : '/merci')}
      >
        <CheckoutElement />
      </Checkout>
    </WhopElements>
  );
}
