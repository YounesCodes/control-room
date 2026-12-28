# Control Room design

Control Room should feel like an instrument: compact, calm, and ready for quick
inspection or terminal work. This document records the design language that
applies across the whole app and the reasons behind it.

Product boundaries and security rules live in `AGENTS.md`. Feature behavior
lives in the implementation, its tests, and the user manual in `docs/`.
`src/styles/tokens.css` owns the exact color, spacing, typography, sizing, and
motion tokens, and the sheets that `src/styles.css` imports apply them. Do not
copy token tables or feature specifications here.

## Design principles

- **Instrument, not dashboard.** People scan and operate Control Room. Put
  useful state first, keep dense information legible, and give terminal work the
  space it needs. Avoid hero banners, decorative gradients, and walls of metric
  cards.
- **Monochrome with intent.** The application chrome stays neutral. Built-in
  color signals success, warning, or failure. Tag colors, brand marks, terminal
  ANSI colors, and code syntax colors identify things. They never signal health.
- **Keyboard-first and desktop-native.** Keep important actions available by
  keyboard and discoverable in the interface. Let the window manager handle
  titlebar and edge drags. Use app-owned dialogs, menus, and terminal panes.
  Do not rely on hover alone.
- **Honest feedback.** Make loading, empty, stale, unavailable, and failed states
  distinct. Present the fact the host returned, not a stronger conclusion. A
  missing value must look missing, not like zero, and an empty result must
  never pass for a quiet one. Destructive actions name their effect and use a
  clear confirmation step.
- **Stable layouts.** Revealing a control, opening a menu, or updating a live
  value must not move its neighbors. Reserve the space first, and give live
  numbers fixed slots and tabular digits.
- **One coherent system.** Reuse existing tokens, components, and interaction
  patterns. Add a new pattern when the work needs one, then document its intent
  here if it applies across the app.

## Layout

The app has a compact titlebar, a left connection rail, a Workspace tab strip,
and a main content area. The rail has one fixed width in every window, so it
stays useful without dominating the active work. The terminal is the main working surface, not a dashboard card.
Bound dense lists and detail pages so wide windows do not stretch their
contents across the screen. Do not repeat a connection's identity in a second
header or status rail.

The titlebar and the rail share the canvas without lines between them, and the
working area is one rounded panel set into it with a small margin. Toolbars get
room to breathe: buttons and tabs are rounded shapes with space around them,
never strips of boxes divided by rules. The hit area of a tab may be larger than
the shape it draws. Focus Mode drops the panel's margin and corners, so the
terminal gets every pixel.

Floating windows have rounded corners and one even border. Snapped and tiled
windows are square, and a window that fills the screen has no border at all.
Let the system draw the frame where it can, as on macOS and Windows 11, and draw
it in the page elsewhere. The page's border sits above the content, so it never
moves the layout.

On macOS, the native traffic lights overlay one continuous app bar with no
system titlebar, and the same leading space stays reserved in every header that
replaces it.

Compact windows reflow forms, toolbars, and navigation instead of shrinking
type or scaling the app. Keep native window controls fixed and dialogs inside
the viewport. Content stays usable at the supported minimum window size. Stack
list/detail views when two columns no longer fit.

Dividers between panes are draggable and keyboard-operable, and reset on
double-click or Enter. Saved sizes leave the neighboring pane usable, and a
small window may constrain a displayed size without overwriting the saved one.

Every scrollbar is the same slim, rounded thumb, in panes, menus, dialogs, and
the terminal. Thumbs fade in only while their own section is hovered. Keep the
gutter reserved so a thumb never shifts content. Do not restyle the scrollbar of
one screen.

## Visual language

### Color and surfaces

Use pure neutral grays with no warm or cool tint. They establish depth: the
window chrome and the sidebar form one quiet gray canvas, the working area is a
darker well inside it, and cards, controls, and overlays step up from there in
small, even steps. Never hard-code a gray. Use the token that names its role, so
the same kind of surface looks the same on every screen.

Reserve built-in hues for status, and pair each with a shape, label, or
other cue. Do not add a new accent color for an individual screen or action.

Use borders and restrained fills to separate controls and surfaces. Selected
rows get an outline around the whole box, never only a left edge. Keep the
bright accent outline for keyboard focus: a selected item, an active pane, or a
handle being dragged uses the softer pane border instead. Persistent
navigation selection uses a quiet neutral fill with a hairline border, never the bright accent. Avoid heavy shadows and reserve stronger elevation for
menus and dialogs.

