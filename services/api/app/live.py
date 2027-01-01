"""Live session state: captions, streams, holds, sockets and derivation jobs.

This lives in the memory of ONE API process on purpose (unfinished captions are never stored), so
run a single uvicorn worker. Scaling out would need sticky routing by session id.
A restart ends all recognition and forgets holds and captions that had not settled.
"""

import asyncio
import contextlib
import json
import time
from collections.abc import Coroutine, Iterable
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any

from starlette.websockets import WebSocket

from app import providers
from app.config import get_settings
from app.db import pool
from app.errors import ApiException, log_exception, not_found
from app.models.contracts import (
    ClientRef,
    ConsentEvent,
    ConsentState,
    ContextEvent,
    ContextItem,
    Mode,
    Participant,
    ProcessingHold,
    ProcessingState,
    Provider,
    ProviderStatus,
    ProviderStatusEvent,
    RecognitionStart,
    Retrieval,
    RetrievalEvent,
    Role,
    ServerEvent,
    SessionState,
    SessionStateEvent,
    SnapshotEvent,
    TherapistSnapshot,
    Transcript,
    TranscriptEvent,
    TranscriptRemovedEvent,
    UtteranceContext,
)
from app.pipeline.extract import extract
from app.pipeline.reducer import StreamReducer
from app.pipeline.retrieve import retrieve
from app.security import AuthUser, new_id
from app.services.retention import apply_consent_change, load_consent, persist_line

THERAPIST_ONLY = {"context.updated", "retrieval.updated"}
DEBOUNCE_S = 0.35
EXTRACT_TIMEOUT_S = 12.0
HANGUP_TIMEOUT_S = 5.0
OWNER_GRACE_S = 20.0
LATE_CALL_S = 120.0
ENDED_TTL_S = 30 * 60
IDLE_TTL_S = 12 * 3600  # an open session nobody has been in for this long leaves memory
TAKEN_OVER = 4409  # the same person opened this call somewhere else

STATUS_MESSAGES = {
    "disconnected": "Captions stopped because the speaker's connection was lost.",
    "script_finished": "The simulated conversation has finished.",
    "provider_failed": "Captions stopped because of a provider problem. You can start them again.",
}


class Connection:
    """One authenticated socket. A single pump task writes, so event order is preserved."""

    def __init__(self, ws: WebSocket, user: AuthUser):
        self.ws, self.user = ws, user
        self.queue: asyncio.Queue[str] = asyncio.Queue(maxsize=1000)
        self.close_code: int | None = None
        self.closed = asyncio.Event()

    def send(self, text: str) -> None:
        try:
            self.queue.put_nowait(text)
        except asyncio.QueueFull:
            self.close(1013)

    def close(self, code: int) -> None:
        if self.close_code is None:
            self.close_code = code
        self.closed.set()

    async def pump(self) -> None:
        while True:
            text = await self.queue.get()
            try:
                await self.ws.send_text(text)
            finally:
                self.queue.task_done()


@dataclass
class Stream:
    id: str
    role: Role
    owner_id: str
    reducer: StreamReducer
    handle: providers.StreamHandle | None = None
    closed_at: float | None = None
    hangup: asyncio.Task[None] | None = None


@dataclass
class Job:
    order: int
    task: asyncio.Task[None]


