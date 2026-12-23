"""Evidence -> graph. A projection: no table, no inference, and no causal edges.

Every edge names the utterances that justify it, and `evidence` holds every one it names.
"""

import re
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Literal

from app.models.contracts import (
    ContextItem,
    ContextKind,
    EdgeKind,
    Evidence,
    Graph,
    GraphEdge,
    GraphNode,
    NodeKind,
)

MAX_LABEL = 90
Status = Literal["candidate", "confirmed"]
_KINDS: dict[ContextKind, tuple[NodeKind, EdgeKind]] = {
    "situation": ("experience", "describes_experience"),
    "reported_feeling": ("reported_feeling", "reports_feeling"),
    "reported_action": ("reported_action", "reports_action"),
    "reported_thought": ("reported_thought", "describes_experience"),
    "reported_sensation": ("reported_sensation", "describes_experience"),
    "patient_goal": ("patient_goal", "references_goal"),
}


@dataclass(frozen=True)
class Observation:
    id: str
    session_id: str
    utterance_id: str | None
    body: str
    created_at: datetime


def _slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


def _label(text: str) -> str:
    text = " ".join(text.split())
    return text if len(text) <= MAX_LABEL else text[: MAX_LABEL - 1].rstrip() + "…"


def shown(item: ContextItem) -> bool:
    """Someone else's feeling or an imagined one must not look like the client's report."""
    return item.time_context != "hypothetical" and (
        item.kind != "reported_feeling" or item.subject == "client"
    )


class _Builder:
    def __init__(self) -> None:
        self.nodes: dict[str, GraphNode] = {}
        self.edges: dict[str, GraphEdge] = {}
        self.evidence: dict[str, Evidence] = {}

    def node(
        self,
        id: str,
        kind: NodeKind,
        label: str,
        cites: list[str],
        status: Status,
        session_id: str | None = None,
        occurred_at: datetime | None = None,
    ) -> None:
        node = self.nodes.get(id)
        if node is None:
            self.nodes[id] = GraphNode(
                id=id,
                kind=kind,
                label=_label(label),
                session_id=session_id,
                occurred_at=occurred_at,
                source_utterance_ids=cites,
                status=status,
            )
            return
        node.source_utterance_ids = list(dict.fromkeys(node.source_utterance_ids + cites))
        if status == "confirmed":
            node.status = status

    def edge(
        self,
        kind: EdgeKind,
        source: str,
        target: str,
        cites: Sequence[Evidence],
        origin: Literal["candidate", "clinician"] | None = None,
    ) -> None:
        confirmed = origin != "candidate" and all(e.verification == "confirmed" for e in cites)
        id = f"{kind}:{source}>{target}"
        self.edges[id] = GraphEdge(
            id=id,
            source=source,
            target=target,
            kind=kind,
            source_utterance_ids=[e.utterance_id for e in cites],
            origin=origin or ("evidence" if confirmed else "candidate"),
            status="confirmed" if confirmed else "candidate",
            revision=max(e.revision for e in cites),
        )


def build_graph(
    evidence: Iterable[Evidence],
    related: Iterable[tuple[str, str]] = (),
    observations: Iterable[Observation] = (),
) -> Graph:
    """`related` pairs a current utterance with one retrieved for it."""
    g = _Builder()
    first_of: dict[str, Evidence] = {}
    for e in sorted(evidence, key=lambda e: (e.occurred_at, e.utterance_id)):
        g.evidence[e.utterance_id] = e
        first_of.setdefault(e.session_id, e)
        session, line = f"session:{e.session_id}", f"utterance:{e.utterance_id}"
        cites = [e.utterance_id]
        status: Status = "confirmed" if e.verification == "confirmed" else "candidate"
        g.node(session, "session", e.session_label, cites, status, e.session_id, e.occurred_at)
        g.node(line, "utterance", e.text, cites, status, e.session_id, e.occurred_at)
        g.edge("mentioned_in", line, session, [e])
        if e.topic:
            topic = f"topic:{_slug(e.topic)}"
            g.node(topic, "topic", e.topic, cites, status)
            g.edge("has_topic", line, topic, [e])
        for item in filter(shown, e.items):
            node_kind, edge_kind = _KINDS[item.kind]
            node = f"{item.kind}:{e.utterance_id}:{_slug(item.value)}"
            g.node(node, node_kind, item.value, cites, status, e.session_id, e.occurred_at)
            g.edge(edge_kind, line, node, [e])
    sessions = list(first_of.values())
    for earlier, later in zip(sessions, sessions[1:], strict=False):
        source, target = f"session:{earlier.session_id}", f"session:{later.session_id}"
        g.edge("chronologically_precedes", source, target, [earlier, later])
    for current, past in related:
        if current in g.evidence and past in g.evidence:
            # The match is the tool's suggestion even when both lines are approved.
            g.edge(
                "related_topic",
                f"utterance:{current}",
                f"utterance:{past}",
                [g.evidence[current], g.evidence[past]],
                origin="candidate",
            )
    for note in observations:
        about = g.evidence.get(note.utterance_id or "")
        if note.utterance_id and about is None:
            continue
        node = f"observation:{note.id}"
        cites = [about.utterance_id] if about else []
        g.node(
            node,
            "clinician_observation",
            note.body,
            cites,
            "confirmed",
            note.session_id,
            note.created_at,
        )
        if about:
            g.edge("mentioned_in", node, f"utterance:{cites[0]}", [about], origin="clinician")
    return Graph(nodes=list(g.nodes.values()), edges=list(g.edges.values()), evidence=g.evidence)
