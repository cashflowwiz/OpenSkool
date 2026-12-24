# OpenSkool

OpenSkool is a members area to sell and teach your own online courses: courses split into sections and lessons
(video from YouTube, Vimeo, Wistia, Loom, Bunny Stream and more, plus text), progress tracking, comments, notifications, a Skool-style community,
passwordless login, and an admin panel with revenue (MRR, ARR), members and churn. Payments come
from **Stripe** or **Whop**. The interface is in English.

It is the same software as [OpenFunnel](https://github.com/cashflowwiz/OpenFunnel), set to start with courses and
community. The day you want funnels, offers, emails, texts, automations and affiliates, turn them on in admin › Settings ›
Tools: your courses, your members and your payments stay where they are.

**[Launch with EO](https://openfunnel.org/launch/openskool)** · **[See the page and the screens](https://openskool.eo.live)** · **[What's new](CHANGELOG.md)**

**[English](#english)** · **[Français](#français)**

---

## English

### What you get

| For your members | For you (admin) |
| --- | --- |
| Courses › sections › lessons, video from YouTube, Vimeo, Wistia, Loom and more | Figures: MRR, ARR, revenue per day, revenue per subscriber |
| Lesson text with tables, questions that unfold and one tab per part; progress, "mark as done", thumbs up | Members, churn (who left and when), gift an access; for each member, the lessons opened and finished and the share of each video watched |
| Comments under every lesson, notifications | Moderate comments and community posts |
| Community: categories, polls, GIFs, attachments (you approve posts with links or files) | Courses: sections, lessons, drafts |
| "My account": purchases, receipts, manage the subscription | Announcements by e-mail, call-to-action cards, tracking pixels |
| Login by e-mail code or link, no password | Brand (name, logo, colour), sales page, payments |

Stack: Next.js 16 (App Router), React 19, Postgres. No external service is needed to try it locally.

### 1. Try it on your computer (5 minutes)

Requirements: Node.js 20.9 or later.

```bash
npm install
npm run dev
```

Open http://localhost:3210. A built-in database (PGlite, stored in `.data/`) is created on the spot.
The terminal prints a **setup code** such as `ABCD-EFGH`: you need it on the first screen.

E-mails (login codes, welcome e-mails) are not sent locally: they are written as files in `.outbox/`,
and the login code is in the subject line.

Want a site already full of demo data (24 fake customers, revenue, comments)? Run `npm run db:seed`
before `npm run dev`, then log in as `admin@example.com`.

### 2. First run

The first visit opens `/installation`, four steps:

1. **Account**: your e-mail, the setup code (the launch page fills it in; locally, the terminal prints it), then your name.
   You become the trainer and administrator.
2. **Brand**: the name of your school, a logo (PNG, JPEG or WebP, 1 MB max), a colour, a support e-mail
   and the links shown in the footer.
3. **What to start with**: courses and community (already chosen), or everything; and two sample courses if you want them.
4. **Payment**: connect Stripe or Whop now, or later from admin › Integrations › Payments.

Everything set here can be changed later in the admin.

Keep the setup code: online, it logs you back in until the site has an e-mail service, then it opens nothing. If it is
lost: locally, restart `npm run dev` (a new one is printed each time); online, read the server log again, or set
`SETUP_TOKEN` to a code of your choice (8 characters or more) and restart.

### 3. Put it online with ExtraOrbital (recommended)

[ExtraOrbital](https://extraorbital.dev) hosts the site, its Postgres database and its e-mail sending,
and fills most settings by itself from `.env.example`.

**From your browser.** Open **[openfunnel.org/launch/openskool](https://openfunnel.org/launch/openskool)**, name your site and allow access to your
ExtraOrbital account. About a minute later, the page gives you its address and its setup code, and opens the first run. No
terminal, nothing to install. The *Update a site* tab puts the latest version on a site launched there: your content, your
members and your settings stay. The access you give lasts an hour at most, is used for nothing else and is never kept.
With several teams on ExtraOrbital, the site goes into your default one.

**From a terminal**, in this folder:

```bash
npx extraorbital add neon          # a Postgres database for the project
npx extraorbital deploy            # builds and puts the site online, prints its address
npx extraorbital logs --prod       # the server log: the setup code is there
```

`npm run deploy` does the same as the second line. Then open the printed address: it starts the first run.

What ExtraOrbital fills for you, at every deploy:
- `SITE_URL`: the site's address (your own domain once it is live);
- `REGLAGES_CLE`: a random encryption key, created once and kept;
- `ADMIN_EMAILS`: the e-mail of the account that deploys;
- `POSTGRES_URL`: from the `neon` database.

**Your own domain and e-mails.** Login codes must be e-mailed, so the site needs a sending domain. In your browser: open
your project on ExtraOrbital, connect or buy a domain in its *Domains* tab and make it the primary one, then choose
*Update a site* on the launch page. From a terminal:

```bash
npx extraorbital domains check myacademy        # available names and prices
npx extraorbital domains buy myacademy.com      # or: domains attach courses.example.com --wait
npx extraorbital emails                         # sending status
npx extraorbital deploy                         # once more, so the site picks up the domain
```

With a domain, `SES_API_URL`, `SES_API_KEY` and `SES_FROM_DOMAIN` are set for you: e-mails leave from
`connexion@e.myacademy.com` under your brand name, and mail sent to `@myacademy.com` is forwarded to you.

Before deploying, `npx extraorbital deploy --check` lists any variable production would still lack.
`npx extraorbital deployments` lists versions and `npx extraorbital rollback` goes back one.

### 4. Other hosts

#### Vercel

1. Create a Postgres database (Neon, Supabase, Vercel Postgres…).
2. Import the project in Vercel and set the variables of `.env.example` in Project › Settings ›
   Environment Variables, replacing every `{…}` template with a real value:
   - `SITE_URL=https://your-domain`;
   - `POSTGRES_URL` or `DATABASE_URL`;
   - `REGLAGES_CLE`: generate it with `openssl rand -hex 32`;
   - `ADMIN_EMAILS`: your e-mail, or leave it empty;
   - `MAIL_FROM`, plus `RESEND_API_KEY` or your own SES keys.
3. On Vercel's free plan, delete `vercel.json`: it asks for a call every minute, which that plan refuses. Courses and
   community do without it.
4. Deploy, then read the setup code in the function logs (or set `SETUP_TOKEN` beforehand).

#### Docker (your own server)

```bash
cp .env.example .env      # fill SITE_URL, REGLAGES_CLE, MAIL_FROM and an e-mail service
docker compose up -d      # the site on port 3000 + a Postgres database
docker compose logs app | grep -i installation    # the setup code
```

`docker-compose.yml` sets `DATABASE_URL` to its own Postgres; set `POSTGRES_PASSWORD` in your shell or in
`.env`. Put a reverse proxy with HTTPS (Caddy, Nginx, Traefik) in front of port 3000: login cookies are
HTTPS-only. The image alone: `docker build -t openskool .`, with `DATABASE_URL` pointing to any Postgres.

### 5. Settings

Every variable is explained in [`.env.example`](.env.example). Most settings live in the admin:

| Admin tab (Settings holds Identity, Google, Sales page, Levels, Tools; Integrations holds Payments, Giphy, Pixels, systeme.io) | What |
| --- | --- |
| Payments | Stripe and Whop keys (stored encrypted), webhook addresses to copy, products that open the whole area |
| Identity | Name, description, logo, browser-tab icon, colour, support e-mail, footer links |
| Google | The site's address, title and description on Google, share image for social networks, whether Google may list the sales page |
| Invites | Links that open free access, see below |
| Activity | Members active per day, week and month, visits, visitors and conversion of the sales page |
| Sales page | The home page for visitors, like a Skool About page: title, video, up to six images, your name and photo, the number of members, promise, bullet points, price, button, payment link or Whop checkout |
| Tools | Courses and community alone, or everything, see below |
| Pixels | Google Analytics, Google Ads, Meta, TikTok |
| systeme.io | Brings your courses and communities over, see below |
| Courses | Sections, lessons; each course gets the product reference of your payment provider |

Time zone and currency: `TIMEZONE` (default UTC) and `CURRENCY` (default USD).

#### Coming from systeme.io

1. In systeme.io, in your profile settings, create an API key, not an MCP key, under *MCP & API keys*.
2. Paste it in admin › Integrations › systeme.io.
3. Look at what was found, then confirm.

Your courses come over with their title, description, image, modules and lesson titles, along with the people who have the
whole course. Each course stays a draft until you publish it, nobody gets an e-mail, and importing again adds nothing twice.
systeme.io doesn't share the video and the text of lessons: add them before you publish. Students' progress doesn't come over.
There is one community here, and any course opens it: each community you had there becomes a course without lessons, which
lets its members in. Posts, comments, quizzes, assignments and certificates stay there.
With [everything on](#turning-everything-on), your contacts, products, funnels, e-mails and rules come over too.

The key is only used to read: nothing changes in systeme.io. On a host that sleeps between two visits and has no call every
minute, keep the page open until it's done.

#### Turning everything on

Choose *Everything* in admin › Settings › Tools. The admin becomes a studio with one module per tool: funnels, offers,
sales, contacts, emails, texts, automations, affiliates. Your courses keep their own module, and your members are added to
your contacts. You can go back to courses and community alone at any time: nothing is deleted, and what is online stays
online. [OpenFunnel's notice](https://github.com/cashflowwiz/OpenFunnel#readme) explains each module and how to set it.

Sequences, scheduled sends and renewals need a call every minute. A server that stays up (Docker, `npm start`) makes it by
itself, and ExtraOrbital sets it for you. On another host, set `CRON_SECRET` and have a scheduler call
`https://your-site/api/cron` every minute with the header `Authorization: Bearer <CRON_SECRET>`.

### 6. Payments

When someone pays, the provider calls the site; the site creates the member's account, opens their access
and e-mails them a login link. Nobody needs an account before paying.

**Stripe**
1. Developers › API keys: create a **restricted key** (read access is enough, plus write on Customer
   portal if members should manage their subscription) and paste it in admin › Integrations › Payments.
2. Developers › Webhooks › Add destination: the address shown in admin › Integrations › Payments
   (`https://your-site/api/paiements/stripe`), with these events: `checkout.session.completed`,
   `checkout.session.async_payment_succeeded`, `customer.subscription.created`,
   `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`,
   `invoice.payment_failed`, `charge.refunded`. Paste its signing secret (`whsec_…`) in the admin.
3. In each course (admin › Courses), enter the Stripe product (`prod_…`) or price (`price_…`) and the
   Payment Link (`https://buy.stripe.com/…`). A product listed under *All-access products* opens every course.

**Whop**
1. Developer › Webhooks (API v1): the address `https://your-site/api/paiements/whop`, events
   `membership.activated`, `membership.updated`, `membership.deactivated`, `payment.succeeded`,
   `refund.created`, `refund.updated`. Paste its secret in admin › Integrations › Payments.
2. In each course, enter the Whop product (`prod_…`) or plan (`plan_…`). On the sales page, a Whop plan
   shows Whop's checkout embedded in the page.
3. To try a purchase without real money: use an account on sandbox.whop.com and set `WHOP_SANDBOX=1`.

**When a subscriber leaves** (Whop and Stripe alike): a subscriber who cancels, or whose subscription the provider
ends before term, keeps access until the last day of the period they paid for, and still counts as a member
until then (community card, figures, activity, announcement recipients). Access then closes by itself. Only a
full refund closes it at once.

**Another provider** (Paddle, Lemon Squeezy, PayPal…): add `src/lib/paiements/<id>.ts` with a `recevoir`
function that checks the signature and turns the event into a `CommandeNormalisee`, using `whop.ts` and
`stripe.ts` as models; register its secrets in `src/lib/reglages.ts` and add it to `FOURNISSEURS` in
`src/lib/paiements/index.ts`. The admin and the first run then show it on their own.

**Free access**: admin › Members › *Give access* opens one course or the whole area to any e-mail.

**Invitation links** (admin › Invites): a link you share. When creating it you choose:
- what it opens: the whole area (including courses published later) or one course; the community comes with it;
- for how long: unlimited, or 7, 14, 30, 90 days or 1 year, after which access closes by itself;
- for how many people: unlimited, or a number of seats;
- until when the link works: no end, or a date.

What a link never gives: administrator rights, or revenue (the access is free and does not count in MRR or churn).
The link alone logs nobody in: the person enters their e-mail, confirms it with the usual code, and only then
gets access. *Stop link* stops new entries; *Stop and remove access* also closes the access it gave.

### 7. Security

- **No password.** Login by a 6-digit code or a link, single use, valid 15 minutes (three days for the link of the welcome
  e-mail), stored as a hash;
  5 tries per code and 10 wrong codes per address per day; the same answer whether the address is a
  member or not. Sessions are stored in the database and revocable, in an `__Host-` httpOnly cookie. While a
  site has no e-mail service, its administrator, and nobody else, logs in with the setup code.
- **The first run is protected** by the setup code, so nobody can claim a fresh site before you.
- **Payments**: every webhook is signed and checked in constant time on the raw body; Stripe state is
  read again from Stripe's API. Access comes only from the provider's confirmed state.
- **Secrets pasted in the admin** are encrypted (AES-256-GCM) with `REGLAGES_CLE`. Keep that key safe and
  never change it once set.
- A locked lesson sends neither its video nor its text to the browser. Logos are PNG, JPEG or WebP only
  (no SVG, which can carry scripts). A community post with a link, a video or an attachment waits for your approval.
- Parameterised SQL, Markdown without raw HTML, a nonce-based Content Security Policy, the page cannot be
  framed, and members never see each other's e-mail addresses.
- Lesson videos: paste a YouTube, Vimeo, Wistia, Loom, Bunny Stream, Dailymotion, Google Drive, Cloudflare Stream or Mux link, or
  the address of an .mp4 file. Only the player addresses rebuilt by the app are framed. Where your host allows it, restrict
  embedding to your domain (Vimeo: "Hide from Vimeo").

### 8. Development

```bash
npm run typecheck    # TypeScript
npm test             # tests on an in-memory database
npm run test:pilote  # the same tests through the real Postgres driver
npm run db:seed      # demo data
npm run installation:code   # print a new setup code (site not installed yet)
```

The schema is in `db/*.sql`. It is applied at start-up when it changes, and every file can be replayed: to evolve
it, add `alter table … add column if not exists …` at the end. Code and comments are in French.

This repository and [OpenFunnel](https://github.com/cashflowwiz/OpenFunnel) hold the same code. Only
`src/lib/edition.ts` differs: it says what a new site starts with. Changes are made in OpenFunnel, then copied here, so
send your issues and pull requests there.

The design system (colours, type, spacing, icons and the rule of each component) is in `design-system/`.

### 9. Roadmap: what it takes to make it a real product

Each line says what it is, why it helps, and where it stands: **done**, **partly** or **to do**. *With everything on*
means once the other tools are turned on in admin › Settings › Tools.
It is a list of landmarks: not everything has to be built, least of all at the start.

**Coming soon**
- A mobile app for the members area: your courses and your community on your members' phones. *To do; today, they open in the phone's browser.*
- Ad conversion tracking: each sign-up and each sale reported to your ad accounts, so you know which ads bring students. *To do; today, the Google, Meta and TikTok tags only count visits.*

**Selling**
- Stripe as well as Whop: trainers keep the payment tool they know, and Stripe is the most common. *Done.*
- Several prices per course (monthly, yearly, one-off, instalments): every trainer sells their own way. *Done with everything on, in Offers; with courses and community alone, a course has a single purchase link.*
- Stripe checkout inside the page, like Whop's: buyers never leave the site, so fewer drop out. *To do.*
- Discount codes and free trials set from the admin: launch an offer without touching code. *Done with everything on, in Offers.*
- Bundles of several courses at one price: a bigger basket per customer. *Done with everything on: an offer opens as many courses as you like.*
- An offer right after a purchase (the next course): more revenue without ads. *Done with everything on: upsells and downsells in one click.*
- Affiliates: a link for each one and a commission on the sales they bring: happy students become sellers. *Done with everything on: commissions on sales and renewals, with Stripe as with Whop, held for a set number of days and lowered when you refund, and a space where affiliates follow their sales. You pay them yourself, then mark it as paid.* In France, the tracking cookie needs the visitor's consent.
- Invoices in the trainer's name, with VAT: required by business customers. *Partly: Stripe or Whop receipts are shown.*

**Catalogue and public pages**
- A public catalogue of every course: visitors see everything on sale without an account. *To do.*
- One sales page per course (promise, curriculum, price, reviews, FAQ, button): each course sells on its own. *Done with everything on: a funnel for each course; with courses and community alone, there is one sales page for the whole area.*
- Curriculum visible before buying, with one or two free lessons: a taste makes people buy. *Partly: locked lessons are blurred, but only after logging in.*
- Student reviews and testimonials: proof sells best. *Partly, with everything on: testimonials on your funnel pages; nothing collects your students' reviews yet.*
- Edit pages with blocks, no developer: the trainer changes their sales page alone. *Done with everything on: the drag-and-drop editor of the funnels.*

**Languages and countries**
- Choice of interface language (English, French, Spanish, German…): opens the product to creators in every country. *Partly: the interface, e-mails and demo are in English since 16 December 2026; no language switch yet.*
- Language chosen by each student: trainers often teach students from several countries. *To do.*
- Translated courses, one version per language: sell the same course in several countries. *To do.*
- Currency and time zone settings: amounts and dates are right everywhere. *Done.*

**Being found on Google and by AI assistants**
- Public pages open to Google (catalogue, sales pages): *Partly: the sales page, if the trainer allows it (admin › Settings › Google).*
- A sitemap and robots file for Google: every public page gets found. *Done for the sales page.*
- Title, description and share image: a link shared on social networks looks right. *Partly: one setting for the whole area and its sales page.*
- "Course" data Google can read (price, rating, length): stars and price show in search results. *To do.*
- Free articles (blog): brings visitors without paying for ads. *To do.*
- Fast pages, measured: Google ranks fast sites higher. *To do.*

**Course content**
- Upload videos directly, no Vimeo account: most trainers do not have one. *To do.*
- Downloadable files in each lesson (PDFs, templates): course material is expected. *Partly: a link in the lesson text.*
- A simple text editor, like a document: today text is written with formatting symbols. *To do.*
- Quizzes and exercises: check that students understood. *To do.*
- Completion certificate: much requested, especially in professional training. *To do.*
- Lessons released over time (one a week, or after the previous one): keeps students active and protects content. *To do.*
- Live sessions and replays, with a calendar: group calls are at the heart of many offers. *To do.*
- Import courses from another platform: switching without redoing everything is what wins a customer. *Partly: from systeme.io, communities included, without the video and the text of lessons, which it doesn't share. To do: Teachable, Kajabi, Podia, Skool.*

**For students**
- Progress, completed lessons, comments, notifications, "My account" page: *Done.*
- An app to install on the phone: students come back more often. *To do.*
- Search across courses: find a lesson with one word. *To do.*
- E-mail reminder when a student stalls: students who finish buy again. *To do.*

**Community**
- Feed with categories, polls, GIFs, attachments and approval by the trainer: *Done.*
- Private messages between members: conversations stay in the area. *Done: Messages, from a member's profile; links refused for members.*
- Points and a leaderboard of the most active members: brings members back, as on Skool. *Done: one like received from another member = one point, nine levels at Skool's thresholds, level names set by the trainer (admin › Settings › Levels), leaderboards over 7 days, 30 days and all time.*
- Events with sign-up: keeps the community alive. *To do.*

**E-mails**
- Login code, welcome, announcements to all members: *Done.*
- E-mail texts the trainer can edit: write in their own voice. *Partly, with everything on: broadcasts and sequences; the login and welcome e-mails are fixed.*
- Automatic sequences (multi-day welcome, abandoned-purchase reminder): sell and retain without thinking about it. *Partly, with everything on: sequences and automations; no reminder for an abandoned purchase yet.*
- Connection to Brevo, Mailchimp or Kit: trainers keep their e-mail tool. *To do.*

**Admin and figures**
- Monthly and yearly revenue, subscribers, churn, daily revenue: *Done.*
- Export subscribers and payments to a spreadsheet: for the accountant, or to move elsewhere. *Partly, with everything on: contacts and funnel orders, as CSV.*
- Each student's progress and the lessons where they drop off: know what to improve. *To do.*
- Several administrators with different rights (assistant, moderator): get help without opening everything. *Partly: a list of administrators, all with the same rights.*
- Connection to Zapier or Make: plug in any other tool. *Partly, with everything on: signed webhooks send any event to another tool.*

**Law and trust**
- Legal notice, terms of sale, privacy policy: required to sell in France and Europe. *To do.*
- Cookie banner as soon as an advertising pixel is set: required in Europe. *To do.*
- "I accept the terms" box and right of withdrawal at checkout: required for online sales. *To do.*
- Delete one's account and download one's data: every student's right in Europe. *To do.*

**Installation and updates**
- Guided deployment on ExtraOrbital, step-by-step first run: *Done.*
- A "Launch with EO" button on the product's site: a name, an approval, and the site is online, no terminal. *Done: https://openfunnel.org/launch/openskool.*
- Receive product updates without losing settings: customers get the fixes. *Done on ExtraOrbital, when you ask for it: the "Update a site" tab of the same page. Changes made to the code itself are replaced.*
- Automatic backups and restore: nothing gets lost. *To do, depends on the host.*
- Self-hosting with Docker actually tried: *to do, the files are ready but untested.*
- An online demo site: customers try before buying. *To do.*

**Security and reliability**
- Passwordless login, verified payments, encrypted secrets: *Done.*
- Alert the trainer when a payment or an e-mail fails: they know before their students do. *To do.*
- Device limit per account: stops one access being shared by several people. *To do.*
- Videos protected against sharing: *Partly: Vimeo restricted to the domain.*

**Seen in Skool's settings**
- Name, description, logo, browser-tab icon, share image, address: the area introduces itself at a glance. *Done.*
- Invitation link: see section 6 for what it grants. *Done.*
- Public area that anyone can read and only members can post in: makes people want to join, and Google sees it. *To do.*
- Questions asked on joining (who are you, what is your goal): the trainer knows their members from day one. *To do.*
- Welcome video shown to new members: they know where to start. *To do.*
- Automatic private message to new members: a personal welcome with no effort. *To do, after private messages.*
- Chat and posting unlocked from a given level: fewer unwanted messages. *To do: points and levels are there.*
- Video shown to someone who cancels: one last chance to keep them. *To do.*
- Useful links in the area's info box: key resources one click away. *Partly: the footer links.*
- Open a member's access from another tool (Zapier, automatic address): without going through the admin. *To do.*
- Already there, as on Skool: custom address, support e-mail, dashboard, Meta pixel, Google Ads tracking, access opened on payment with no approval step.

**Compared with Skool's two plans** (Skool's pricing page, help center and interface, read on December 19 and 24, 2026)

|  | OpenSkool | Skool Hobby | Skool Pro |
| --- | --- | --- | --- |
| Price | Free; you pay your host | $9/month | $99/month |
| Fee on each sale | None (only Stripe's or Whop's own fee) | 10% + 30¢ | 2.9% + 30¢ (3.9% above $899) |
| Members, courses, videos | Unlimited (videos on YouTube, Vimeo, Wistia, Loom…) | Unlimited | Unlimited |
| Community feed | Done | Yes | Yes |
| Private messages between members | Done | Yes | Yes |
| Points, levels, leaderboards | Done | Yes | Yes |
| Courses unlocked by purchase, by level or after a number of days | Partly: by purchase only | Yes | Yes |
| Paid tiers, free trial, yearly, lifetime | Done with everything on | Yes | Yes |
| Calendar and events | To do | Yes | Yes |
| Live video calls | To do | Unlimited | Unlimited |
| Your own domain | Done | No | No, a name you choose on skool.com |
| Affiliates | Done with everything on | No | Yes |
| Admins and moderators | Partly: several admins, same rights | 1 | Up to 30 |
| Webinars | To do | No | Yes |
| Analytics | MRR, ARR, revenue per subscriber, churn, activity, sales page conversion | Members, revenue, traffic, conversion | Plus revenue per member, lifetime value, retention cohorts |
| "Powered by Skool" banner, other communities suggested to your members | Never shown | Shown | Can be hidden |
| Screens in other languages | To do: in English only for now | 11 languages | 11 languages |
| **Plugins** | | | |
| Questions asked on joining | To do | Yes | Yes |
| Chat unlocked from a level | To do | Yes | Yes |
| Posting unlocked from level 2 or 3 | To do | Yes | Yes |
| Automatic message to new members | To do | No | Yes |
| Welcome video | To do | No | Yes |
| Video shown to someone who cancels | To do | No | Yes |
| Zapier, webhook to open an access | To do | No | Yes |
| Meta pixel, Google Ads tracking | Done (plus Google Analytics and TikTok) | No | Yes |
| Useful links on the community card | Partly: the footer links | No | Yes |

**Selling it as a product**
- Choose the model: hosted subscription service, or a template to install yourself: everything else depends on it. *Decided: free and open source, for anyone to install.*
- Several schools on one server: needed for a subscription service. *To do if subscription is chosen.*
- Licence: says what anyone may do with the code. *Done: MIT-0, in LICENSE. No conditions.*
- Online help with short videos: customers set up without calling. *Partly: this guide.*
- Support and a status page: reassures paying customers. *To do.*

---

## Français

C'est le même logiciel qu'[OpenFunnel](https://github.com/cashflowwiz/OpenFunnel), réglé pour démarrer avec les formations et
la communauté. Le jour où vous voulez des tunnels, des offres, des e-mails, des SMS, des automatisations et des affiliés,
ouvrez-les dans admin › Settings › Tools : vos formations, vos membres et vos paiements restent où ils sont.

### Ce que vous obtenez

| Pour vos membres | Pour vous (admin) |
| --- | --- |
| Formations › sections › leçons, vidéo YouTube, Vimeo, Wistia, Loom et d'autres | Chiffres : MRR, ARR, revenus par jour, revenu par abonné |
| Texte des leçons avec tableaux, questions à dérouler et un onglet par partie ; progression, « fait », pouces | Membres, départs (qui est parti et quand), offrir un accès ; pour chaque membre, les leçons ouvertes et terminées et la part de chaque vidéo regardée |
| Commentaires sous chaque leçon, notifications | Modérer commentaires et publications |
| Communauté : catégories, sondages, GIF, pièces jointes (vous validez les publications avec lien ou fichier) | Formations : sections, leçons, brouillons |
| « My account » : achats, reçus, gérer son abonnement | Annonces par e-mail, encarts d'appel à l'action, pixels de suivi |
| Connexion par code ou lien e-mail, sans mot de passe | Identité (nom, logo, icône, description), Google, page de vente, paiements, liens d'invitation |

Technique : Next.js 16, React 19, Postgres. Aucun service extérieur n'est nécessaire pour l'essayer.

### 1. L'essayer sur son ordinateur (5 minutes)

Il faut Node.js 20.9 ou plus récent.

```bash
npm install
npm run dev
```

Ouvrez http://localhost:3210. Une base intégrée (PGlite, rangée dans `.data/`) se crée toute seule.
Le terminal affiche un **code d'installation** du type `ABCD-EFGH` : il est demandé au premier écran.

En local, les e-mails ne partent pas : ils sont écrits dans le dossier `.outbox/`, et le code de connexion
est dans l'objet.

Pour un site déjà rempli (24 clients fictifs, revenus, commentaires) : `npm run db:seed` avant
`npm run dev`, puis connexion avec `admin@example.com`.

### 2. Premier démarrage

La première visite ouvre `/installation`, en quatre étapes :

1. **Compte** : votre e-mail, le code d'installation (la page de lancement le remplit ; en local, le terminal l'affiche),
   puis votre nom. Vous devenez formateur et administrateur.
2. **Marque** : le nom de votre école, un logo (PNG, JPEG ou WebP, 1 Mo au plus), une couleur, un e-mail
   de support et les liens du pied de page.
3. **Point de départ** : les formations et la communauté (déjà choisies), ou tout ; et deux formations d'exemple si vous les voulez.
4. **Paiement** : brancher Stripe ou Whop tout de suite, ou plus tard dans admin › Integrations › Payments.

Tout se modifie ensuite dans l'admin.

Gardez le code d'installation : en ligne, il vous reconnecte tant que le site n'a pas de service d'e-mail, puis il n'ouvre
plus rien. Code perdu : en local, relancez `npm run dev` (un nouveau code s'affiche à chaque démarrage) ; en ligne, relisez
le journal du serveur, ou posez `SETUP_TOKEN` (8 caractères ou plus, au choix) et redémarrez.

### 3. Mettre en ligne avec ExtraOrbital (recommandé)

[ExtraOrbital](https://extraorbital.dev) héberge le site, sa base Postgres et l'envoi de ses e-mails, et
remplit seul la plupart des réglages à partir de `.env.example`.

**Depuis votre navigateur.** Ouvrez **[openfunnel.org/launch/openskool](https://openfunnel.org/launch/openskool)**, donnez un nom à votre site et autorisez l'accès à votre
compte ExtraOrbital. Une minute plus tard environ, la page vous donne son adresse et son code d'installation, et ouvre le
premier démarrage. Pas de terminal, rien à installer. L'onglet *Update a site* met la dernière version sur un site lancé
de là : votre contenu, vos membres et vos réglages restent. L'accès donné dure une heure au plus, ne sert à rien d'autre et
n'est jamais gardé. Avec plusieurs équipes chez ExtraOrbital, le site va dans celle par défaut.

**Depuis un terminal**, dans ce dossier :

```bash
npx extraorbital add neon          # une base Postgres pour le projet
npx extraorbital deploy            # construit et met en ligne, affiche l'adresse du site
npx extraorbital logs --prod       # le journal du serveur : le code d'installation s'y trouve
```

`npm run deploy` fait la même chose que la deuxième ligne. Ouvrez ensuite l'adresse affichée : le premier
démarrage commence.

Ce qu'ExtraOrbital remplit pour vous, à chaque mise en ligne :
- `SITE_URL` : l'adresse du site (votre domaine dès qu'il est actif) ;
- `REGLAGES_CLE` : une clé de chiffrement tirée au hasard une fois, puis gardée ;
- `ADMIN_EMAILS` : l'e-mail du compte qui déploie ;
- `POSTGRES_URL` : depuis la base `neon`.

**Votre domaine et vos e-mails.** Les codes de connexion partent par e-mail : le site a besoin d'un domaine d'envoi. Dans
votre navigateur : ouvrez votre projet chez ExtraOrbital, reliez ou achetez un domaine dans son onglet *Domains* et faites-en
le domaine principal, puis choisissez *Update a site* sur la page de lancement. Depuis un terminal :

```bash
npx extraorbital domains check monecole          # noms libres et prix
npx extraorbital domains buy monecole.fr         # ou : domains attach cours.exemple.fr --wait
npx extraorbital emails                          # état de l'envoi
npx extraorbital deploy                          # une fois de plus, pour que le site prenne le domaine
```

Avec un domaine, `SES_API_URL`, `SES_API_KEY` et `SES_FROM_DOMAIN` sont posées pour vous : les e-mails
partent de `connexion@e.monecole.fr` sous le nom de votre marque, et le courrier écrit à `@monecole.fr`
vous est renvoyé.

Avant de mettre en ligne, `npx extraorbital deploy --check` liste les variables qui manqueraient.
`npx extraorbital deployments` liste les versions et `npx extraorbital rollback` revient à la précédente.

### 4. Autres hébergeurs

#### Vercel

1. Créez une base Postgres (Neon, Supabase, Vercel Postgres…).
2. Importez le projet dans Vercel et posez les variables de `.env.example` dans Project › Settings ›
   Environment Variables, en remplaçant chaque modèle `{…}` par une vraie valeur :
   - `SITE_URL=https://votre-domaine` ;
   - `POSTGRES_URL` ou `DATABASE_URL` ;
   - `REGLAGES_CLE` : à tirer avec `openssl rand -hex 32` ;
   - `ADMIN_EMAILS` : votre e-mail, ou vide ;
   - `MAIL_FROM`, avec `RESEND_API_KEY` ou vos propres clés SES.
3. Avec la formule gratuite de Vercel, supprimez `vercel.json` : il demande un appel par minute, qu'elle refuse. Les
   formations et la communauté s'en passent.
4. Déployez, puis lisez le code d'installation dans les journaux des fonctions (ou posez `SETUP_TOKEN` avant).

#### Docker (votre serveur)

```bash
cp .env.example .env      # remplir SITE_URL, REGLAGES_CLE, MAIL_FROM et un service d'e-mail
docker compose up -d      # le site sur le port 3000 + une base Postgres
docker compose logs app | grep -i installation    # le code d'installation
```

`docker-compose.yml` relie `DATABASE_URL` à sa propre base ; posez `POSTGRES_PASSWORD` dans votre terminal
ou dans `.env`. Placez devant le port 3000 un proxy en HTTPS (Caddy, Nginx, Traefik) : les cookies de
connexion ne passent qu'en HTTPS. L'image seule : `docker build -t openskool .`, avec `DATABASE_URL`
vers n'importe quel Postgres.

### 5. Réglages

Chaque variable est expliquée dans [`.env.example`](.env.example). L'essentiel se règle dans l'admin :

| Onglet de l'admin (Settings réunit Identity, Google, Sales page, Levels, Tools ; Integrations réunit Payments, Giphy, Pixels, systeme.io) | Contenu |
| --- | --- |
| Payments | Clés Stripe et Whop (gardées chiffrées), adresses de webhook à copier, produits qui ouvrent tout l'espace |
| Identity | Nom, description, logo, icône d'onglet, couleur, e-mail de support, liens du pied de page |
| Google | L'adresse du site, le titre et la description sur Google, l'image de partage sur les réseaux, et si Google peut trouver la page de vente |
| Invites | Des liens qui ouvrent un accès offert, voir plus bas |
| Activity | Membres actifs par jour, semaine et mois, visites, visiteurs et conversion de la page de vente |
| Sales page | L'accueil des visiteurs, comme la page About d'un Skool : titre, vidéo, six images au plus, votre nom et votre photo, le nombre de membres, promesse, points, prix, bouton, lien de paiement ou caisse Whop |
| Tools | Les formations et la communauté seules, ou tout, voir plus bas |
| Pixels | Google Analytics, Google Ads, Meta, TikTok |
| systeme.io | Reprend vos formations et vos communautés, voir plus bas |
| Courses | Sections, leçons ; chaque formation reçoit la référence du produit chez votre moyen de paiement |

Fuseau horaire et devise : `TIMEZONE` (UTC par défaut) et `CURRENCY` (USD par défaut).

#### Si vous venez de systeme.io

1. Chez systeme.io, dans les réglages de votre profil, créez une clé API, pas une clé MCP, sous *MCP & API keys*.
2. Collez-la dans admin › Integrations › systeme.io.
3. Regardez ce qui a été trouvé, puis confirmez.

Vos formations arrivent avec leur titre, leur description, leur image, leurs modules et les titres des leçons, et avec les
personnes qui ont la formation entière. Chacune reste un brouillon jusqu'à ce que vous la publiiez, personne ne reçoit
d'e-mail, et recommencer n'ajoute rien en double. systeme.io ne donne ni la vidéo ni le texte des leçons : ajoutez-les avant de
publier. La progression des élèves ne suit pas. Il y a une seule communauté ici, et n'importe quelle formation l'ouvre :
chacune de vos communautés devient une formation sans leçon, qui y fait entrer ses membres. Les messages, les commentaires,
les quiz, les devoirs et les certificats restent là-bas. Avec [tout ouvert](#tout-ouvrir), vos contacts, produits, tunnels,
e-mails et règles arrivent aussi.

La clé ne sert qu'à lire : rien ne change chez systeme.io. Chez un hébergeur qui s'endort entre deux visites et n'a pas d'appel
par minute, gardez la page ouverte jusqu'au bout.

#### Tout ouvrir

Choisissez *Everything* dans admin › Settings › Tools. L'administration devient un studio avec un module par outil : tunnels,
offres, ventes, contacts, e-mails, SMS, automatisations, affiliés. Vos formations gardent leur module, et vos membres entrent
dans vos contacts. Vous pouvez revenir aux formations et à la communauté seules à tout moment : rien n'est effacé, et ce qui
est en ligne le reste. La [notice d'OpenFunnel](https://github.com/cashflowwiz/OpenFunnel#français) explique chaque module et
son réglage.

Les séquences, les envois programmés et les renouvellements demandent un appel par minute. Un serveur qui reste allumé
(Docker, `npm start`) le fait seul, et ExtraOrbital le pose pour vous. Chez un autre hébergeur, posez `CRON_SECRET` et faites
appeler `https://votre-site/api/cron` chaque minute avec l'en-tête `Authorization: Bearer <CRON_SECRET>`.

### 6. Paiements

Quand quelqu'un paie, le moyen de paiement prévient le site : le site crée le compte du membre, ouvre son
accès et lui envoie un lien de connexion. Personne n'a besoin de compte avant de payer.

**Stripe**
1. Développeurs › Clés API : créez une **clé restreinte** (lecture suffit, plus écriture sur le portail
   client si les membres gèrent eux-mêmes leur abonnement) et collez-la dans admin › Integrations › Payments.
2. Développeurs › Webhooks › Ajouter une destination : l'adresse affichée dans admin › Integrations › Payments
   (`https://votre-site/api/paiements/stripe`), avec les événements `checkout.session.completed`,
   `checkout.session.async_payment_succeeded`, `customer.subscription.created`,
   `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`,
   `invoice.payment_failed`, `charge.refunded`. Collez son secret de signature (`whsec_…`) dans l'admin.
3. Dans chaque formation (admin › Courses), notez le produit Stripe (`prod_…`) ou le prix (`price_…`) et le
   lien de paiement (`https://buy.stripe.com/…`). Un produit noté dans « All-access products » ouvre
   toutes les formations.

**Whop**
1. Développeur › Webhooks (API v1) : l'adresse `https://votre-site/api/paiements/whop`, événements
   `membership.activated`, `membership.updated`, `membership.deactivated`, `payment.succeeded`,
   `refund.created`, `refund.updated`. Collez son secret dans admin › Integrations › Payments.
2. Dans chaque formation, notez le produit Whop (`prod_…`) ou le plan (`plan_…`). Sur la page de vente, un
   plan Whop affiche la caisse Whop dans la page.
3. Pour essayer un achat sans argent réel : prenez un compte sur sandbox.whop.com et posez `WHOP_SANDBOX=1`.

**Quand un abonné part** (Whop comme Stripe) : celui qui résilie, ou dont le moyen de paiement arrête l'abonnement
avant terme, garde l'accès jusqu'au dernier jour de la période payée, et reste compté parmi les membres jusque-là
(carte de la communauté, onglets Revenue et Activity, destinataires des annonces). L'accès se ferme ensuite tout seul.
Seul un remboursement complet le ferme tout de suite.

**Un autre moyen de paiement** (Paddle, Lemon Squeezy, PayPal…) : ajoutez `src/lib/paiements/<id>.ts` avec
une fonction `recevoir` qui vérifie la signature et traduit l'événement en `CommandeNormalisee`, sur le
modèle de `whop.ts` et `stripe.ts` ; déclarez ses secrets dans `src/lib/reglages.ts` et ajoutez-le à
`FOURNISSEURS` dans `src/lib/paiements/index.ts`. L'admin et le premier démarrage l'affichent alors seuls.

**Accès offert** : admin › Members › « Give access » ouvre une formation ou tout l'espace à n'importe
quelle adresse.

**Liens d'invitation** (admin › Invites) : un lien que vous partagez. À sa création, vous choisissez :
- ce qu'il ouvre : tout l'espace (y compris les formations publiées plus tard) ou une formation ; la Communauté vient avec ;
- pour combien de temps : sans limite, ou 7, 14, 30, 90 jours ou 1 an, après quoi l'accès se ferme tout seul ;
- pour combien de personnes : sans limite, ou un nombre de places ;
- jusqu'à quand le lien marche : sans fin, ou une date.

Ce qu'un lien ne donne jamais : les droits d'administrateur, ni un revenu (l'accès est offert, il ne compte ni dans
le MRR ni dans le churn). Le lien seul ne connecte personne : la personne donne son e-mail, le confirme avec le code
habituel, et c'est seulement alors que l'accès s'ouvre. « Stop link » empêche toute nouvelle entrée ;
« Stop and remove access » ferme aussi les accès qu'il a ouverts.

### 7. Sécurité

- **Pas de mot de passe.** Connexion par code à 6 chiffres ou par lien, à usage unique, valable 15 minutes (trois jours pour
  le lien de l'e-mail de bienvenue), gardé par empreinte ; 5 essais par code et 10 codes faux par adresse et par jour ; même réponse que
  l'adresse soit membre ou non. Sessions en base, révocables, cookie `__Host-` httpOnly. Tant qu'un site n'a pas
  de service d'e-mail, son administrateur, et lui seul, se connecte avec le code d'installation.
- **Le premier démarrage est protégé** par le code d'installation : personne ne peut prendre un site neuf
  avant vous.
- **Paiements** : chaque webhook est signé et vérifié en temps constant sur le corps brut ; l'état Stripe
  est relu chez Stripe. L'accès ne vient que de l'état confirmé par le moyen de paiement.
- **Les secrets collés dans l'admin** sont chiffrés (AES-256-GCM) avec `REGLAGES_CLE`. Gardez cette clé et
  ne la changez jamais une fois posée.
- Une leçon verrouillée n'envoie ni sa vidéo ni son texte au navigateur. Logos en PNG, JPEG ou WebP
  seulement (pas de SVG, qui peut contenir du code). Une publication de la Communauté avec un lien, une
  vidéo ou une pièce jointe attend votre validation.
- Requêtes SQL paramétrées, Markdown sans HTML brut, politique de sécurité du contenu à nonce, page non
  encadrable, aucune adresse e-mail de membre montrée aux autres.
- Vidéos des leçons : collez un lien YouTube, Vimeo, Wistia, Loom, Bunny Stream, Dailymotion, Google Drive, Cloudflare Stream
  ou Mux, ou l'adresse d'un fichier .mp4. Seules les adresses de lecteur rebâties par l'application sont affichées en cadre.
  Quand votre hébergeur le permet, limitez l'intégration à votre domaine (Vimeo : « Masquer de Vimeo »).

### 8. Développement

```bash
npm run typecheck    # TypeScript
npm test             # tests sur une base en mémoire
npm run test:pilote  # les mêmes tests, par le vrai pilote Postgres
npm run db:seed      # données de démonstration
npm run installation:code   # un nouveau code d'installation (site pas encore installé)
```

Le schéma est dans `db/*.sql`. Il s'applique au démarrage quand il change, et chaque fichier peut être rejoué sans
risque : pour le faire évoluer, ajoutez `alter table … add column if not exists …` à la fin.

Ce dépôt et [OpenFunnel](https://github.com/cashflowwiz/OpenFunnel) portent le même code. Seul `src/lib/edition.ts` diffère :
il dit ce qu'un site neuf ouvre. Les changements se font dans OpenFunnel, puis sont recopiés ici : signalez-y vos problèmes
et proposez-y vos modifications.

Le design system (couleurs, textes, espacements, icônes et la règle de chaque composant) est dans `design-system/`, en anglais.

### 9. Feuille de route : ce qu'il faut pour en faire un vrai produit

Chaque ligne dit ce que c'est, pourquoi c'est utile, et où on en est : **fait**, **en partie** ou **à faire**. *Avec tout
ouvert* veut dire : une fois les autres outils ouverts dans admin › Settings › Tools.
C'est une liste de repères : tout n'est pas à faire, et surtout pas au début.

**Bientôt**
- Une application mobile pour l'espace membre : vos formations et votre communauté sur le téléphone de vos membres. *À faire ; aujourd'hui, elles s'ouvrent dans le navigateur du téléphone.*
- Le suivi des conversions publicitaires : chaque inscription et chaque vente signalée à vos comptes publicitaires, pour savoir quelles publicités amènent des élèves. *À faire ; aujourd'hui, les pixels Google, Meta et TikTok ne comptent que les visites.*

**Vendre**
- Stripe en plus de Whop : le formateur garde le moyen de paiement qu'il connaît, et Stripe est le plus répandu. *Fait.*
- Plusieurs prix par formation (au mois, à l'année, en une fois, en plusieurs fois) : chaque formateur vend à sa façon. *Fait avec tout ouvert, dans Offers ; avec les formations et la communauté seules, une formation n'a qu'un lien d'achat.*
- Paiement Stripe dans la page, comme celui de Whop : l'acheteur ne quitte pas le site, donc moins d'abandons. *À faire.*
- Codes promo et périodes d'essai réglés depuis l'admin : lancer une offre sans toucher au code. *Fait avec tout ouvert, dans Offers.*
- Packs de plusieurs formations à un prix : vendre plus à chaque client. *Fait avec tout ouvert : une offre ouvre autant de formations que vous voulez.*
- Offre proposée juste après un achat (la formation suivante) : rapporte plus sans publicité. *Fait avec tout ouvert : upsells et downsells en un clic.*
- Affiliation : un lien par affilié et une commission sur les ventes qu'il apporte : les élèves contents deviennent vendeurs. *Fait avec tout ouvert : commissions sur les ventes et les renouvellements, avec Stripe comme avec Whop, gardées un nombre de jours choisi et baissées en cas de remboursement, et un espace où l'affilié suit ses ventes. Vous le payez vous-même, puis vous le notez.* En France, le cookie de suivi demande le consentement du visiteur.
- Factures au nom du formateur, avec la TVA : obligatoires pour les clients professionnels. *En partie : les reçus de Stripe ou Whop sont montrés.*

**Catalogue et pages publiques**
- Une page catalogue publique de toutes les formations : le visiteur voit tout ce qui est en vente, sans compte. *À faire.*
- Une page de vente par formation (promesse, programme, prix, avis, questions fréquentes, bouton) : chaque formation se vend seule. *Fait avec tout ouvert : un tunnel par formation ; avec les formations et la communauté seules, il y a une page de vente pour tout l'espace.*
- Programme visible avant l'achat, avec une ou deux leçons offertes : goûter donne envie d'acheter. *En partie : les leçons verrouillées sont floutées, mais seulement après connexion.*
- Avis et témoignages d'élèves : la preuve que ça marche est ce qui vend le mieux. *En partie, avec tout ouvert : des témoignages sur les pages de vos tunnels ; rien ne recueille encore les avis de vos élèves.*
- Modifier ses pages par blocs, sans développeur : le formateur change sa page de vente seul. *Fait avec tout ouvert : l'éditeur en glisser-déposer des tunnels.*

**Langues et pays**
- Choix de la langue de l'interface (anglais, français, espagnol, allemand…) : ouvre le produit aux formateurs du monde entier. *En partie : l'interface, les e-mails et la démo sont en anglais depuis le 16 décembre 2026 ; pas encore de choix de langue.*
- Langue choisie par chaque élève : un formateur a souvent des élèves de plusieurs pays. *À faire.*
- Formations traduites, une version par langue : vendre la même formation dans plusieurs pays. *À faire.*
- Devise et fuseau horaire réglables : les montants et les dates sont justes partout. *Fait.*

**Être trouvé sur Google et par les IA**
- Pages publiques visibles par Google (catalogue, pages de vente) : *En partie : la page de vente, si le formateur le permet (admin › Settings › Google).*
- Plan du site et fichier pour les robots de Google : toutes les pages publiques sont trouvées. *Fait pour la page de vente.*
- Titre, description et image de partage : un lien partagé sur les réseaux s'affiche proprement. *En partie : un réglage pour tout l'espace et sa page de vente.*
- Fiches « cours » lisibles par Google (prix, note, durée) : les étoiles et le prix apparaissent dans les résultats. *À faire.*
- Articles gratuits (blog) : attire des visiteurs sans payer de publicité. *À faire.*
- Pages rapides, mesurées : Google classe mieux les sites rapides. *À faire.*

**Contenu des formations**
- Envoyer ses vidéos directement, sans compte Vimeo : la plupart des formateurs n'en ont pas. *À faire.*
- Fichiers à télécharger dans chaque leçon (PDF, modèles) : le support de cours est attendu. *En partie : un lien dans le texte de la leçon.*
- Éditeur de texte simple, comme un document : aujourd'hui le texte s'écrit avec des signes de mise en forme. *À faire.*
- Quiz et exercices : vérifier que l'élève a compris. *À faire.*
- Certificat de fin de formation : très demandé, surtout en formation professionnelle. *À faire.*
- Leçons ouvertes au fil du temps (une par semaine, ou après la précédente) : garde l'élève actif et protège le contenu. *À faire.*
- Lives et rediffusions, avec un calendrier : les appels de groupe sont au cœur de beaucoup d'offres. *À faire.*
- Reprendre ses formations depuis une autre plateforme : changer d'outil sans tout refaire, c'est ce qui décide un client. *En partie : depuis systeme.io, communautés comprises, sans la vidéo ni le texte des leçons, qu'il ne donne pas. À faire : Teachable, Kajabi, Podia, Skool.*

**Pour l'élève**
- Progression, leçons cochées, commentaires, notifications, page « My account » : *Fait.*
- Application à installer sur le téléphone : l'élève revient plus souvent. *À faire.*
- Recherche dans les formations : retrouver une leçon en un mot. *À faire.*
- Rappel par e-mail quand un élève décroche : un élève qui finit rachète. *À faire.*

**Communauté**
- Fil avec catégories, sondages, GIF, pièces jointes et validation par le formateur : *Fait.*
- Messages privés entre membres : les échanges continuent sans quitter l'espace. *Fait : Messages, depuis le profil d'un membre ; liens refusés aux membres.*
- Points et classement des membres les plus actifs : fait revenir les membres, comme sur Skool. *Fait : un pouce reçu d'un autre membre = un point, neuf niveaux aux seuils de Skool, noms des niveaux réglés par le formateur (admin › Settings › Levels), classements sur 7 jours, 30 jours et depuis le début.*
- Événements avec inscription : animer la communauté. *À faire.*

**E-mails**
- Code de connexion, bienvenue, annonces à tous les membres : *Fait.*
- Textes des e-mails modifiables par le formateur : écrire avec sa propre voix. *En partie, avec tout ouvert : les envois et les séquences ; les e-mails de connexion et de bienvenue sont fixes.*
- Suites d'e-mails automatiques (bienvenue en plusieurs jours, relance d'un achat abandonné) : vendre et fidéliser sans y penser. *En partie, avec tout ouvert : séquences et automatisations ; pas encore de relance d'un achat abandonné.*
- Liaison avec Brevo, Mailchimp ou Kit : le formateur garde son outil d'e-mailing. *À faire.*

**Admin et chiffres**
- Revenus mensuels et annuels, abonnés, départs, revenus par jour : *Fait.*
- Export des abonnés et des paiements en tableur : pour le comptable, ou pour partir ailleurs. *En partie, avec tout ouvert : les contacts et les commandes des tunnels, en CSV.*
- Progression de chaque élève et leçons où ils décrochent : savoir quoi améliorer. *À faire.*
- Plusieurs administrateurs avec des droits différents (assistant, modérateur) : le formateur se fait aider sans tout ouvrir. *En partie : une liste d'administrateurs, tous avec les mêmes droits.*
- Liaison avec Zapier ou Make : brancher n'importe quel autre outil. *En partie, avec tout ouvert : des webhooks signés envoient n'importe quel événement à un autre outil.*

**Lois et confiance**
- Mentions légales, conditions de vente, politique de confidentialité : obligatoires pour vendre en France et en Europe. *À faire.*
- Bandeau de cookies dès qu'un pixel publicitaire est posé : obligatoire en Europe. *À faire.*
- Case « j'accepte les conditions » et droit de rétractation au paiement : obligatoires pour la vente en ligne. *À faire.*
- Supprimer son compte et télécharger ses données : droits de chaque élève en Europe. *À faire.*

**Installation et mises à jour**
- Mise en ligne guidée sur ExtraOrbital, premier démarrage pas à pas : *Fait.*
- Un bouton « Launch with EO » sur le site du produit : un nom, une autorisation, et le site est en ligne, sans terminal. *Fait : https://openfunnel.org/launch/openskool.*
- Recevoir les mises à jour du produit sans perdre ses réglages : le client profite des correctifs. *Fait chez ExtraOrbital, à votre demande : l'onglet « Update a site » de la même page. Les changements faits dans le code lui-même sont remplacés.*
- Sauvegardes automatiques et restauration : rien ne se perd. *À faire, selon l'hébergeur.*
- Installation sur son propre serveur essayée pour de vrai : *à faire, le fichier est prêt mais pas essayé.*
- Site de démonstration en ligne : le client essaie avant d'acheter. *À faire.*

**Sécurité et fiabilité**
- Connexion sans mot de passe, paiements vérifiés, secrets chiffrés : *Fait.*
- Alerte au formateur quand un paiement ou un e-mail échoue : il le sait avant ses élèves. *À faire.*
- Limite d'appareils par compte : empêche de partager un accès à plusieurs. *À faire.*
- Vidéos protégées contre le partage : *En partie : Vimeo limité au domaine.*

**Vu dans les réglages de Skool**
- Nom, description, logo, icône d'onglet, image de partage, adresse : l'espace se présente d'un coup d'œil. *Fait.*
- Lien d'invitation : ce qu'il donne est décrit à la section 6. *Fait.*
- Espace public, que tout le monde peut lire et où seuls les membres écrivent : donne envie d'entrer, et Google le voit. *À faire.*
- Questions posées à l'entrée (qui êtes-vous, quel est votre objectif) : le formateur connaît ses membres dès le premier jour. *À faire.*
- Vidéo d'accueil montrée au nouveau membre : il sait par où commencer. *À faire.*
- Message privé automatique au nouveau membre : un accueil personnel sans effort. *À faire, après les messages privés.*
- Discussion et publication ouvertes à partir d'un certain niveau : moins de messages indésirables. *À faire : points et niveaux sont là.*
- Vidéo montrée à celui qui résilie : une dernière chance de le garder. *À faire.*
- Liens utiles dans l'encadré de l'espace : les ressources importantes à un clic. *En partie : les liens du pied de page.*
- Ouvrir l'accès d'un membre depuis un autre outil (Zapier, adresse automatique) : sans passer par l'admin. *À faire.*
- Déjà là, comme chez Skool : adresse personnalisée, e-mail du support, tableau de bord, pixel Meta, suivi Google Ads, accès ouvert dès le paiement sans validation.

**Face aux deux forfaits de Skool** (page des prix, aide et interface de Skool, lues les 19 et 24 décembre 2026)

|  | OpenSkool | Skool Hobby | Skool Pro |
| --- | --- | --- | --- |
| Prix | Gratuit ; vous payez votre hébergeur | 9 $/mois | 99 $/mois |
| Frais sur chaque vente | Aucun (seulement ceux de Stripe ou Whop) | 10 % + 0,30 $ | 2,9 % + 0,30 $ (3,9 % au-delà de 899 $) |
| Membres, formations, vidéos | Illimités (vidéos sur YouTube, Vimeo, Wistia, Loom…) | Illimités | Illimités |
| Fil de la communauté | Fait | Oui | Oui |
| Messages privés entre membres | Fait | Oui | Oui |
| Points, niveaux, classements | Fait | Oui | Oui |
| Formations ouvertes par achat, par niveau ou après un nombre de jours | En partie : par achat seulement | Oui | Oui |
| Paliers payants, essai gratuit, annuel, à vie | Fait avec tout ouvert | Oui | Oui |
| Calendrier et événements | À faire | Oui | Oui |
| Appels vidéo en direct | À faire | Illimités | Illimités |
| Votre propre domaine | Fait | Non | Non, un nom de votre choix sur skool.com |
| Affiliés | Fait avec tout ouvert | Non | Oui |
| Administrateurs et modérateurs | En partie : plusieurs administrateurs, mêmes droits | 1 | Jusqu'à 30 |
| Webinaires | À faire | Non | Oui |
| Statistiques | MRR, ARR, revenu par abonné, départs, activité, conversion de la page de vente | Membres, revenus, trafic, conversion | En plus : revenu par membre, valeur sur la durée, cohortes de rétention |
| Bandeau « Powered by Skool », autres communautés suggérées à vos membres | Jamais affichés | Affichés | Masquables |
| Écrans dans d'autres langues | À faire : en anglais seulement pour l'instant | 11 langues | 11 langues |
| **Plugins** | | | |
| Questions posées à l'entrée | À faire | Oui | Oui |
| Messages privés ouverts à partir d'un niveau | À faire | Oui | Oui |
| Publication ouverte à partir du niveau 2 ou 3 | À faire | Oui | Oui |
| Message automatique au nouveau membre | À faire | Non | Oui |
| Vidéo d'accueil | À faire | Non | Oui |
| Vidéo montrée à celui qui résilie | À faire | Non | Oui |
| Zapier, webhook qui ouvre un accès | À faire | Non | Oui |
| Pixel Meta, suivi Google Ads | Fait (plus Google Analytics et TikTok) | Non | Oui |
| Liens utiles sur la carte de la communauté | En partie : les liens du pied de page | Non | Oui |

**Le vendre comme produit**
- Choisir le modèle : abonnement à un service hébergé, ou modèle à installer soi-même : tout le reste en dépend. *Décidé : gratuit et open source, à installer par qui veut.*
- Plusieurs écoles sur un même serveur : nécessaire pour un service par abonnement. *À faire si on choisit l'abonnement.*
- Licence : dit ce que chacun a le droit de faire du code. *Fait : MIT-0, dans LICENSE. Aucune condition.*
- Aide en ligne avec des vidéos courtes : le client s'installe sans appeler. *En partie : ce guide.*
- Support et page qui dit si le service marche : rassure le client qui paie. *À faire.*