@dataclass
class LiveSession:
    id: str
    org_id: str
    client: ClientRef
    client_user_id: str | None
    label: str
    mode: Mode
    state: str
    started_at: datetime
    # Invented people, launched by one visitor who plays both of them.
    sandbox: bool
    members: dict[str, Participant]
    consents: dict[str, ConsentState]
    transcripts: dict[str, Transcript] = field(default_factory=dict)
    contexts: dict[str, UtteranceContext] = field(default_factory=dict)
    retrieval: Retrieval | None = None
    # Holds stack: if both people stop, each has to lift their own.
    holds: dict[str, Role] = field(default_factory=dict)
    connections: list[Connection] = field(default_factory=list)
    streams: dict[Role, Stream] = field(default_factory=dict)
    # Streams whose owner just lost their last socket, by user id. Coming back cancels it.
    orphans: dict[str, asyncio.Task[None]] = field(default_factory=dict)
    closed_streams: dict[str, Stream] = field(default_factory=dict)
    statuses: dict[Role, ProviderStatus] = field(default_factory=dict)
    # Lines that were saved, corrected, retracted or deleted. Provider updates never touch them.
    sealed: set[str] = field(default_factory=set)
    jobs: dict[str, Job] = field(default_factory=dict)
    saves: set[asyncio.Task[None]] = field(default_factory=set)
    # One count per role: a shared one would let the patient count the therapist's private work.
    sequences: dict[Role, int] = field(default_factory=lambda: {"client": 0, "therapist": 0})
    job_order: int = 0
    shown_order: int = 0
    expires_at: float | None = None
    last_used: float = field(default_factory=time.monotonic)
    # Serialises commands that write to the database. Stop never waits for it.
    lock: asyncio.Lock = field(default_factory=asyncio.Lock)

    def __post_init__(self) -> None:
        for role in ("client", "therapist"):
            self.statuses[role] = ProviderStatus(stream=role, provider=self._provider(role))

    def _provider(self, role: Role) -> Provider:
        if self.mode == "fixture":
            return "fixture"
        return "iris5" if role == "client" else "asr1"

    # --- views ---

    @property
    def processing_allowed(self) -> bool:
        consent = self.consents.get(self.client_user_id or "")
        granted = consent is not None and consent.scopes["live_processing"]
        return self.state == "open" and not self.holds and granted

    @property
    def memory_allowed(self) -> bool:
        """Whether the client lets earlier sessions show up in this one."""
        client = self.member_id("client")
        return bool(client and self.consents[client].scopes["memory_retrieval"])

    def member_id(self, role: Role) -> str | None:
        return next((m.user_id for m in self.members.values() if m.role == role), None)

    def view(self) -> SessionState:
        online = {c.user.id for c in self.connections}
        hold = next(iter(self.holds.items()), None)
        return SessionState(
            id=self.id,
            label=self.label,
            mode=self.mode,
            state="open" if self.state == "open" else "ended",
            started_at=self.started_at,
            client=self.client,
            participants=[
                m.model_copy(update={"online": m.user_id in online}) for m in self.members.values()
            ],
            consents=list(self.consents.values()),
            streams=dict(self.statuses),
            processing_hold=ProcessingHold(user_id=hold[0], role=hold[1]) if hold else None,
            recorded_patient=self._recorded_patient(),
        )

    def ordered_transcripts(self) -> list[Transcript]:
        """By time. Lines that began in the same millisecond stay in the order they arrived."""
        return sorted(self.transcripts.values(), key=lambda t: t.t_start_ms)

    # --- sockets ---

    def broadcast(
        self,
        event: ServerEvent,
        roles: Iterable[Role] | None = None,
        only: Connection | None = None,
    ) -> None:
        if event.type in THERAPIST_ONLY:
            roles = ("therapist",)
        targets = [
            c
            for c in ([only] if only else self.connections)
            if roles is None or c.user.role in roles
        ]
        if not targets:
            return
        content = event.model_dump(mode="json", by_alias=True)
        for role in {c.user.role for c in targets}:
            self.sequences[role] += 1
            envelope = {
                "schema_version": 1,
                "session_id": self.id,
                "sequence": self.sequences[role],
            }
            text = json.dumps(envelope | content)
            for connection in targets:
                if connection.user.role == role:
                    connection.send(text)

    def broadcast_state(self) -> None:
        self.broadcast(SessionStateEvent(session=self.view()))

    def connect(self, connection: Connection) -> None:
        mine = [c for c in self.connections if c.user.id == connection.user.id]
        # One tab holds a call. Two would answer the same video offers and undo each other's work.
        for old in mine:
            self.connections.remove(old)
            old.close(TAKEN_OVER)
        self.connections.append(connection)
        if orphan := self.orphans.pop(connection.user.id, None):
            orphan.cancel()
        therapist = None
        if connection.user.role == "therapist":
            therapist = TherapistSnapshot(
                contexts=list(self.contexts.values()), retrieval=self.retrieval
            )
        snapshot = SnapshotEvent(
            session=self.view(), transcripts=self.ordered_transcripts(), therapist=therapist
        )
        self.broadcast(snapshot, only=connection)
        if not mine:
            self.broadcast_state()

    def disconnect(self, connection: Connection) -> None:
        if connection in self.connections:
            self.connections.remove(connection)
        self.last_used = time.monotonic()
        user = connection.user
        if any(c.user.id == user.id for c in self.connections):
            return
        self.broadcast_state()
        if self._owned(user.id):
            self._watch_orphan(user.id)

    def _owned(self, user_id: str) -> list[Stream]:
        return [stream for stream in self.streams.values() if stream.owner_id == user_id]

    def _watch_orphan(self, owner_id: str) -> None:
        if waiting := self.orphans.pop(owner_id, None):
            waiting.cancel()
        self.orphans[owner_id] = spawn(self._end_orphan(owner_id))

    async def _end_orphan(self, owner_id: str) -> None:
        await asyncio.sleep(OWNER_GRACE_S)
        if not any(c.user.id == owner_id for c in self.connections):
            for stream in self._owned(owner_id):
                self._close_stream(stream, "paused", "disconnected")

    async def flush(self) -> None:
        """Let queued events reach the sockets, so nothing older trails a command's response."""
        waits = [c.queue.join() for c in self.connections]
        if waits:
            with contextlib.suppress(TimeoutError):
                await asyncio.wait_for(asyncio.gather(*waits), 1.0)

    # --- recognition ---

    async def start(self, user: AuthUser) -> RecognitionStart:
        if self.state != "open":
            raise ApiException(409, "session_ended", "This session has ended.")
        if self.mode != get_settings().app_mode:
            # Otherwise simulated and real captions could mix under the wrong label.
            raise ApiException(
                409, "mode_mismatch", "This session was created in another mode. Start a new one."
            )
        if not self.consents[user.id].scopes["live_processing"]:
            raise ApiException(403, "consent_required", "Allow live processing first.")
        speech_off = get_settings().stt_provider == "off"
        if self.mode == "live" and user.role == "therapist" and speech_off:
            raise ApiException(409, "speech_off", "Spoken captions are turned off on this server.")
        # Lift the caller's own hold even if another remains, or two holds could never be resolved.
        if self.holds.pop(user.id, None):
            self.broadcast_state()
        if any(holder != user.id for holder in self.holds):
            raise ApiException(
                409, "held_by_other", "Processing was stopped by the other participant."
            )
        recorded = await self._stand_in(user)
        if self.state != "open" or self.holds:
            raise ApiException(409, "stopped", "Processing was stopped before it began.")
        if running := self.streams.get(user.role):
            if running.owner_id == user.id:
                raise ApiException(409, "already_active", "Captions are already running.")
            if self.mode == "fixture":  # the simulation already speaks for this person
                return RecognitionStart(mode=self.mode, stream_id=running.id, credentials=None)
            self._close_stream(running, "idle")  # the real patient came, so the recording goes
        started = await self._open(user.role, user.id, self.members[user.id].display_name)
        return started.model_copy(update={"recorded": recorded})

    def _recorded_patient(self) -> bool:
        return self.sandbox and self.mode == "live" and get_settings().recorded_patient

    async def _stand_in(self, user: AuthUser) -> RecognitionStart | None:
        """In a demo, the simulation speaks for the person who has not joined, so that one
        visitor sees a whole conversation. Never for a real account. In live mode, only if
        RECORDED_PATIENT is on, it is a recorded patient, played and sent for
        captions by the therapist's browser."""
        role: Role = "therapist" if user.role == "client" else "client"
        absent = self.member_id(role)
        if not self.sandbox or absent is None or self.streams:
            return None
        here = any(c.user.id == absent for c in self.connections)
        if self.mode == "live" and (not self._recorded_patient() or role == "therapist" or here):
            return None
        async with self.lock:
            # Whoever launched the demo plays both people, and joining is what agrees to this.
            if self.consents[absent].version == 0:
                person = AuthUser(absent, self.org_id, self.members[absent].display_name, role)
                async with pool().acquire() as conn:
                    state, _ = await apply_consent_change(
                        conn, self.id, person, dict.fromkeys(self.consents[absent].scopes, True)
                    )
                self.consents[absent] = state
                self.broadcast(ConsentEvent(consents=list(self.consents.values())))
        if self.consents[absent].scopes["live_processing"] and role not in self.streams:
            return await self._open(role, user.id, self.members[absent].display_name)
        return None

    async def _open(self, role: Role, owner_id: str, name: str) -> RecognitionStart:
        stream_id = new_id("str")
        offset_ms = max(0, int((datetime.now(UTC) - self.started_at).total_seconds() * 1000))
        reducer = StreamReducer(self.id, stream_id, role, name, self._provider(role), offset_ms)
        stream = Stream(stream_id, role, owner_id, reducer)
        self.streams[role] = stream
        self._set_status(role, "starting")
        if not any(c.user.id == owner_id for c in self.connections):
            self._watch_orphan(owner_id)  # nobody is there to see or stop it

        async def emit(update: providers.ProviderUpdate) -> None:
            self.apply_update(stream, update)

        try:
            handle, credentials = await providers.start_stream(
                role, stream_id, emit, session_id=self.id
            )
        except providers.ProviderError as exc:
            self._close_stream(stream, "error", exc.code, exc.message)
            raise ApiException(503, exc.code, exc.message) from None
        except BaseException as exc:
            self._close_stream(stream, "error", "provider_unavailable")
            if not isinstance(exc, Exception):
                raise
            log_exception("provider start", exc)
            raise ApiException(
                503, "provider_unavailable", "Captions are unavailable right now."
            ) from None
        stream.handle = handle
        if stream.closed_at is not None:
            await self._hang_up(stream)
            raise ApiException(409, "stopped", "Processing was stopped before it began.")
        if credentials is None and self.statuses[role].state == "starting":
            self._set_status(role, "active")
        self._catch_up()
        return RecognitionStart(mode=self.mode, stream_id=stream_id, credentials=credentials)

    def owned_stream(self, user: AuthUser, stream_id: str) -> Stream | None:
        """The caller's running stream, or None if the id is stale or someone else's."""
        return next((s for s in self._owned(user.id) if s.id == stream_id), None)

    def set_call(self, user: AuthUser, stream_id: str, call_url: str) -> None:
        # A stop can overtake the browser's call setup; the closed handle then hangs up at once.
        stream = self.owned_stream(user, stream_id) or self.closed_streams.get(stream_id)
        if stream is None or stream.owner_id != user.id or stream.handle is None:
            raise ApiException(409, "stream_inactive", "That caption stream is not running.")
        set_call = getattr(stream.handle, "set_call", None)
        if set_call is None:
            return
        try:
            set_call(call_url)
        except ValueError:
            raise ApiException(422, "invalid_call_url", "The call address is not valid.") from None

    def fail_stream(self, stream: Stream, code: str) -> None:
        if code == "disconnected":  # the owner left the page
            self._close_stream(stream, "paused", code)
        else:
            self._close_stream(stream, "error", code, STATUS_MESSAGES["provider_failed"])

    def apply_update(self, stream: Stream, update: providers.ProviderUpdate) -> None:
        if self.streams.get(stream.role) is not stream:
            return
        if update.phrases is not None:
            for transcript in stream.reducer.apply(update.phrases):
                self._merge(self._after_question(stream, transcript))
            while stream.reducer.doubted:
                self.saves.add(task := spawn(self._doubt(stream.reducer.doubted.pop())))
                task.add_done_callback(self.saves.discard)
        if update.state in ("idle", "error"):
            self._close_stream(stream, update.state, update.code, update.message)
            return
        current = self.statuses[stream.role]
        state = update.state or ("active" if update.phrases else current.state)
        activity = update.activity or current.activity
        self._set_status(stream.role, state, update.code, update.message, activity)

    def _after_question(self, stream: Stream, line: Transcript) -> Transcript:
        """The recorded patient only signs once the therapist is done. The provider can open the
        answer during the rest before it, which would place it ahead of the question."""
        if self.mode != "live" or stream.role != "client" or stream.owner_id == self.client_user_id:
            return line
        asked = [
            t.t_end_ms
            for t in self.transcripts.values()
            if t.speaker == "therapist" and t.state != "retracted" and t.t_end_ms <= line.t_end_ms
        ]
        start = max([line.t_start_ms, *asked])
        return line.model_copy(update={"t_start_ms": start})

    def _set_status(
        self,
        role: Role,
        state: ProcessingState,
        code: str | None = None,
        message: str | None = None,
        activity: Any = None,
    ) -> None:
        status = self.statuses[role].model_copy(
            update={
                "state": state,
                "code": code,
                "message": message or STATUS_MESSAGES.get(code or ""),
                "activity": activity,
            }
        )
        if status != self.statuses[role]:
            self.statuses[role] = status
            self.broadcast(ProviderStatusEvent(status=status))

    def _close_stream(
        self,
        stream: Stream,
        state: ProcessingState,
        code: str | None = None,
        message: str | None = None,
    ) -> None:
        if stream.closed_at is not None:
            return
        now = time.monotonic()
        stream.closed_at = now
        self.streams.pop(stream.role, None)
        self.closed_streams = {
            i: s for i, s in self.closed_streams.items() if now - (s.closed_at or 0) < LATE_CALL_S
        }
        self.closed_streams[stream.id] = stream
        for transcript in stream.reducer.close():
            self._merge(transcript)
        for line in list(self.transcripts.values()):
            if line.stream_id == stream.id and line.state in ("provisional", "finalizing"):
                self.remove_line(line.utterance_id)
        self._set_status(stream.role, state, code, message)
        stream.hangup = spawn(self._hang_up(stream))
        if state != "idle":  # a stand-in goes when the person who brought it does
            for other in self._owned(stream.owner_id):
                self._close_stream(other, state, code, message)

    async def _hang_up(self, stream: Stream) -> None:
        if stream.handle is None:
            return
        try:
            await asyncio.wait_for(stream.handle.stop(), HANGUP_TIMEOUT_S)
        except Exception as exc:
            log_exception("provider stop", exc)

    async def stop(self, user: AuthUser) -> None:
        """Set the caller's hold and halt everything. Safe to repeat."""
        if self.state == "open":
            self.holds.setdefault(user.id, user.role)
        await self.halt()

    async def halt(self) -> None:
        # Everything up to the first await is atomic, so a stop cannot interleave with events.
        streams = list(self.streams.values())
        for stream in streams:
            self._close_stream(stream, "paused")
        tasks = [job.task for job in self.jobs.values()]
        for uid in list(self.jobs):
            self.cancel_job(uid)
            if uid not in self.contexts:
                self.broadcast(ContextEvent(status="removed", utterance_id=uid))
        self.broadcast_state()
        hangups = [s.hangup for s in streams if s.hangup]
        await asyncio.gather(*hangups, *tasks, return_exceptions=True)
        await self.flush()

    async def end(self) -> None:
        self.state = "ended"
        self.holds.clear()
        self.expires_at = time.monotonic() + ENDED_TTL_S
        await self.halt()
        await self._keep()
        providers.forget_session(self.id)

    # --- lines and derived context ---

    def _merge(self, incoming: Transcript) -> None:
        uid = incoming.utterance_id
        if uid in self.sealed:
            return
        old = self.transcripts.get(uid)
        if incoming.state == "retracted":
            if old:
                self.remove_line(uid)
            return
        line = incoming.model_copy(
            update={"revision": max(incoming.revision, old.revision + 1 if old else 1)}
        )
        self.transcripts[uid] = line
        self.broadcast(TranscriptEvent(transcript=line))
        self.drop_context(uid)
        if line.state == "settled":
            self.derive(line)
            self.keep()

    async def _doubt(self, uid: str) -> None:
        """Mark a caption that had already settled. Its words, and so its revision, stay."""
        async with self.lock:  # a save in progress would put the unmarked line back
            line = self.transcripts.get(uid)
            if line is None or line.unsure or line.state != "settled":
                return
            line = self.transcripts[uid] = line.model_copy(update={"unsure": True})
            self.broadcast(TranscriptEvent(transcript=line))
            if line.persisted:
                await pool().execute("UPDATE utterances SET unsure = true WHERE id = $1", uid)

    def keep(self) -> None:
        """Save every settled line whose speaker allows it. Nobody has to press anything."""
        task = spawn(self._keep())
        self.saves.add(task)
        task.add_done_callback(self.saves.discard)

    async def _keep(self) -> None:
        # The context is already being worked out for the therapist, so save that one.
        if self.jobs:
            await asyncio.wait({job.task for job in self.jobs.values()})
        async with self.lock:
            for line in self.ordered_transcripts():
                speaker = self.member_id(line.speaker)
                if line.persisted or line.state not in ("settled", "corrected") or not speaker:
                    continue
                if self.consents[speaker].scopes["transcript_persistence"]:
                    try:
                        await self.save(line, line, speaker)
                    except Exception as exc:  # tried again with the next line, and at the end
                        log_exception("save", exc)

    async def save(self, old: Transcript, line: Transcript, speaker_id: str) -> Transcript:
        """Put a line in the record if its speaker allows saving. Callers hold the lock."""
        uid = line.utterance_id
        # Seal first: provider updates must not change the line while we save it.
        was_sealed = uid in self.sealed
        self.sealed.add(uid)
        context: UtteranceContext | None = None
        try:
            if self.consents[speaker_id].scopes["transcript_persistence"]:
                if line.speaker == "client":
                    context = self.contexts.get(uid)
                    if context is None or context.source_revision != line.revision:
                        context = await self.extract(line, local_only=not self.processing_allowed)
                async with pool().acquire() as conn:
                    saved = await persist_line(
                        conn, line, context, speaker_id, index=self.processing_allowed
                    )
                line = line.model_copy(update={"persisted": saved})
                if saved:
                    line = line.model_copy(update={"verification": "confirmed"})
                if saved and context:
                    items = [
                        i.model_copy(update={"verification": "confirmed"}) for i in context.items
                    ]
                    context = context.model_copy(update={"items": items})
        except BaseException:
            if not was_sealed:
                self.sealed.discard(uid)
            raise
        self.transcripts[uid] = line
        self.broadcast(TranscriptEvent(transcript=line))
        if line.revision != old.revision:
            self.drop_context(uid)
            if old.persisted:
                registry.withdraw(self.client.id, [uid])
        if context and uid in self.contexts:
            self.refresh_context(context)
        elif context or line.revision != old.revision:
            self.derive(line, context)
        return line

    def remove_line(self, uid: str) -> None:
        if self.transcripts.pop(uid, None):
            self.broadcast(TranscriptRemovedEvent(utterance_id=uid))
        self.drop_context(uid)

    def cancel_job(self, uid: str) -> bool:
        job = self.jobs.pop(uid, None)
        if job:
            job.task.cancel()
        return job is not None

    def drop_context(self, uid: str) -> None:
        pending = self.cancel_job(uid)
        if self.contexts.pop(uid, None) or pending:
            self.broadcast(ContextEvent(status="removed", utterance_id=uid))
            if self.retrieval and self.retrieval.for_utterance_id == uid:
                self.retrieval = None
                self.broadcast(RetrievalEvent(retrieval=Retrieval()))

    def drop_related(self, utterance_ids: Iterable[str]) -> None:
        """Take withdrawn or dismissed records out of the retrieval on screen."""
        gone = set(utterance_ids)
        if self.retrieval and any(r.utterance_id in gone for r in self.retrieval.results):
            kept = [r for r in self.retrieval.results if r.utterance_id not in gone]
            self.retrieval = self.retrieval.model_copy(update={"results": kept})
            self.broadcast(RetrievalEvent(retrieval=self.retrieval))

    def memory_changed(self) -> None:
        """The client switched memory on or off for this session: redo what is on screen."""
        shown, self.retrieval = self.retrieval, None
        if shown:
            self.broadcast(RetrievalEvent(retrieval=Retrieval()))
        lines = [t for t in self.ordered_transcripts() if t.utterance_id in self.contexts]
        if self.memory_allowed and lines:
            self.derive(lines[-1], self.contexts[lines[-1].utterance_id])

    def _is_current(self, uid: str, revision: int) -> bool:
        line = self.transcripts.get(uid)
        return (
            self.processing_allowed
            and line is not None
            and line.revision == revision
            and line.state in ("settled", "corrected")
        )

    def derive(self, line: Transcript, context: UtteranceContext | None = None) -> None:
        """Queue context + retrieval for a client line, replacing any job for an older revision."""
        if line.speaker != "client" or not self._is_current(line.utterance_id, line.revision):
            return
        pending = self.jobs.get(line.utterance_id)
        self.cancel_job(line.utterance_id)
        if context and pending:
            order = pending.order  # same words, already extracted: keep its place in the queue
        else:
            order = self.job_order = self.job_order + 1
        task = spawn(self._derive(line, context, order))
        self.jobs[line.utterance_id] = Job(order, task)

    def _catch_up(self) -> None:
        """Lines that a stop cut off before their context was ready get it once both allow it."""
        for line in self.ordered_transcripts():
            uid = line.utterance_id
            if line.state in ("settled", "corrected") and not (
                uid in self.contexts or uid in self.jobs
            ):
                self.derive(line)

    def refresh_context(self, context: UtteranceContext) -> None:
        """Same words, new verification. Retrieval stays on whichever line is newest."""
        self.contexts[context.utterance_id] = context
        if self.processing_allowed:
            self.broadcast(
                ContextEvent(status="ready", utterance_id=context.utterance_id, context=context)
            )

    async def extract(self, line: Transcript, local_only: bool) -> UtteranceContext:
        earlier = [
            t.text
            for t in self.ordered_transcripts()
            if t.t_start_ms < line.t_start_ms and t.state in ("settled", "corrected")
        ][-4:]
        args = (line.text, line.utterance_id, line.revision, line.speaker, earlier)
        if not local_only:
            try:
                return await asyncio.wait_for(extract(*args), EXTRACT_TIMEOUT_S)
            except Exception as exc:
                log_exception("extract", exc)
        return await extract(*args, local_only=True)

    async def _derive(self, line: Transcript, context: UtteranceContext | None, order: int) -> None:
        uid, revision = line.utterance_id, line.revision
        try:
            if context is None:
                self.broadcast(ContextEvent(status="loading", utterance_id=uid))
                await asyncio.sleep(DEBOUNCE_S / get_settings().fixture_speed)
                context = await self.extract(line, local_only=False)
            if not self._is_current(uid, revision):
                return
            self.contexts[uid] = context
            self.broadcast(ContextEvent(status="ready", utterance_id=uid, context=context))
            retrieval = await self._retrieve(line, context.topic)
            if self._is_current(uid, revision) and order > self.shown_order:
                self.shown_order = order
                self.retrieval = retrieval
                self.broadcast(RetrievalEvent(retrieval=retrieval))
        except Exception as exc:
            log_exception("derive", exc)
            if self._is_current(uid, revision) and uid not in self.contexts:
                self.broadcast(ContextEvent(status="error", utterance_id=uid))
        finally:
            job = self.jobs.get(uid)
            if job and job.order == order:
                del self.jobs[uid]

    async def _retrieve(self, line: Transcript, topic: str | None) -> Retrieval:
        therapist = self.member_id("therapist") or ""
        while True:
            epoch = registry.epochs.get(self.client.id, 0)
            if not self.memory_allowed:
                return Retrieval(for_utterance_id=line.utterance_id, source_revision=line.revision)
            async with pool().acquire() as conn:
                result = await retrieve(
                    conn,
                    org_id=self.org_id,
                    client_id=self.client.id,
                    exclude_session_id=self.id,
                    exclude_utterance_id=line.utterance_id,
                    text=line.text,
                    topic=topic,
                    user_id=therapist,
                )
            # Something was withdrawn while we were reading: the result may cite it, so redo it.
            if registry.epochs.get(self.client.id, 0) == epoch:
                return result.model_copy(
                    update={
                        "for_utterance_id": line.utterance_id,
                        "source_revision": line.revision,
                    }
                )


