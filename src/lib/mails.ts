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
  return `<!doctype html><html lang="en"><body style="margin:0;background:#f5f5f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Arial,sans-serif">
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
    subject: `Your login code: ${code}`,
    html: await gabarit('Log in', [
      'Click the button to log in, or enter this code on the login page:',
      `<span style="font-size:28px;font-weight:700;letter-spacing:6px">${code}</span>`,
    ], { label: 'Log in', url }, petit('This link and code work once and expire in 15 minutes. If you didn\'t request them, you can ignore this email.')),
    text: `Your login code: ${code}\n\nOr open this link: ${url}\n\nIt works once and expires in 15 minutes. If you didn't request it, you can ignore this email.`,
  });
}

export async function envoyerBienvenue(email: string, produits: string[], lien: string): Promise<void> {
  const url = `${siteUrl()}/connexion/lien?t=${lien}`;
  const liste = produits.map(esc).join(', ');
  await envoyer({
    to: email,
    flux: 'transactionnel',
    subject: produits.length === 1 ? `Your access to ${produits[0]} is ready` : 'Your access is ready',
    html: await gabarit('Your access is ready', [
      `Thanks for your purchase. You now have access to: <strong>${liste}</strong>.`,
      'Click the button to get in. Next time, just log in with this email address: you\'ll get a link each time, no password needed.',
    ], { label: 'Go to my members area', url }, petit('This button works once and stays valid for 72 hours. After that, request a new link from the login page.')),
    text: `Your access is ready: ${produits.join(', ')}.\n\nGo to your members area: ${url}\n\nThis link works once and stays valid for 72 hours. After that, log in with this email address at ${siteUrl()}/connexion.`,
  });
}

export async function envoyerAnnonce(email: string, titre: string, texte: string, url: string, desinscription: string): Promise<void> {
  const lienDesinscription = `${siteUrl()}/desinscription?t=${desinscription}`;
  const lienUnClic = `${siteUrl()}/api/desinscription?t=${desinscription}`;
  await envoyer({
    to: email,
    flux: 'annonce',
    subject: titre,
    html: await gabarit(titre, texte ? [esc(texte).replace(/\n/g, '<br>')] : [], { label: 'View', url },
      petit(`You're receiving this email because you're a member. <a href="${esc(lienDesinscription)}" style="color:#86868b">Unsubscribe from these emails</a>.`)),
    text: `${titre}\n\n${texte}\n\n${url}\n\nUnsubscribe from these emails: ${lienDesinscription}`,
    headers: {
      'List-Unsubscribe': `<${lienUnClic}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    },
  });
}
