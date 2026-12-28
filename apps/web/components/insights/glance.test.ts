import { expect, it } from "vitest";
import type { Theme } from "@/lib/types";
import { leads } from "./glance";

const theme = (label: string, unpleasant: number, pleasant: number) => ({ key: label, label, unpleasant, pleasant, visits: unpleasant + pleasant, lines: [] }) as Theme;

it("names the clearest matter on each side", () => {
  const found = leads([theme("Interpreter", 4, 3), theme("Meeting", 6, 1), theme("Friend", 2, 4), theme("Sister", 0, 4)]);
  expect([found.unpleasant?.label, found.pleasant?.label]).toEqual(["Meeting", "Sister"]);
});
it("one visit more is not a pattern", () => {
  expect(leads([theme("Exam", 2, 1), theme("Mei", 1, 2)])).toEqual({ unpleasant: null, pleasant: null });
});
