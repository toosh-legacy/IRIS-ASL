# Design

**Scene:** a therapist in a quiet office, eyes on a signer, glancing sideways for under a second.
So: the video owns the screen, and nothing moves unless its state changed.

**Call:** the other person fills the window. Captions sit in a strip under the picture, never over hands.
Transcript, Insights (therapist) and Settings are panels, one at a time, closed to begin with. An open
panel narrows the picture instead of covering it. Closing Insights hides all analytics.

**Portal:** the month fills the left and stays put, always six rows, while everything that changes sits on the
right. Each kind of day has a colour, an icon and a word, and the key beside the calendar is also the filter.

**Front page:** the only page with a large type scale and a character. Moss, the mascot, is drawn for this
project, waves on arrival and then keeps still. Its hands make no sign. Every statistic links to its source.

**Colour** (tokens in `apps/web/app/globals.css`): slate canvas, mint accent for primary action,
selection and "confirmed"; amber for unresolved translation; red for stop and error only.
The portal, setup, history and review use the light ground; the session is dark.
**Type:** Hanken Grotesk, one family, fixed rem scale at a 1.2 ratio. Captions 18-22 px, adjustable.
**Shape:** 8 px grid, 10 px radius on panels, 8 px on controls. Hairline borders, no glow, no nested cards.
**Status = icon + word + colour.** Provisional: dashed underline, "Translating". Settled: "Not reviewed".
Confirmed: check, "Confirmed by signer". Corrected: "Corrected by signer".
**Motion:** 120-220 ms, `--ease-out`, only on state change. Press scales to 0.97. Drawers 280 ms.
Hover effects sit behind `(hover: hover)`. Reduced motion keeps opacity and drops movement.
**Copy:** plain, sentence case, no eyebrows, no em dashes. Say "said" or "reported", never "feels" or "detected".
**Icons:** `@phosphor-icons/react`, regular weight.
