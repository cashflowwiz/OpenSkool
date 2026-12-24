# Components

The rule of each component, with the CSS classes and React components it uses. Tokens are named as in
`tokens.json`.

## Button

A pill with 600 text: class `btn` and its variants.

- `btn primaire` (`tint` background, `on-tint` text, `shadow-btn`): the action the page exists for, **one per
  view** ("Publish", "Unlock the course").
- `btn` (`fill` background): other actions. `btn discret` (transparent, `label-2`): Cancel, Delete in a row of
  tools.
- `btn danger` (`red-soft` background): only the button that really deletes, inside a confirmation.
- `btn fait` (`green-soft` background): a state reached (lesson done).
- Sizes: `sm` 30px, normal 36px, `lg` 44px; `plein` takes the full width.
- A form button goes through `BoutonEnvoi`: it is disabled while sending (opacity .5) and can say "Sending…".

## Confirmer (delete confirmation)

The confirmation of a small deletion: "Delete" is replaced, in place, by the question, "Cancel" and the delete
button (`src/components/Confirmer.tsx`, class `confirmer`).

- It stays in the flow of the page: never a bubble that floats or spills over what follows.
- In a row of tools it stays on the line (right of "Pin", next to the arrows of a promo card); under a lesson
  comment it takes its own line; on phones the question goes above the two buttons.
- You give it: the server action, its hidden fields, the question ("Delete this comment?") and the look of the
  closed link (`classe`).
- Large deletions (a course, a lesson) are not for it: they keep their own zone where you type the word to delete.

## Ajout (add form)

An add form is never open by default: only its "Add …" button shows, the form opens on click in a card, with
"Cancel" at the top right (`src/components/Ajout.tsx`).

- It closes by itself once the addition succeeds.
- You give it: the button text (`label`), the title of the open form (`titre`), the form itself; `carte={false}`
  when it already sits in a card.
- Examples: "Add a promo card", "Create an invite link", "Give access".

## Field

A form field: the label above (`champ > span`, 13px, 600, `label-2`), the field, and a hint below if needed
(`small`, `label-3`).

- `input`, `textarea`, `select`: `surface` background, `sep` border, `radius-field` corners, 42px high; on focus,
  `tint` border and `tint-soft` halo.
- A checkbox: `case`, the box on the left, the text on the right.
- Fields stack with 16px between them (`form`); two side by side: `grille-2`, one column on phones.
- A form that comes back with an error keeps everything typed (`garderSaisie`); it only clears once saved.
- What is typed, picked or filled in by the browser before the page is ready (slow network) stays too. A field held by
  React state and present in the first display carries `ref={reprendre(…)}`, a checkbox or a radio button
  `ref={reprendreCoche(…)}` (`src/components/reprendre.ts`).

## Choice cards

`choix-cartes`: one choice among a few that each need a sentence.

- A radio button, a title in 600 and one sentence in `label-2`, in a card with a `sep` border; the chosen one has a
  `tint` border. The whole card can be clicked.
- 220px at least each, side by side when there is room, one under the other on phones.
- Examples: the goal of a funnel, what a site opens at setup and in its settings.

## Message

The answer of a form, under or above it: `message ok` (`green-soft`), `message erreur` (`red-soft`), `message info`
(`tint-soft`). One sentence that says what happened and, for an error, what to do.

`message info manque`: what the site still lacks, at the top of the admin, with the one button that fixes it on the right.

## Tabs

Every page with several sections puts them in tabs at the top: a click shows that tab, and only it; never sections
stacked for scrolling (`src/components/Onglets.tsx`, class `onglets`).

- The chosen tab: `label` text in 600 with a 2px `tint` line under it; the others in `label-2`.
- A quiet counter may follow the name (`compte`, `label-3`).
- Changing tab changes the tab's content and nothing else: columns, video, title and tab bar keep the same place and the
  same width. A page's main block has its width set, never taken from its text, and a page with tabs keeps the
  scrollbar's room (`scrollbar-gutter`), so a short tab does not shift it sideways.
- Sub-tabs are allowed inside a tab (Integrations: Payments, Giphy, Pixels); the address keeps the tab open.
- On phones the row scrolls sideways, with no visible scrollbar, and the open tab is always brought into view
  (`src/components/NavOnglets.tsx`).
- A lesson text with at least two `# ` headings gets one tab per part, before Comments.

## Lesson text