_tasks: set[asyncio.Task[Any]] = set()


def spawn(coro: Coroutine[Any, Any, None]) -> asyncio.Task[None]:
    task = asyncio.create_task(coro)
    _tasks.add(task)
    task.add_done_callback(_tasks.discard)
    return task


class Registry:
    def __init__(self) -> None:
        self.sessions: dict[str, LiveSession] = {}
        # Bumped whenever a client's evidence is withdrawn; see LiveSession._retrieve.
        self.epochs: dict[str, int] = {}
        self._lock = asyncio.Lock()

    def get(self, session_id: str) -> LiveSession | None:
        return self.sessions.get(session_id)

    def session_of(self, utterance_id: str) -> str | None:
        for session in self.sessions.values():
            if utterance_id in session.transcripts:
                return session.id
        return None

    async def open(self, session_id: str) -> LiveSession:
        """The live session, loading approved history from the database on first use.

        Callers must have authorised the session id already (see app.access).
        """
        async with self._lock:
            session = self.sessions.get(session_id)
            if session is None:
                session = self.sessions[session_id] = await _load(session_id)
            return session

    def withdraw(
        self, client_id: str, utterance_ids: Iterable[str] = (), session_id: str | None = None
    ) -> None:
        """Evidence was purged, or a session was hidden from memory: clear it from live views."""
        self.epochs[client_id] = self.epochs.get(client_id, 0) + 1
        gone = set(utterance_ids)
        for live in self.sessions.values():
            if live.client.id == client_id:
                results = live.retrieval.results if live.retrieval else []
                live.drop_related(
                    gone | {r.utterance_id for r in results if r.session_id == session_id}
                )

    async def evict(self, session_id: str, close_code: int = 1001) -> None:
        live = self.sessions.pop(session_id, None)
        if live:
            await live.end()
            for connection in list(live.connections):
                connection.close(close_code)

    async def sweep(self) -> None:
        """Forget ended sessions after a while, and delete expired demo sandboxes."""
        now = time.monotonic()
        for live in list(self.sessions.values()):
            idle = not live.connections and live.last_used < now - IDLE_TTL_S
            if idle or (live.expires_at is not None and live.expires_at < now):
                await self.evict(live.id)
        rows = await pool().fetch("SELECT id FROM organizations WHERE expires_at < now()")
        expired = {r["id"] for r in rows}
        orgs = list({live.org_id for live in self.sessions.values()})
        rows = await pool().fetch("SELECT id FROM organizations WHERE id = ANY($1)", orgs)
        kept = {r["id"] for r in rows} - expired
        for live in list(self.sessions.values()):
            # `in orgs`: a session opened during the query above has not been checked.
            if live.org_id in orgs and live.org_id not in kept:
                await self.evict(live.id, 4401)
        if expired:
            await pool().execute(
                "DELETE FROM organizations WHERE id = ANY($1) AND expires_at < now()", list(expired)
            )

    async def close(self) -> None:
        for session_id in list(self.sessions):
            await self.evict(session_id)
        for task in list(_tasks):
            task.cancel()
        await asyncio.gather(*_tasks, return_exceptions=True)


