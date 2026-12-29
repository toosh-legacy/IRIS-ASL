-- The recognizer was less sure of this caption than usual, so the therapist sees that it may be wrong.
ALTER TABLE utterances ADD COLUMN unsure boolean NOT NULL DEFAULT false;