Class `prose`, written in Markdown by the admin (`src/lib/markdown.ts`).

- Tables: 15px, headers 13px in `label-2`, hairlines between the rows only, none after the last; a table wider than
  the screen scrolls inside its own box, never the page.
- A question that unfolds (`derouler`): a `fill-3` block with 12px corners, the question in 600, a chevron on the
  right that flips when open, 8px between two questions. In Markdown: `+++ The question`, the answer, `+++`.

## Top bar

The bar at the top of every page: logo and school name, Courses, Community (and Admin for the admin), then on the
right the client view switch, the theme, the bell and the avatar (`src/components/Nav.tsx`, class `nav`).

- Translucent blurred `glass` background, `sep` hairline under it, 52px high; it stays at the top when scrolling.
- The link of the current page has a `fill` background; `fill-2` on hover.
- On phones the school name disappears, the logo square stays.

## Card

The basic container: `surface` background, `radius-card` corners, `shadow-card`, no border (`carte`, plus `pad`
for 20px of padding).

- One card = one object (a course, a promo card, a post, an open form). No card inside a card.
- No coloured side border, no decorative gradient.

## Course card

A course on the home page: a 16:9 cover with the title written on it, the title, a description of two lines at
most, then progress (`carte produit`).

- A title longer than 16 characters is written smaller on the cover (30px instead of 40px, class `longue`), on balanced lines.
- With access: a progress bar (`barre`, `fill` track, `tint` fill) and the caption "3 / 8 lessons · 38 %".
- Without access: a blurred cover with a padlock, and the link "See the program →" (`verrouille`).
- Not published yet: a "Coming soon" badge.
- Cards sit in a grid (`produits`), 280px at least each, 20px apart.

## Promo card

The call to action beside a lesson: a title, a sentence, a small primary button (`carte encart`, top tinted with
`tint-soft`). Written and ordered by the creator in the admin (Promo cards tab, arrows for the order). One action
per card.

## Sales page

The public home page (`vente presentation`): title, gallery, creator and text on the left, a sticky card on the
right (`vente-carte`, 320px) with the name, the figures, the price and the button. Under 900px wide, one column:
title and gallery, then the card, then the text.

- The gallery (`galerie-vente`) shows one view at 16:9, the video first. Thumbnails appear from two items; the one
  shown is ringed. An image is never cropped in the large view: the sides are filled with `fill`.
- Every embedded player carries `color-scheme: light`: in dark mode, the browser otherwise paints the bars around a
  video wider than 16:9 in white.
- Nothing empty: no video, no image, no creator or no price, and the block is gone.
- One primary action: the button of the card. With a Whop checkout in the page, it leads to it.

## Image list

Several images in an admin form (`champ-images`): 16:9 tiles, three per row, a cross to remove, an arrow to move
one earlier, and a dashed "Add images" tile until the maximum is reached.

## Comment

A comment under a lesson: avatar, name (and a "Creator" badge), date, text, then the row of tools (thumb, Reply,
Delete).

- Tools are quiet links (`label-3`, 12.5px) that take a `fill-2` background on hover; the chosen thumb turns
  `tint-ink`.
- "Reply" opens the reply field on its own line; "Delete" opens the confirmation (`Confirmer`).
- Replies are indented under the comment, with a smaller avatar.

## Avatar

A member's round chip: their photo, else their initials on `tint-soft-2` (32px; `sm` 28px). `admin`: `tint`
background and `on-tint` text, to spot the creator at a glance (`src/components/Avatar.tsx`).

## Badge

One or two words of state next to a name: `badge` (`fill`), and its tones `violet` (creator, free preview), `vert` (active),
`orange` (late), `rouge` (gone). A tone means something, never decoration. While the interface is black and white
the tones differ only by grey strength: the word carries the meaning.

## Chart

`graph`: one value per day, week or month, as bars in `tint`.

- The date is under each bar, its value on top when the bar is pointed at; the last bar always shows its value.
- On phones every bar stays inside the card: one date in five by day, one in three by week, and the value of a bar
  when it is touched.

## Long task

Work that goes on after the click, such as reading an account to import: one card, 620px wide at most (`reprise-route`), with
what it is doing, how far it is, and "You can close this page, it keeps going." (or, on a host that sleeps with no scheduler,
"Keep this page open until it's done.").