User-chosen colors, such as connection tags and terminal ANSI colors, identify
things and never imply state.

### Marks and icons

Rows of services, files, and units start with an icon tile that names their
kind, so a list can be scanned down its left edge. A healthy state is a dot and
quiet text. Only a problem gets a tinted badge.

OS, shell, and image marks stay gray at rest and reveal their brand color on
hover, keyboard focus, or selection. Menus and pickers show the color at once,
because there it is what tells the items apart. A connection shows the icon its
owner picked, or the detected OS, and shows the same one everywhere. All marks share one footprint and artwork
scale. When a mark is unknown, use a generic glyph whose accessible label still
names what was detected.

Use Lucide icons, except for the Phosphor Bold magnifiers shared by every
search and zoom control. Give icon-only actions accessible names and tooltips.

### Type and density

Use Inter Variable for interface text, Space Grotesk for headings and display
sizes, and Cascadia Mono with system monospace fallbacks for terminal and
technical values. Use tabular figures where values are compared. Set a reading's
unit smaller or quieter than its number. Write sizes as KB, MB, and GB, counted
in 1024s as Windows does. Do not shrink informational labels to make a layout
fit. Terminal text uses regular weight, including ANSI bold.

Write labels and section headings in sentence case. Do not set them in capitals
or widen their letter spacing.

Prefer clear hierarchy over extra labels. Let technical identifiers wrap or
truncate deliberately so they do not force a pane wider, and keep the full
value in a tooltip or inspector. Keep host text intact: dim or highlight it,
never rewrite it.

### Spacing, shape, and motion

Corners grow with the surface: small for controls and rows, medium for menus and
grouped controls, large for cards and panels, and extra large for overlays that
float above the app. A nested corner is never rounder than the one around it.

Use the existing spacing, radius, and motion tokens. Prefer layout gaps over
one-off margins. Search fields, form inputs, and selectors share one compact
height, a quiet border, and a single focus border without an extra glow. Search
fields are black, so they stand apart from the gray sidebar and from inputs.
Selected text uses a neutral gray highlight, never the system blue.

Transitions clarify a state change without delaying work. Compact controls dip
slightly when pressed. Dense rows, tabs, and list items deepen their fill
instead, so high-frequency targets never shift. Sliding selection fills and
content reveals retarget from their current pose when interrupted. Live states
use small cues that rest once their point is made. Never scale or animate the
terminal surface. Reduced motion removes transitions without changing the
outcome.

Interpolate changing numbers briefly from the displayed value. Show first
readings and unavailable values immediately. Assistive technology reads the
collected value, not animation frames.

## Interaction patterns

### Controls and state

Interactive controls need clear default, hover, selected, focus-visible, and
disabled states. Use one primary action for the main decision, secondary actions
for alternatives, danger styling for confirmed destructive work, and labelled
icon buttons for compact controls. Buttons are soft translucent fills without
outlines. The main decision inside a dialog or flow gets a lighter fill, never a
white block, and a destructive one gets a red tint. An unavailable primary
action recedes to a dim fill with faint text, so it never outweighs the enabled
buttons beside it. Settings save on their own, so they need no save button.
Icon-only delete buttons in lists stay neutral until hovered or focused, then
turn red.

Row and tab actions such as Rename, Close, or a three-dot menu appear on hover
or keyboard focus, in space the content uses at rest.

A scrollbar lives inside its container's right padding, so left and right look
equal whether or not the content scrolls. Menus and popovers use the thin one
through `scroll-popover`. In a rounded container the track stops before the
corners: set `--scroll-inset` to the container's radius.

Tooltips name icon-only controls, explain shape-only status marks, show values
that can be cut off, and say what a button does when its text does not. Do not
add one that repeats the visible label or sits on a universally understood
control such as a close or clear cross. Keep one to a short phrase, with no
second sentence about normal behavior. A trigger's tooltip stays hidden while
the menu or panel it opened is showing, and does not return when a click closes
it.

Status indicators sit after labels, stay circular in every state, and hide when
idle. Work in progress uses a neutral rotating ring. Activity the user has not
seen gets a subtle cue that clears when they return, never a gray unread badge.

### Feedback and errors

