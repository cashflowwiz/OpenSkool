// Le texte des e-mails. Toute valeur insérée dans le HTML est échappée.
import 'server-only';
import { envoyer } from './mail';
import { siteUrl } from './config';
import { marque } from './marque';

export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

async function gabarit(titre: string, paragraphes: string[], bouton?: { label: string; url: string }, piedHtml = ''): Promise<string> {
  const m = await marque();
  const p = paragraphes.map((t) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.55;color:#1d1d1f">${t}</p>`).join('');
  const b = bouton
    ? `<p style="margin:22px 0"><a href="${esc(bouton.url)}" style="display:inline-block;background:#111;color:#fff;text-decoration:none;font-weight:600;font-size:15px;padding:12px 22px;border-radius:999px">${esc(bouton.label)}</a></p>`
    : '';
  return `<!doctype html><html lang="fr"><body style="margin:0;background:#f5f5f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" style="max-width:520px;background:#fff;border-radius:16px" cellpadding="0" cellspacing="0"><tr><td style="padding:32px 28px">
<p style="margin:0 0 20px;font-size:13px;font-weight:600;color:#6e6e73">${esc(m.nom)}</p>
<h1 style="margin:0 0 16px;font-size:21px;line-height:1.3;color:#1d1d1f">${esc(titre)}</h1>
${p}${b}${piedHtml}
</td></tr></table></td></tr></table></body></html>`;
}

const petit = (t: string) => `<p style="margin:18px 0 0;font-size:12.5px;line-height:1.5;color:#86868b">${t}</p>`;

export async function envoyerConnexion(email: string, lien: string, code: string, suite: string): Promise<void> {
  const url = `${siteUrl()}/connexion/lien?t=${lien}${suite && suite !== '/' ? `&suite=${encodeURIComponent(suite)}` : ''}`;
  await envoyer({
    to: email,
    flux: 'transactionnel',
    subject: `Votre code de connexion : ${code}`,
    html: await gabarit('Votre connexion', [
      'Cliquez sur le bouton pour vous connecter, ou tapez ce code sur la page de connexion :',
      `<span style="font-size:28px;font-weight:700;letter-spacing:6px">${code}</span>`,
    ], { label: 'Me connecter', url }, petit('Ce lien et ce code servent une seule fois et expirent dans 15 minutes. Si vous n\'avez rien demandé, ignorez cet e-mail.')),
    text: `Votre code de connexion : ${code}\n\nOu ouvrez ce lien : ${url}\n\nIl sert une seule fois et expire dans 15 minutes. Si vous n'avez rien demandé, ignorez cet e-mail.`,
  });
}

export async function envoyerBienvenue(email: string, produits: string[], lien: string): Promise<void> {
  const url = `${siteUrl()}/connexion/lien?t=${lien}`;
  const liste = produits.map(esc).join(', ');
  await envoyer({
    to: email,
    flux: 'transactionnel',
    subject: produits.length === 1 ? `Votre accès à ${produits[0]} est ouvert` : 'Votre accès est ouvert',
    html: await gabarit('Votre accès est ouvert', [
      `Merci pour votre achat. Vous avez maintenant accès à : <strong>${liste}</strong>.`,
      'Pour entrer, cliquez sur le bouton. Plus tard, connectez-vous simplement avec cette adresse e-mail : vous recevrez un lien à chaque fois, sans mot de passe.',
    ], { label: 'Entrer dans mon espace', url }, petit('Ce bouton sert une fois et reste valable 72 heures. Ensuite, demandez un nouveau lien depuis la page de connexion.')),
    text: `Votre accès est ouvert : ${produits.join(', ')}.\n\nEntrer dans votre espace : ${url}\n\nCe lien sert une fois et reste valable 72 heures. Ensuite, connectez-vous avec cette adresse e-mail depuis ${siteUrl()}/connexion.`,
  });
}

export async function envoyerAnnonce(email: string, titre: string, texte: string, url: string, desinscription: string): Promise<void> {
  const lienDesinscription = `${siteUrl()}/desinscription?t=${desinscription}`;
  const lienUnClic = `${siteUrl()}/api/desinscription?t=${desinscription}`;
  await envoyer({
    to: email,
    flux: 'annonce',
    subject: titre,
    html: await gabarit(titre, texte ? [esc(texte).replace(/\n/g, '<br>')] : [], { label: 'Voir', url },
      petit(`Vous recevez cet e-mail parce que vous êtes membre. <a href="${esc(lienDesinscription)}" style="color:#86868b">Ne plus recevoir ces e-mails</a>.`)),
    text: `${titre}\n\n${texte}\n\n${url}\n\nNe plus recevoir ces e-mails : ${lienDesinscription}`,
    headers: {
      'List-Unsubscribe': `<${lienUnClic}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    },
  });
}
