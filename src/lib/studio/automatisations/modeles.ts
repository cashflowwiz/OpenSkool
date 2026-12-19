// Les modèles d'automatisation proposés à la création : des textes simples à adapter, jamais allumés d'eux-mêmes.
import { nouvelId, type Declencheur, type Etape } from './modele';

export interface Modele { id: string; nom: string; description: string; reentry: boolean; faire: () => { triggers: Declencheur[]; steps: Etape[] } }

const email = (subject: string, body_md: string): Extract<Etape, { type: 'send_email' }> => ({ id: nouvelId(), type: 'send_email', subject, preview: '', body_md });
const attendre = (amount: number, unit: 'hours' | 'days'): Etape => ({ id: nouvelId(), type: 'wait', mode: 'duration', amount, unit });

export const MODELES: Modele[] = [
  {
    id: 'welcome', nom: 'Welcome after a sign-up', reentry: false,
    description: 'A welcome email right away, then a second one two days later, different if the first was opened.',
    faire: () => {
      const un = email('Welcome!', 'Hi {{first_name|there}},\n\nThanks for signing up, it’s great to have you here.\n\nOver the next few days you’ll get our best advice to get started. In the meantime, hit reply and tell me: what would you like help with?\n\nTalk soon');
      return {
        triggers: [{ type: 'form.submitted', filter: {} }],
        steps: [un, attendre(2, 'days'), {
          id: nouvelId(), type: 'if', match: 'all', conditions: [{ type: 'opened', not: false, email_step: un.id }],
          yes: [email('Where to start', 'Hi {{first_name|there}},\n\nNow that you’ve settled in, here is the first thing I’d do in your place: pick one goal for this month and write it down.\n\nReply with yours, I read every message.')],
          no: [email('Did you see this?', 'Hi {{first_name|there}},\n\nMy first email may have got lost, so here it is again in short: welcome, and tell me what you’d like help with. One line is enough.')],
        }],
      };
    },
  },
  {
    id: 'purchase', nom: 'Follow-up after a purchase', reentry: true,
    description: 'Checks in the day after an order, then asks for feedback a week later.',
    faire: () => ({
      triggers: [{ type: 'sale.paid', filter: {} }],
      steps: [
        attendre(1, 'days'),
        email('How is it going?', 'Hi {{first_name|there}},\n\nThank you for your order yesterday. Did you find everything you need to get started?\n\nIf something isn’t clear, just reply to this email.'),
        attendre(7, 'days'),
        email('A quick question', 'Hi {{first_name|there}},\n\nYou’ve had a week with it: what do you like most, and what would you improve?\n\nTwo lines are plenty, and they really help.'),
      ],
    }),
  },
  {
    id: 'failed-payment', nom: 'Failed subscription payment', reentry: true,
    description: 'Two reminders over three days, which stop as soon as a payment goes through.',
    faire: () => ({
      triggers: [{ type: 'subscription.past_due', filter: {} }],
      steps: [
        email('Your payment didn’t go through', 'Hi {{first_name|there}},\n\nYour last payment was declined. It’s usually an expired card or a limit at the bank.\n\nReply to this email if you need a hand updating your card.'),
        attendre(3, 'days'),
        email('Your access is about to stop', 'Hi {{first_name|there}},\n\nWe still couldn’t collect your payment. Without a valid card, your subscription will end.\n\nReply to this email and we’ll sort it out together.'),
        { id: nouvelId(), type: 'wait', mode: 'event', event: { type: 'charge.succeeded', filter: {} }, amount: 10, unit: 'days', on_timeout: 'exit' },
        { id: nouvelId(), type: 'goal', events: [{ type: 'charge.succeeded', filter: {} }], otherwise: 'continue' },
        email('All set, thank you', 'Hi {{first_name|there}},\n\nYour payment went through and your access continues as before. Thank you!'),
      ],
    }),
  },
  {
    id: 'declined-upsell', nom: 'Follow-up on a declined upsell', reentry: true,
    description: 'One email the next day, only to people who haven’t bought the offer in the meantime.',
    faire: () => ({
      triggers: [{ type: 'upsell.declined', filter: {} }],
      steps: [attendre(1, 'days'), {
        id: nouvelId(), type: 'if', match: 'all', conditions: [{ type: 'bought', not: false, offer_id: null, any: false }],
        yes: [],
        no: [email('Still thinking about it?', 'Hi {{first_name|there}},\n\nYesterday you passed on an offer that goes well with your order. No problem at all.\n\nIf you have a question about it, or if you changed your mind, just reply to this email.')],
      }],
    }),
  },
];