When a first read has a known shape, sketch it in the layout the content will
use: rows for lists, label and value pairs for fields, lines for text, and a
host with its connected groups for a graph canvas. When the read gates a whole
page or panel, sketch all of it as one skeleton, controls included, rather than
one placeholder among loaded content. The skeleton carries one status naming
what is being read, and its rows pulse gently in sequence until the content
arrives. A refresh keeps the existing data visible instead. Work whose result
has no known shape keeps the rotating ring.

When cached data is visible, mark it stale. Give errors a recovery action when
one exists and keep the specific cause when it helps the user recover. Inline
errors use an alert icon and the message on a faint red tint, without a
bordered box. Warnings use the same shape in amber, and successes use it in
green. Offer sudo only for a permission error.

### Overlays and dialogs

Overlays float: they sit one clear step above the page with a rounded edge, a
quiet border, and a soft shadow, and leave room around their rows. A dialog also
dims and blurs the app behind it, so the app stays recognizable.

Menus, panels, and popovers open as anchored overlays with one shared entrance
and exit motion. They flip above the trigger when the window lacks room, keep
their edges inside the window gutters, and dismiss after a resize instead of
floating away from their anchor. Menus support arrow keys, Enter, and Escape.
A menu of terminals shows its keys along the bottom edge. Its filter and footer
stay outside the scrolling list, so no row shows around them. The focused row is
marked by its fill alone.
Group a long menu under short labels, give each row its icon, and put secondary
detail such as an address at the end of the row in faint text.

While something is dragged, show where it will land as a softly filled, rounded
panel inset from the edges, with a tooltip-style caption naming the result.

Use app dialogs for confirmation and editing. Give them an accessible title,
move keyboard focus in, keep it there, and return it on close. Keep the title
and actions visible while a long body scrolls. Write titles in sentence case,
naming the action the way the button that opened it does. Let the title,
placeholders, and defaults explain a form instead of an intro paragraph or
required markers, and lay its fields on one grid. Size a dialog to its content.
When a hint points to a control elsewhere, show that control's icon beside its
exact name.

Settings is a large overlay with its own navigation, and the app stays in place
behind it. Close every overlay from its top right corner. Group options into
cards under a short heading: one row per option, its name and explanation on the
left and its control on the right. Use a switch for a setting that is on or off,
and a checkbox to pick several items from a list. App-wide management and rare
actions belong in Settings, not in the titlebar or the sidebar.

### Canvas and inspector

Graph views share one pan-and-zoom canvas, its camera controls, its selection
behavior, and its inspector layout. Fit the whole graph on load and reset.
Toolbars float over the canvas in one elevated style.
Selecting a node opens a closable inspector from the right. Close, Escape, and
clicking empty canvas close it and return focus to the node. Inspectors have a
fixed heading and fixed actions around a separately scrolling body. Route
connectors through gutters, never through cards.

### Discoverability

Reach every action through a visible control. Keep keyboard shortcuts to
clipboard, search, and list or graph navigation, and make them discoverable
through tooltips or nearby hints. The full shortcut list belongs in
`docs/src/content/docs/reference/keyboard-shortcuts.md`.

Right-click menus gather one item's actions in the shared context menu, grouped
by separators with destructive actions last. They supplement visible controls.
Text fields keep the system editing menu, and empty areas show no menu.

## Accessibility

- Maintain readable contrast for text, controls, focus rings, and status cues.
- Show focus rings while the user moves around with the keyboard, not on what a
  dialog focused after a click.
- Provide visible keyboard focus and keyboard access to actions that appear on
  hover.
- Use semantic buttons, inputs, and dialog roles. Give icon-only controls names.
- Pair color with text, shape, position, or another cue.
- Keep exiting and hidden controls inert and out of the accessibility tree.
- Do not rely on motion to communicate state.

## Maintaining this guide

Record a decision here only when it applies across the app: the palette,
surfaces, type, motion, or a pattern several screens share. A rule that belongs
to one feature goes in that feature's code, tests, and `docs/`, not here. Leave
exact values to `src/styles/tokens.css`. `src/color-palette.test.ts`,
`src/stylesheets.test.ts`, `src/typography.test.ts`, and `src/motion.test.ts`
protect selected palette, contrast, stylesheet, typography, and motion rules.
If a design decision changes, update the relevant guardrail and explain
the reason in the change.
