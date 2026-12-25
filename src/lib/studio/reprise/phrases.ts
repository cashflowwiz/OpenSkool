// Ce que la reprise dit à la personne : les chapitres, et chaque chose qui n'a pas suivi avec ce qu'il reste à faire. Le
// bilan et l'aperçu ne montrent que ces phrases ; en base, une note n'est qu'un code et un détail.
// Sans import serveur : les conversions (page.ts, traduire.ts) et l'écran s'en servent.

export const CHAPITRES = {
  contacts: { nom: 'Contacts', detail: 'People, tags, fields and unsubscribes' },
  courses: { nom: 'Courses', detail: 'Modules, lesson titles, communities and who has access' },
  products: { nom: 'Products', detail: 'Prices, coupon codes and what each product opens' },
  funnels: { nom: 'Funnels', detail: 'Steps, pages and order forms' },
  emails: { nom: 'Emails', detail: 'Campaigns and unsent newsletters' },
  rules: { nom: 'Automations', detail: 'Your automation rules' },
} as const;
export type Chapitre = keyof typeof CHAPITRES;
export const LISTE_CHAPITRES = Object.keys(CHAPITRES) as Chapitre[];

export interface Phrase { chapitre: Chapitre; titre: string; aide: string }
// Au présent : la même phrase se lit dans l'aperçu, avant le oui, puis dans le bilan.

