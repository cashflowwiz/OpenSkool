'use client';
// Le paiement Whop intégré à la page de vente : e-mail et carte, sans compte. Paiement fait : on part sur /merci.
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Checkout, CheckoutElement, WhopElements } from '@whop/elements-react';
import { loadWhop } from '@whop/elements';

export default function CaisseWhop({ plan, retour, source }: { plan: string; retour: string; source: string }) {
  const router = useRouter();
  const [sombre, setSombre] = useState<boolean | null>(null);
  useEffect(() => {
    const choix = document.documentElement.dataset.theme;
    setSombre(choix ? choix === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches);
  }, []);
  if (sombre === null) return <div className="caisse-attente">Chargement du paiement…</div>;
  return (
    <WhopElements elements={loadWhop()} appearance={{ theme: { appearance: sombre ? 'dark' : 'light', accentColor: 'gray', grayColor: 'gray' } }} locale="fr">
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