- The end isn't known yet: numbers that grow, no bar. It is known: "120 of 340" and a bar (`fill` track, `tint` fill, 6px).
- The button that stops it is quiet, at the bottom right, and asks to confirm in place.
- It ends on a report in tabs: what is here, what to check, what stayed behind. Each tab holds one card. What to check has a
  sub-tab per part of the account, and each thing says what to do and links to the place to do it.

## Empty state

What an empty list shows: one bold line saying what is missing, one sentence saying what to do (`vide`).

## Funnel page

What a visitor sees, built from blocks (`src/components/studio/tunnels/Rendu.tsx`, `page.css`). Its colors are the owner's:
one background, one color for all the buttons, and a background per section.

- **Image**: its width is a share of its column, from 2 to 100%. On phones it keeps the size it has on a computer, as long as
  it fits: a logo stays a logo, a photo takes the full width.
- **Button**: in the color of the page. Where that color would disappear into the background (`seConfond`: hardly any
  contrast and a neighboring color), it turns black or white. A bright color on white is only pale: it stays.
- **Unpublished step**: its owner walks through the funnel as a visitor will. A visitor gets "not found".

## Public site

The pages of `site/`: plain HTML that reads without JavaScript, in the colours and type of the product. OpenSkool has one
page; OpenFunnel's are put together by `site/build.mjs`.

- **Bar**: the name, the tabs, "Launch with EO". Under 900px wide, the tabs take their own row under it, the first one
  aligned with the text of the page.
- **Buttons**: "Launch with EO" never goes without "View on GitHub". A link that leaves the site opens a new tab.
- **Feature card** (`fonction`): an icon on a `fill` square, the name, two lines. The whole card is the link, with a
  chevron at the top right that moves 2px on hover. The rows stay full, in three columns as in two: on a wide screen the
  first card takes two columns (`large`) when that is what fills the last row.
- **Coming soon** (`bientot`), between the features and the questions: the title in the first column, then the same cards
  without a link or a chevron, since there is no page to open yet. Only what has been decided goes there, never a date. The
  day a feature arrives, its card moves up among the others.
- **Questions** (`faq`), at the bottom of the features: the title on the left, the questions on the right; one column under
  900px. Each is a card, closed at first, that opens in place without JavaScript (`details`), several at a time. It is what
  people ask before they choose, answered from the first word, with a link to the page that says more.
- **Comparison card** (`rival`): "OpenFunnel vs X" and where its price starts, nothing else.
- **Updates** (`jour`, `fait`): the date on the left, what changed on the right, a hairline between two days, the latest
  day first. The text is `CHANGELOG.md`.
- **Article** (`article`), for a feature or a comparison: one reading column of 820px, no tabs. In this order: the way
  back, the title, one paragraph, the two buttons, the date, then the box that sums it up (`bref`), opened by the two
  prices on a comparison.
- **Table of an article**: two or three columns, never more, the product first, in 500. Its header stays in view under the
  bar while the table is read. On phones, each row gives its name, then the two answers side by side: nothing to swipe.
- **Launch page** (`site/launch/`): one narrow column, one card, one screen at a time: the form, the steps (`pas`: done,
  running, to come), then the address and the setup code, each with its copy button. An error shows under the step that
  failed, with *Try again*. No script from elsewhere and no badge on it: it shows a code.
  It speaks the language of the page that led to it, and comes back in that language from ExtraOrbital. A sentence of the page
  goes between `{{ }}`; a sentence its script or its server says goes through `dit()`, a name in it as `{name}`.
- **Footer** (`pied`), on every page: the name, what the license allows and the maker's X account, then Features,
  OpenFunnel vs., and Project with "Also check out" under it. Two columns under 900px. Under a hairline, the languages.
- **Language choice** (`langue`, `langues`): a globe in the bar, before the launch button, with the two letters of the
  language next to it (the globe alone on phones). It opens a card with two columns of names, each in its own language,
  never a flag. The current one is on `fill`. It leads to the same page, not to the home page.
- **Twenty languages, one layout**: no text is in an image, and nothing has a fixed width because of an English word.
  Arabic turns the page around (`dir="rtl"`): use `start` and `end`, never `left` and `right`. A command, a price and
  a screenshot stay as they are. Titles get taller lines in every script that needs them (Arabic, Hindi, Chinese,
  Japanese, Korean, Vietnamese), and their letters are tightened only in Latin and Cyrillic.
- **ExtraOrbital badge**, on every page, bottom right. The last line of the footer stays clear of it.