const PHRASES = {
  // Tout élément : le chapitre est celui de l'élément (bilan.ts)
  illisible: { chapitre: 'contacts', titre: 'Items systeme.io couldn’t show', aide: 'Run the import again later to bring them over.' },
  echec: { chapitre: 'contacts', titre: 'Items that couldn’t be created here', aide: 'Run the import again to retry. Nothing will be added twice.' },

  // Contacts
  contact_sans_email: { chapitre: 'contacts', titre: 'Contacts without a valid email address', aide: 'A contact is recognized by their email address, so these people are left out.' },
  contact_accord: { chapitre: 'contacts', titre: 'Contacts who may have unsubscribed', aide: 'systeme.io doesn’t say it clearly, so they come over as “Not confirmed”. Your newsletters and sequences skip them until they sign up again on one of your pages.' },
  contact_telephone: { chapitre: 'contacts', titre: 'Phone numbers without a country code', aide: 'They’re kept as they were, in the field “Phone (systeme.io)”. Add the country code before you send a text.' },
  contact_efface: { chapitre: 'contacts', titre: 'Contacts you deleted here', aide: 'They aren’t added again.' },
  contact_valeur: { chapitre: 'contacts', titre: 'Field values that don’t fit the field you have here', aide: 'A field with the same name already exists here with another type. These values aren’t copied.' },
  contact_texte: { chapitre: 'contacts', titre: 'Field values over 500 characters', aide: 'The end of the text is cut.' },
  etiquette_longue: { chapitre: 'contacts', titre: 'Tag names over 60 characters', aide: 'The end of the name is cut.' },

  // Formations
  lecon_delai: { chapitre: 'courses', titre: 'Lessons that opened some days after the one before', aide: 'Here, a lesson opens as soon as you publish it.' },
  lecon_eteinte: { chapitre: 'courses', titre: 'Lessons that were turned off', aide: 'Here, every lesson comes offline. Leave these offline until they’re ready.' },
  cours_eteint: { chapitre: 'courses', titre: 'Courses that were turned off', aide: 'Here, every course comes offline. Leave these offline until they’re ready.' },
  cours_image: { chapitre: 'courses', titre: 'Course images that couldn’t be copied', aide: 'Add the image again in the course.' },
  cours_texte: { chapitre: 'courses', titre: 'Course descriptions over 600 characters', aide: 'The end of the text is cut.' },
  cours_certificat: { chapitre: 'courses', titre: 'Courses that gave a certificate', aide: 'There are no certificates here.' },
  cours_rappel: { chapitre: 'courses', titre: 'Courses that sent reminders to students', aide: 'Here, an automation can do it: start it with “Got access to a course”, then add a wait and an email.' },
  cours_langue: { chapitre: 'courses', titre: 'Courses whose screens weren’t in English', aide: 'Here, the screens around your lessons are in English. What you write stays in your language.' },
  cours_code: { chapitre: 'courses', titre: 'Courses with custom code', aide: 'Code isn’t copied.' },
  cours_vente: { chapitre: 'courses', titre: 'Courses sold on a page that isn’t here', aide: 'In the course, put the address of your sales page as the checkout link.' },
  communaute: { chapitre: 'courses', titre: 'Communities', aide: 'Here, there’s one community, and any course opens it. Each community comes as a course without lessons, which lets its members in. You can leave that course offline.' },
  acces_partiel: { chapitre: 'courses', titre: 'People who had part of a course', aide: 'systeme.io doesn’t say which modules they had, so nothing opens for them. Give them access from Admin › Members.' },
  acces_progressif: { chapitre: 'courses', titre: 'People who received a course little by little', aide: 'Here, they get every lesson you publish.' },
  acces_ferme: { chapitre: 'courses', titre: 'Enrollments that were turned off', aide: 'Nothing opens for these people.' },
  acces_sans_cours: { chapitre: 'courses', titre: 'Enrollments in a course that isn’t here', aide: 'Nothing opens for these people.' },

  // Produits
  produit_sans_prix: { chapitre: 'products', titre: 'Products without a price', aide: 'Add a price before you sell them.' },
  prix_devise: { chapitre: 'products', titre: 'Prices in a currency you can’t sell in here', aide: 'Create these prices again in another currency.' },
  prix_montant: { chapitre: 'products', titre: 'Prices below 0.50 or above 999,999.99', aide: 'These prices are left out.' },
  prix_rythme: { chapitre: 'products', titre: 'Payment schedules that don’t exist here', aide: 'Two payments can be one year apart at most, and a payment plan has 2 to 60 payments. Create these prices again.' },
  prix_essai: { chapitre: 'products', titre: 'Free trials over two years', aide: 'Here, they last 730 days.' },
  prix_taxe: { chapitre: 'products', titre: 'Prices that didn’t include tax', aide: 'Here, the customer pays the price you see and nothing is added. Raise it if it has to cover the tax.' },
  produit_cours: { chapitre: 'products', titre: 'Products that opened a course that isn’t here', aide: 'Import the course or create it, then choose it in the offer.' },
  produit_tag: { chapitre: 'products', titre: 'Products that added a tag that isn’t here', aide: 'Choose the tag in the offer.' },
  produit_partiel: { chapitre: 'products', titre: 'Products that opened part of a course', aide: 'The course isn’t attached to the offer, because the buyer would get all of it.' },
  produit_progressif: { chapitre: 'products', titre: 'Products that opened a course little by little', aide: 'Here, the buyer gets the whole course at once.' },
  produit_fin: { chapitre: 'products', titre: 'Access that started or ended on a date', aide: 'Here, access starts with the purchase and doesn’t end on its own.' },
  produit_pack: { chapitre: 'products', titre: 'Products that opened a course bundle', aide: 'systeme.io doesn’t say which courses were in it. Choose them in the offer.' },
  produit_communaute: { chapitre: 'products', titre: 'Products that opened a community', aide: 'Here, the community opens with any course. Attach a course to the offer.' },
  produit_rendezvous: { chapitre: 'products', titre: 'Products that included a booking', aide: 'There’s no booking calendar here. Put your booking link on the thank-you page.' },
  produit_autre: { chapitre: 'products', titre: 'Products that opened something that doesn’t exist here', aide: 'Choose what buyers get in the offer.' },
  produit_texte: { chapitre: 'products', titre: 'Product descriptions over 5,000 characters', aide: 'The end of the text is cut.' },
  produit_fichier: { chapitre: 'products', titre: 'Files still stored at systeme.io', aide: 'Buyers can download them while your systeme.io account is open. Store them elsewhere, then change the link in the offer.' },
  produit_fichier_absent: { chapitre: 'products', titre: 'Files that couldn’t be found', aide: 'Add the link of the file in the offer.' },
  produit_mail: { chapitre: 'products', titre: 'Products with a confirmation email', aide: 'Here, buyers get a receipt with a link to what they bought. To send a message of your own, start an automation with “Offer purchased”.' },
  produit_port: { chapitre: 'products', titre: 'Shipping fees, and several units in one order', aide: 'The order form asks for the shipping address, but sells one unit at a time and adds no fees. Your price has to cover them.' },
  produit_versions: { chapitre: 'products', titre: 'Stock of each size, color or other version', aide: 'Here, the sales limit counts them together. When one runs out, archive its price.' },
  version_epuisee: { chapitre: 'products', titre: 'Sizes, colors or other versions that were sold out', aide: 'Their price comes archived. Restore it when you have stock.' },
  produit_epuise: { chapitre: 'products', titre: 'Products that were sold out', aide: 'They’re sold out here too. When you have stock, change the sales limit in the offer.' },
  produit_images: { chapitre: 'products', titre: 'Products with several images', aide: 'Here, an offer has one image: the first one comes over. Add the others to your pages.' },
  produit_image: { chapitre: 'products', titre: 'Product images that couldn’t be copied', aide: 'Add the image again in the offer.' },
  code_forme: { chapitre: 'products', titre: 'Codes with characters that aren’t allowed here', aide: 'A code has 2 to 40 letters, numbers, hyphens or underscores. Create these again.' },
  code_valeur: { chapitre: 'products', titre: 'Codes whose discount can’t be used here', aide: 'The discount is empty, over 100%, or in a currency you can’t sell in here.' },
  code_deja: { chapitre: 'products', titre: 'Codes that already exist here', aide: 'The one you have here stays as it is.' },
  code_limite: { chapitre: 'products', titre: 'Codes whose end or limit isn’t clear', aide: 'They come over turned off. Choose when they end and how many times they can be used, then turn them on.' },
  code_detache: { chapitre: 'products', titre: 'Codes that weren’t linked to an order page', aide: 'They come over turned off. Choose the offers they work with, then turn them on.' },
  prix_detache: { chapitre: 'products', titre: 'Prices that weren’t linked to a product', aide: 'They weren’t for sale, so they’re left out.' },

  // Tunnels
  tunnel_eteint: { chapitre: 'funnels', titre: 'Funnels that were turned off', aide: 'Here, every page comes offline. Leave these offline until they’re ready.' },
  page_illisible: { chapitre: 'funnels', titre: 'Pages that couldn’t be read', aide: 'Their address didn’t show them. The step comes with a starter page.' },
  page_type: { chapitre: 'funnels', titre: 'Webinar rooms', aide: 'The step comes as a simple page, without the room.' },
  page_langue: { chapitre: 'funnels', titre: 'Pages whose forms weren’t in English', aide: 'Here, the words our forms add are in English, like “Optional” or the order form’s labels. What you wrote stays in your language.' },
  page_mobile: { chapitre: 'funnels', titre: 'Elements shown only on phones', aide: 'They usually repeat what computers show, so they’re left out.' },
  page_coupee: { chapitre: 'funnels', titre: 'Pages that are too long', aide: 'The end of the page is cut.' },
  texte_coupe: { chapitre: 'funnels', titre: 'Labels, questions and form notes that are too long', aide: 'The end of the text is cut.' },
  element: { chapitre: 'funnels', titre: 'Elements that don’t exist here', aide: 'They’re left out.' },
  code: { chapitre: 'funnels', titre: 'Custom code and tracking tags', aide: 'Code isn’t copied. If it shows some text, the text comes over. Google, Meta and TikTok tags go in Settings › Tracking pixels.' },
  icone_lien: { chapitre: 'funnels', titre: 'Icons that open a page', aide: 'Here, a link with its address takes their place.' },
  audio: { chapitre: 'funnels', titre: 'Audio players', aide: 'Here, a page can’t play a sound. Link to the file from a button.' },
  sondage: { chapitre: 'funnels', titre: 'Surveys', aide: 'Their questions are left out. What came after them is on the page.' },
  image_partage: { chapitre: 'funnels', titre: 'Images shown when a page is shared', aide: 'Here, a shared link shows the page’s title and description.' },
  fond_image: { chapitre: 'funnels', titre: 'Background images', aide: 'Here, a section has a background color, not an image.' },
  titre_lien: { chapitre: 'funnels', titre: 'Links inside headings', aide: 'Here, a heading is plain text. Put the link in a text or a button.' },
  element_delai: { chapitre: 'funnels', titre: 'Elements that appear after some time', aide: 'Here, they show as soon as the page opens.' },
  carrousel: { chapitre: 'funnels', titre: 'Carousels', aide: 'Their slides come one under the other.' },
  image_absente: { chapitre: 'funnels', titre: 'Images that couldn’t be found', aide: 'Add them again on the page.' },
  image_distante: { chapitre: 'funnels', titre: 'Images still stored at systeme.io', aide: 'Animated images, drawings and images over 3 MB aren’t copied. They show while your systeme.io account is open.' },
  video_hebergee: { chapitre: 'funnels', titre: 'Videos still stored at systeme.io', aide: 'They play while your systeme.io account is open. Put them on YouTube, Vimeo or another host, then change the link.' },
  video_absente: { chapitre: 'funnels', titre: 'Videos from a player we can’t show', aide: 'Put the video on YouTube, Vimeo or another host, then add its link.' },
  lien_http: { chapitre: 'funnels', titre: 'Links that start with http://', aide: 'Here, they start with https://. Check that they open.' },
  lien_perdu: { chapitre: 'funnels', titre: 'Links to a missing part of the page, or without a full address', aide: 'In a text, the words stay without the link. In a menu, they’re left out.' },
  bouton_lien: { chapitre: 'funnels', titre: 'Buttons without a valid link', aide: 'Here, they go to the page’s form. Without a form, they open the next step.' },
  bouton_fichier: { chapitre: 'funnels', titre: 'Buttons that open a file stored at systeme.io', aide: 'They work while your systeme.io account is open. Store the file elsewhere, then change the link.' },
  fenetre: { chapitre: 'funnels', titre: 'Pop-ups', aide: 'What a pop-up shows is in the page itself, once. The other buttons that opened it lead there.' },
  fenetre_perdue: { chapitre: 'funnels', titre: 'Pop-ups that open on their own or from a link in a text', aide: 'They’re left out.' },
  case_a_cocher: { chapitre: 'funnels', titre: 'Boxes to tick in a form', aide: 'Their text goes under the button.' },
  champ_formulaire: { chapitre: 'funnels', titre: 'Form questions that don’t exist here', aide: 'Create the field in Settings › Custom fields, then add it to the form.' },
  champ_commande: { chapitre: 'funnels', titre: 'Extra questions on an order form', aide: 'The order form asks for the name, the email address and, for a physical product, the shipping address.' },
  rebours: { chapitre: 'funnels', titre: 'Countdowns that don’t exist here', aide: 'Here, each visitor gets their own countdown, from their first visit. It’s set to one day.' },
  rebours_fin: { chapitre: 'funnels', titre: 'Countdowns that open another page at the end', aide: 'Here, they stop at zero. Choose the step to open in the countdown.' },
  commande_prix: { chapitre: 'funnels', titre: 'Order pages without a price', aide: 'Choose the price in the step’s settings before you publish it.' },
  commande_devinee: { chapitre: 'funnels', titre: 'Order pages whose prices need a check', aide: 'We couldn’t see which of the product’s prices they offered. Keep the right ones in the step’s settings.' },
  commande_trop: { chapitre: 'funnels', titre: 'Order pages with more prices than allowed here', aide: 'An order form takes up to 10 prices, and an add-on or a one-click offer takes one. Only the first ones are kept.' },
  commande_devises: { chapitre: 'funnels', titre: 'Order pages with more than one currency', aide: 'An order form here sells in one currency. Only the first one is kept.' },
  commande_moyens: { chapitre: 'funnels', titre: 'Ways to pay that don’t exist here', aide: 'Here, customers pay by card, with Stripe or Whop.' },
  ajout_perdu: { chapitre: 'funnels', titre: 'Add-ons that couldn’t be attached', aide: 'Add them again in the step’s settings.' },
  limite_vente: { chapitre: 'funnels', titre: 'Order pages with a sales limit', aide: 'systeme.io doesn’t say how many were already sold. Put what’s left in the offer, under Sales limit.' },

  // E-mails
  mail_visuel: { chapitre: 'emails', titre: 'Emails made with the visual editor', aide: 'The text, links and images come over, without the layout. Read them before you send.' },
  mail_objet: { chapitre: 'emails', titre: 'Emails without a subject', aide: 'Write one before you send them.' },
  mail_moment: { chapitre: 'emails', titre: 'Emails whose timing couldn’t be read', aide: 'They come over turned off. Choose when they’re sent, then turn them on.' },
  mail_public: { chapitre: 'emails', titre: 'Newsletters whose audience isn’t complete', aide: 'A tag they were sent to, or kept away from, isn’t here. Choose who gets them before you send.' },
  mail_vide: { chapitre: 'emails', titre: 'Emails without any text', aide: 'Their subject comes over. Write the message before you turn them on.' },
  mail_coupe: { chapitre: 'emails', titre: 'Emails over 50,000 characters', aide: 'The end of the text is cut.' },
  mail_lien: { chapitre: 'emails', titre: 'Links and images in an email without a full address', aide: 'They’re left out. Add them again before you send.' },
  mail_prevu: { chapitre: 'emails', titre: 'Newsletters with a sending date', aide: 'systeme.io still sends them on that date. Cancel them there before you send them from here.' },
  mail_envoye: { chapitre: 'emails', titre: 'Newsletters already sent', aide: 'They stay at systeme.io.' },
  mail_champ: { chapitre: 'emails', titre: 'Personal details that don’t exist here', aide: 'The text still shows them in curly braces. Replace them before you send.' },

  // Règles
  regle_declencheur: { chapitre: 'rules', titre: 'Triggers that don’t exist here', aide: 'The automation comes without this trigger, or is left out if it had no other.' },
  regle_action: { chapitre: 'rules', titre: 'Actions that don’t exist here', aide: 'The automation comes without this action, or is left out if it had no other.' },
  regle_eteinte: { chapitre: 'rules', titre: 'Rules that were turned off', aide: 'Here, every automation comes turned off. Leave these off.' },
  regle_progressif: { chapitre: 'rules', titre: 'Rules that opened a course little by little', aide: 'Here, they open the whole course at once.' },
  regle_bouton: { chapitre: 'rules', titre: 'Rules that followed one form or one button of a page', aide: 'Here, they run for everyone who signs up on that page.' },
  regle_sms: { chapitre: 'rules', titre: 'Rules that send a text', aide: 'Here, texts only go to people who agreed to get them, and systeme.io doesn’t say who did. Ask for it on a form, next to the phone number.' },
  regle_longue: { chapitre: 'rules', titre: 'Rules with more than 10 triggers or 100 actions', aide: 'The rest is left out.' },
  regle_vide: { chapitre: 'rules', titre: 'Rules without a trigger or an action', aide: 'They did nothing, so they’re left out.' },
  regle_cible: { chapitre: 'rules', titre: 'Rules about something that isn’t here', aide: 'A tag, a course, a page or a campaign is missing. The automation comes without that part, or is left out if nothing remains.' },
} as const satisfies Record<string, Phrase>;

