import { isComplete } from "@/components/insights/event-model";
import type { Recognition } from "@/lib/recognition";
import { Store } from "@/lib/session-store";
import type { Transcript } from "@/lib/types";

/**
 * What the recorded patient signs, in order: one answer for each thing the therapist asks. The videos
 * are an AI signer made with Sign-Speak from these sentences. The captions are not taken from here.
 * They are read from the video by the live service, so they can differ.
 */
export const ANSWERS = [
  { file: "1-meeting.mp4", signs: "I went back to the team meeting. I felt nervous." },
  { file: "2-slides.mp4", signs: "My coworker sent me the slides early. I felt relieved." },
  { file: "3-interpreter.mp4", signs: "I was angry when my manager forgot the interpreter." },
  { file: "4-decision.mp4", signs: "I missed the decision. I felt frustrated." },
  { file: "5-sister.mp4", signs: "My sister is learning to sign. I feel proud of her." },
  { file: "6-ask.mp4", signs: "I want to ask for an interpreter every week." },
];

const AFTER_QUESTION_MS = 1_200;
/** After a remark the therapist may go on, so the patient gives them longer. */
const AFTER_REMARK_MS = 4_500;
/** The longest wait for the caption of the last answer, in case none comes. */
const CAPTION_LIMIT_MS = 18_000;

/** How long to wait before answering a line, or null while its words can still change. */
export function pauseAfter(line: Transcript): number | null {
  if (!isComplete(line)) return null;
  return line.text.trim().endsWith("?") ? AFTER_QUESTION_MS : AFTER_REMARK_MS;
}

/**
 * Stands in for the patient's camera in a live demo. It plays the answers into one picture that never
 * stops, and answers each time the therapist has said something and gone quiet.
 */
export class RecordedPatient extends Store<{ stream: MediaStream | null }> {
  private clips: HTMLVideoElement[] = [];
  private current: HTMLVideoElement | null = null;
  private next = 0;
  private drawing: ReturnType<typeof setInterval> | undefined;
  private waiting: ReturnType<typeof setTimeout> | undefined;
  /** The therapist's newest line and its revision. What was there from the start is not answered again. */
  private heard: string | null = null;
  private lines: Transcript[] = [];
  /** When the last answer began, and the patient's captions that were settled by then. */
  private last: { at: number; captioned: Set<string> } | null = null;

  constructor(private recognition: Recognition) {
    super({ stream: null });
  }

  show() {
    const canvas = document.createElement("canvas");
    canvas.width = 720;
    canvas.height = 512;
    this.clips = ANSWERS.map(({ file }) => {
      const video = document.createElement("video");
      video.muted = true;
      video.playsInline = true;
      video.preload = "auto";
      video.src = `/patient/${file}`;
      // Back to the first frame, where the hands are at rest.
      video.onended = () => (video.currentTime = 0);
      return video;
    });
    this.current = this.clips[0];
    const context = canvas.getContext("2d");
    this.drawing = setInterval(() => {
      const video = this.current;
      // While it jumps back there is no frame, so the last one stays.
      if (video && video.readyState >= 2 && !video.seeking) context?.drawImage(video, 0, 0);
    }, 1000 / 30);
    const stream = canvas.captureStream(30);
    this.recognition.recorded = stream.getVideoTracks()[0];
    this.set({ stream });
  }

  hide() {
    clearInterval(this.drawing);
    clearTimeout(this.waiting);
    this.recognition.recorded = null;
    this.recognition.stopRecorded();
    for (const track of this.state.stream?.getTracks() ?? []) track.stop();
    for (const clip of this.clips) {
      clip.pause();
      clip.removeAttribute("src");
      clip.load();
    }
    this.clips = [];
    this.current = null;
    this.heard = null;
    this.last = null;
    this.set({ stream: null });
  }

  /** Every change of the captions comes here. New words from the therapist start the wait again. */
  hear(transcripts: Transcript[]) {
    this.lines = transcripts;
    const last = transcripts.filter((line) => line.speaker === "therapist").at(-1);
    const words = last ? `${last.utterance_id} ${last.text} ${last.state}` : "";
    if (words === this.heard) return;
    const first = this.heard === null;
    this.heard = words;
    clearTimeout(this.waiting);
    const pause = last && !first ? pauseAfter(last) : null;
    if (pause !== null) this.waiting = setTimeout(() => this.answer(), pause);
  }

  private answer() {
    const clip = this.clips[this.next];
    if (!clip) return;
    if (this.busy()) {
      this.waiting = setTimeout(() => this.answer(), 300);
      return;
    }
    this.next++;
    this.last = { at: Date.now(), captioned: settled(this.lines) };
    this.current = clip;
    void clip.play().catch(() => {});
  }

  /** Two answers without a rest between them are captioned as one, and wrongly. */
  private busy() {
    if (!this.last) return false;
    if (this.current && !this.current.paused && !this.current.ended) return true;
    const { at, captioned } = this.last;
    const read = [...settled(this.lines)].some((id) => !captioned.has(id));
    const unfinished = this.lines.some((line) => line.speaker === "client" && !isComplete(line));
    return (!read || unfinished) && Date.now() - at < CAPTION_LIMIT_MS;
  }
}

const settled = (lines: Transcript[]) =>
  new Set(lines.filter((line) => line.speaker === "client" && isComplete(line)).map((line) => line.utterance_id));
