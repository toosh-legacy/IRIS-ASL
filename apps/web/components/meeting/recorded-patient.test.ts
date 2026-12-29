import { existsSync } from "node:fs";
import { expect, test } from "vitest";
import type { Transcript } from "@/lib/types";
import { ANSWERS, pauseAfter } from "./recorded-patient";

const line = (text: string, state: Transcript["state"] = "settled") => ({ text, state }) as Transcript;

test("answers a question sooner than a remark, and never while the words still change", () => {
  const question = pauseAfter(line("How was your week?"));
  const remark = pauseAfter(line("That sounds hard."));
  expect(question).toBeLessThan(remark ?? 0);
  expect(pauseAfter(line("How was", "provisional"))).toBeNull();
  expect(pauseAfter(line("How was your week?", "finalizing"))).toBeNull();
});

test("every answer has its video", () => {
  for (const { file } of ANSWERS) expect(existsSync(`public/patient/${file}`), file).toBe(true);
});
