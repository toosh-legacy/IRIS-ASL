from typing import Any

from fastapi import APIRouter, Depends

from app.access import session_for
from app.db import pool
from app.errors import ApiException, not_found
from app.live import registry
from app.models.contracts import (
    Annotation,
    AnnotationBody,
    AnnotationList,
    AnnotationPatch,
    GraphEvent,
)
from app.security import AuthUser, CurrentUser, command_limit, new_id
from app.services.retention import audit

COLUMNS = (
    "a.id, a.session_id, a.utterance_id, a.kind, a.body, a.status, u.display_name AS author_name,"
    " a.created_at, a.updated_at"
)
SELECT = f"SELECT {COLUMNS} FROM annotations a JOIN users u ON u.id = a.author_id"  # noqa: S608
EDIT = (
    "WITH a AS (UPDATE annotations SET body = $2, updated_at = now()"  # noqa: S608
    " WHERE id = $1 AND status = 'active' RETURNING *)"
    f" SELECT {COLUMNS} FROM a JOIN users u ON u.id = a.author_id"
)

router = APIRouter()
command = Depends(command_limit)


def _notify(session_id: str) -> None:
    live = registry.get(session_id)
    if live:
        live.broadcast(GraphEvent())


async def _own(user: AuthUser, annotation_id: str) -> Any:
    row = await pool().fetchrow(
        "SELECT id, session_id, status FROM annotations WHERE id = $1 AND author_id = $2",
        annotation_id,
        user.id,
    )
    if row is None:
        raise not_found()
    await session_for(user, row["session_id"], "therapist")
    return row


@router.get("/sessions/{session_id}/annotations")
async def list_annotations(session_id: str, user: CurrentUser) -> AnnotationList:
    await session_for(user, session_id, "therapist")
    rows = await pool().fetch(
        f"{SELECT} WHERE a.session_id = $1 ORDER BY a.created_at, a.id", session_id
    )
    return AnnotationList(annotations=[Annotation(**dict(r)) for r in rows])


@router.post("/sessions/{session_id}/annotations", dependencies=[command])
async def add_annotation(session_id: str, body: AnnotationBody, user: CurrentUser) -> Annotation:
    await session_for(user, session_id, "therapist")
    live = await registry.open(session_id)
    # The lock orders this against a purge, which must see every note about the line.
    async with live.lock:
        if body.utterance_id is not None:
            line = live.transcripts.get(body.utterance_id)
            if line is None or line.state == "retracted":
                raise ApiException(422, "unknown_utterance", "That line is no longer available.")
        annotation_id = new_id("ann")
        async with pool().acquire() as conn, conn.transaction():
            await conn.execute(
                "INSERT INTO annotations (id, session_id, author_id, utterance_id, kind, body)"
                " VALUES ($1, $2, $3, $4, $5, $6)",
                annotation_id,
                session_id,
                user.id,
                body.utterance_id,
                body.kind,
                body.body,
            )
            await audit(conn, user.org_id, user.id, "annotation.created", annotation_id)
            row = await conn.fetchrow(f"{SELECT} WHERE a.id = $1", annotation_id)
    _notify(session_id)
    return Annotation(**dict(row))


@router.patch("/annotations/{annotation_id}", dependencies=[command])
async def edit_annotation(
    annotation_id: str, body: AnnotationPatch, user: CurrentUser
) -> Annotation:
    owned = await _own(user, annotation_id)
    # One statement: the note may be deleted by another request at any moment.
    row = await pool().fetchrow(
        EDIT,
        annotation_id,
        body.body,
    )
    if row is None:
        await _own(user, annotation_id)  # 404 if it is gone rather than withdrawn
        raise ApiException(409, "source_withdrawn", "The line this note was about was withdrawn.")
    _notify(owned["session_id"])
    return Annotation(**dict(row))


@router.delete("/annotations/{annotation_id}", status_code=204, dependencies=[command])
async def delete_annotation(annotation_id: str, user: CurrentUser) -> None:
    owned = await _own(user, annotation_id)
    await pool().execute("DELETE FROM annotations WHERE id = $1", annotation_id)
    await audit(pool(), user.org_id, user.id, "annotation.deleted", annotation_id)
    _notify(owned["session_id"])
