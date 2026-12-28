import { Smiley, SmileyMeh, SmileyNervous, SmileySad, type Icon, type IconWeight } from "@phosphor-icons/react";

/** The patient's own answer to "How are you today?". Always a word as well as a face. */
export const MOODS: { rating: number; word: string; Icon: Icon; weight: IconWeight }[] = [
  { rating: 1, word: "Very hard", Icon: SmileySad, weight: "fill" },
  { rating: 2, word: "Hard", Icon: SmileyNervous, weight: "regular" },
  { rating: 3, word: "Okay", Icon: SmileyMeh, weight: "regular" },
  { rating: 4, word: "Good", Icon: Smiley, weight: "regular" },
  { rating: 5, word: "Very good", Icon: Smiley, weight: "fill" },
];
export const moodOf = (rating: number | null) => MOODS.find((mood) => mood.rating === rating) ?? null;