export type Code = keyof typeof PHRASES;
export const phrase = (c: string): Phrase | null => (Object.prototype.hasOwnProperty.call(PHRASES, c) ? PHRASES[c as Code] : null);

/** Une chose qui n'a pas suivi : son code, un détail à montrer (un nom, une adresse), et combien de fois. */
export interface Note { c: Code; v?: string; n?: number }

/** Les notes d'un élément, réunies quand elles se répètent. */
export class Carnet {
  private lignes = new Map<string, Note>();
  noter(c: Code, v?: string): void {
    const detail = v?.trim().slice(0, 200) || undefined;
    const cle = `${c}|${detail ?? ''}`, deja = this.lignes.get(cle);
    if (deja) deja.n = (deja.n ?? 1) + 1;
    // Au-delà de soixante détails, la chose se compte encore, sans être nommée.
    else if (detail && this.lignes.size >= 60) this.noter(c);
    else this.lignes.set(cle, detail ? { c, v: detail } : { c });
  }
  ajouter(notes: Note[]): void { for (const n of notes) this.noter(n.c, n.v); }
  notes(): Note[] { return [...this.lignes.values()]; }
}

/** Ce qui arrête un passage ; « abandon » : la personne y a renoncé avant d'écrire. */
export const ARRETS = {
  cle_refusee: { titre: 'systeme.io refused the key', aide: 'It may have been deleted there. Paste a new one, then continue.' },
  cle_absente: { titre: 'The key is missing', aide: 'Paste it again, then continue.' },
  muet: { titre: 'systeme.io isn’t answering', aide: 'We tried for a while. Nothing is lost: continue when it’s back.' },
  pause: { titre: 'You stopped the import', aide: 'What’s already here stays. Continue to bring over the rest.' },
  abandon: { titre: 'You canceled the import', aide: '' },
} as const;
export type Arret = keyof typeof ARRETS;

