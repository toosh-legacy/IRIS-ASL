import { useEffect, useState } from "react";
import { useStore } from "@/lib/session-store";
import type { Role } from "@/lib/types";
import { RecordedPatient } from "./recorded-patient";
import type { Meeting } from "./use-meeting";

/** In a live demo, a recording is the patient until a real one joins. Its picture, or null. */
export function useRecordedPatient({ recognition, socket }: Meeting, role: Role): MediaStream | null {
  const { session, transcripts } = socket.view;
  const [patient] = useState(() => new RecordedPatient(recognition));
  const wanted =
    role === "therapist" &&
    session?.state === "open" &&
    session.recorded_patient &&
    !session.participants.some((person) => person.role === "client" && person.online);

  useEffect(() => {
    if (!wanted) return;
    patient.show();
    return () => patient.hide();
  }, [wanted, patient]);
  useEffect(() => {
    if (wanted) patient.hear(transcripts);
  }, [wanted, patient, transcripts]);

  return useStore(patient).stream;
}
