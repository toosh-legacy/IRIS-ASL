# Design

**Scene:** a therapist in a quiet office, eyes on a signer, glancing sideways for under a second.
So: the video owns the screen, and nothing moves unless its state changed.

**Call:** laid out like Zoom. The other person fills the window and you are in the corner. Captions sit in a strip
under the picture, never over hands. One bar at the bottom holds every control in one centered group, each
a circle over its name, so nothing needs a tooltip. Mint is showing, red is off or leaving. Insights open beside the picture and narrow it instead of covering it: this call first,
the history as a second bar. Each history graph answers one question: a sentence, the graph, then the quotes.

**Portal:** the month fills the left and stays put, always six rows, with its key under the title. Everything that
changes sits on the right. Each kind of day has a color, an icon and a word. Rows are links; text is not.

**A call as a picture:** the clock, because a session is timed and the picture should say where in it something was.
Events have names, not times, and arrows lead out to them: written around the clock on the review, numbered in the
call, where pressing a part opens it. Straight time lines are read
[faster than round ones](https://www.cg.tuwien.ac.at/research/publications/2019/waldner-2019-rld/waldner-2019-rld-paper.pdf), with
[about as many mistakes either way](https://vis.khoury.northeastern.edu/pubs/DiBartolomeo2020EvaluatingEffectTimeline), so the call
also has a line. Between visits the clocks are small and a thread joins the parts about the same matter: an order in
time, never a cause. No pie, and nothing is shown twice.

**Therapist's side:** the same counts everywhere, larger the closer you look: a brief beside the calendar, a row in
**People**, four tiles that choose the graph on a person's page, a clock of the visit on its review. Teal is always
pleasant, orange always unpleasant, and a word or a side says it too.

**Front page:** the only page with a large type scale and a character. Moss, the mascot, is drawn for this
project, waves on arrival and then keeps still. Its hands make no sign. Every statistic links to its source.

**Colour** (tokens in `apps/web/app/globals.css`): slate canvas, mint accent for primary action, selection
and pleasant feelings; amber for reminders, unpleasant feelings and the simulated label; red for stop and error only.
The portal and review use the light ground; joining and the call are dark.
**Type:** Hanken Grotesk, one family, fixed rem scale at a 1.2 ratio. Captions 18-22 px, adjustable.
**Shape:** 8 px grid, 10 px radius on panels, 8 px on controls. Hairline borders, no glow, no nested cards.
**Status = icon + word + colour.** A caption that is still arriving is slightly faded until it settles.
**Motion:** 120-220 ms, `--ease-out`, only on state change. Press scales to 0.97. Drawers 280 ms.
Hover effects sit behind `(hover: hover)`. Reduced motion keeps opacity and drops movement.
**Copy:** plain, sentence case, no eyebrows, no em dashes. Say "said" or "reported", never "feels" or "detected".
**Icons:** `@phosphor-icons/react`, regular weight.
