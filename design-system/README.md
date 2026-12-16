# OpenSkool design system

How OpenSkool looks and behaves, measured from the code. The values live in `src/app/globals.css`; `tokens.json`
lists them with what each one is for, and `components.md` gives the rule of each component. When you change a
value in the stylesheet, change it in `tokens.json` in the same commit. When you add a rule of form, write it in
`components.md` the same day.

## Principles

- **Black and white by default.** The action colour `tint` is near-black in light mode and near-white in dark
  mode; `green`, `orange` and `red` are greys for now. A school picks its own colour in Admin, Settings, Identity: it
  replaces `tint`, `tint-hover` and `tint-ink` in light mode only (`src/app/layout.tsx`), with white text on it.
  Dark mode keeps its light buttons, readable on black.
- **Quiet, in the manner of Apple.** System font (SF Pro), a light grey page `bg` under white `surface` cards with
  no border, a soft `shadow-card`, half-pixel `sep` hairlines.
- **Everything clickable is a pill** (`radius-pill`): buttons, badges, top bar links, avatars. Cards use
  `radius-card` (14px), fields `radius-field` (10px).
- **Two themes**, light and dark, following the device or the button in the top bar. Every colour has a value in
  both.
- **Nothing decorative nobody asked for.** No gradients, no emoji, no coloured side borders.

## Interface rules

- **Tabs, never scrolling between sections.** A page with several sections puts them in tabs at the top; a click
  shows that tab alone.
- **Add forms stay folded** behind their "Add …" button and open on click (`Ajout`).
- **A deletion is confirmed in the flow**, never in a bubble that spills over what follows (`Confirmer`).
- **One primary action per view** (`btn primaire`).
- **Nothing of the makers on the interface**: a screen carries its data and its words, no remarks, no method
  notes, no caveats.
- **The footer sits outside every grid**, under the content.
- **Lessons are numbered within their section**, starting again at 1.
- Every open state of a component (a confirmation, a form, a menu) is checked at 1440 and 390 px wide, like its
  closed state.

## Words

- English, plain and short; buttons are verbs ("Publish", "Add a promo card", "Give access").
- Talk about what the member sees, never the machinery (no "webhook", no "database").
- Code, comments and CSS class names are in French (`btn primaire`, `carte`, `onglets`): the names below are the
  real ones.

## Type

One system family: `sans` for text, `display` for titles, `mono` for the login code. Body text 15px, line height
1.5, tracking -0.009em. Titles are tight (-0.018 to -0.028em). The styles are in `tokens.json`, `type`.

## Icons

24 line icons drawn inline in `src/components/icones.tsx`, no icon font: a 24 grid, 2px stroke (2.6 for the
check), round caps and joins, in the colour of the text around them (`currentColor`). Cloche (notifications),
Cadenas (locked course), Coche (done), Lecture, Gauche, Droite, PouceHaut, PouceBas, Bulle (replies), Fleche,
Externe (outgoing link), Liste (program), Soleil and Lune (theme), Sablier (coming soon), Epingle, Trombone
(attachment), Maillon (link), VideoIcone, Sondage, Sourire (GIF), Croix (close), Fichier, Plus (add).

## Logo

The school's logo uploaded in Admin, Settings, Identity; without one, a 22px `tint` square (`radius-logo`) followed by the school's
name in the `logo` style (`src/components/Logo.tsx`).

## Not covered

- `--cover` (grey gradient of covers without an image) and `--ease` (transition curve).
- The sales page styles and the charts of the admin figures.