async def _load(session_id: str) -> LiveSession:
    async with pool().acquire() as conn, conn.transaction(isolation="repeatable_read"):
        row = await conn.fetchrow(
            "SELECT s.*, c.display_name AS client_name, c.user_id AS client_user_id, o.is_sandbox"
            " FROM sessions s JOIN clients c ON c.id = s.client_id AND c.org_id = s.org_id"
            " JOIN organizations o ON o.id = s.org_id"
            " WHERE s.id = $1",
            session_id,
        )
        if row is None:
            raise not_found()
        members = await conn.fetch(
            "SELECT m.user_id, m.role, u.display_name FROM session_members m"
            " JOIN users u ON u.id = m.user_id WHERE m.session_id = $1 ORDER BY m.role DESC",
            session_id,
        )
        consents = {
            m["user_id"]: await load_consent(conn, session_id, m["user_id"], m["role"])
            for m in members
        }
        lines = await conn.fetch(
            "SELECT t.*, u.display_name FROM utterances t JOIN users u ON u.id = t.speaker_id"
            " WHERE t.session_id = $1 AND t.org_id = $2 AND t.client_id = $3",
            session_id,
            row["org_id"],
            row["client_id"],
        )
        items = await conn.fetch(
            "SELECT i.* FROM context_items i JOIN utterances t ON t.id = i.utterance_id"
            " WHERE t.session_id = $1 ORDER BY i.id",
            session_id,
        )
    live = LiveSession(
        id=row["id"],
        org_id=row["org_id"],
        client=ClientRef(id=row["client_id"], display_name=row["client_name"]),
        client_user_id=row["client_user_id"],
        label=row["label"],
        mode=row["mode"],
        state=row["state"],
        started_at=row["started_at"],
        sandbox=row["is_sandbox"],
        members={
            m["user_id"]: Participant(
                user_id=m["user_id"], display_name=m["display_name"], role=m["role"], online=False
            )
            for m in members
        },
        consents=consents,
        expires_at=time.monotonic() + ENDED_TTL_S if row["state"] == "ended" else None,
    )
    for line in lines:
        uid = line["id"]
        live.sealed.add(uid)
        live.transcripts[uid] = Transcript(
            session_id=session_id,
            stream_id="approved",
            utterance_id=uid,
            revision=line["revision"],
            speaker=line["speaker"],
            speaker_name=line["display_name"],
            source_language=line["source_language"],
            t_start_ms=line["t_start_ms"],
            t_end_ms=line["t_end_ms"],
            text=line["approved_text"],
            state="corrected" if line["corrected"] else "settled",
            verification="confirmed",
            provider=line["source"],
            persisted=True,
            unsure=line["unsure"] and not line["corrected"],
        )
        if line["speaker"] == "client":
            live.contexts[uid] = UtteranceContext(
                utterance_id=uid,
                source_revision=line["revision"],
                topic=line["topic"],
                items=[
                    ContextItem(**{k: i[k] for k in ContextItem.model_fields})
                    for i in items
                    if i["utterance_id"] == uid
                ],
            )
    return live


registry = Registry()