/** Les parties du compte, quand systeme.io n'a pas voulu les montrer avec cette clé. */
export const PARTIES: Record<string, string> = {
  tags: 'Tags', fields: 'Contact fields', contacts: 'Contacts', courses: 'Courses', enrollments: 'Enrollments', communities: 'Communities', members: 'Community members', files: 'Files', products: 'Products and prices', images: 'Product images', coupons: 'Coupon codes',
  funnels: 'Funnels', pages: 'Pages', campaigns: 'Campaigns', newsletters: 'Newsletters', rules: 'Automation rules',
};
/** Les listes de chaque chapitre. Vide parce qu'elles n'ont pas pu être lues, il ne l'est pas dans le compte. */
export const LISTES: Record<Chapitre, string[]> = { contacts: ['contacts'], courses: ['courses', 'communities'], products: ['products'], funnels: ['funnels'], emails: ['campaigns', 'newsletters'], rules: ['rules'] };

// Ce qui reste chez systeme.io, quel que soit le compte.
export const ABSENTS: { chapitre: Chapitre | null; titre: string; aide: string }[] = [
  { chapitre: 'courses', titre: 'What’s inside each lesson', aide: 'systeme.io doesn’t say which text or video goes with which lesson. Every lesson comes with its title: open it, then add its video and its text.' },
  { chapitre: 'courses', titre: 'Students’ progress', aide: 'Everyone starts with no finished lesson.' },
  { chapitre: 'courses', titre: 'Quizzes and assignments', aide: 'There are none here.' },
  { chapitre: 'courses', titre: 'Community posts and topics', aide: 'Your members come over, not what they wrote.' },
  { chapitre: 'products', titre: 'Past orders, invoices and consent records', aide: 'Download them from systeme.io before you close your account.' },
  { chapitre: 'products', titre: 'Subscriptions that are running', aide: 'Look in your Stripe account. The ones you find there can open your course here from their next payment: enter their Stripe product ID in the course. Ask the other customers to subscribe again here, then cancel there.' },
  { chapitre: 'products', titre: 'Reminders for unfinished orders', aide: 'There are none here.' },
  { chapitre: 'products', titre: 'The text on your buyers’ card statements', aide: 'Here, it comes from your Stripe or Whop account.' },
  { chapitre: 'products', titre: 'Tags an order page gave to buyers', aide: 'systeme.io only shares the ones a digital product gives. Choose the tags in each offer, or your automations that start with them won’t run.' },
  { chapitre: 'funnels', titre: 'Your domain name', aide: 'It still opens your pages at systeme.io. Once you connect it to this site, the links to your old pages open the new ones.' },
  { chapitre: 'funnels', titre: 'Websites and link in bio pages', aide: 'systeme.io only shares the pages of your funnels. Build the others again in a funnel here.' },
  { chapitre: 'funnels', titre: 'Deadlines', aide: 'systeme.io doesn’t share them. Set them again in the funnel’s settings: here, the days count from each visitor’s first visit.' },
  { chapitre: 'funnels', titre: 'Thank-you pages and one-click offers in search results', aide: 'Here, search engines can’t show them. To change that, tick the box in the step’s settings.' },
  { chapitre: 'funnels', titre: 'A/B tests', aide: 'Here, everyone sees the same page. Keep the step you prefer and delete the other.' },
  { chapitre: 'emails', titre: 'The name and address your emails come from', aide: 'Set yours in Settings › Sender before you send.' },
  { chapitre: 'emails', titre: 'People in the middle of a campaign', aide: 'systeme.io doesn’t say who is in it. The sequence comes with nobody in it.' },
  { chapitre: 'rules', titre: 'Workflows', aide: 'Only simple rules can be read. Build workflows again in Automations.' },
  { chapitre: null, titre: 'Lesson comments, blog articles, affiliates, bookings, sales pipelines, helpdesk messages and statistics', aide: 'They stay at systeme.io.' },
  { chapitre: null, titre: 'Connections with other tools', aide: 'Zapier, webhooks and other apps stay connected to systeme.io. Set them up again here.' },
];
