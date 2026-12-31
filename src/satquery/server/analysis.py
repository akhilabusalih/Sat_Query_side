"""Manual, area-bound NDVI approvals for the single-worker local API."""
import json
import logging
from contextlib import contextmanager
from pathlib import Path
from uuid import UUID, uuid4

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field

from . import history as h
from .geography import Boundary
from .status import ROOT
from ..historical import (
    ANNUAL_CAPABILITY, DEFAULT_RESOLUTION_METRES, EARTH_SEARCH_URL, HISTORICAL_COLLECTION,
    HistoricalValidationError, build_request, confirm_aoi,
)
from ..workflows import resolve

router = APIRouter(prefix="/api/chats/{chat}/analyses")
OUTPUT = ROOT / "outputs" / "geolens" / "analyses"
CACHE = ROOT / "data" / "cache" / "geolens-historical"


class Proposal(BaseModel):
    model_config = ConfigDict(extra="forbid")
    source_run: UUID | None = None
    area_version: int = Field(strict=True, gt=0)
    start_year: int = Field(strict=True)
    end_year: int = Field(strict=True)


class Decision(BaseModel):
    model_config = ConfigDict(extra="forbid")
    approve: bool = Field(strict=True)


def _snapshot(boundary, start, end):
    area = Boundary.model_validate(boundary)
    if area.shape != "Rectangle":
        raise HTTPException(422, "NDVI currently requires a confirmed rectangle. Polygons stay unchanged.")
    lat, lon = zip(*area.points)
    bounds = (min(lon), min(lat), max(lon), max(lat))
    try:
        request = build_request(confirm_aoi(bounds), start, end)
    except HistoricalValidationError as exc:
        raise HTTPException(422, str(exc)) from exc
    if request.aoi.bounds != bounds:
        raise HTTPException(422, "Redraw this rectangle with at most eight decimal places.")
    workflow = resolve(ANNUAL_CAPABILITY)
    return request, {
        "schema": 1, "capability": workflow.name, "version": workflow.version,
        "provider": EARTH_SEARCH_URL, "collection": HISTORICAL_COLLECTION,
        "resolution_m": DEFAULT_RESOLUTION_METRES, "request": request.record(),
    }


@contextmanager
def _edit(actor, chat, plan=None):
    # A rejected operation must roll back without losing its audit event.
    try:
        with h.engine().begin() as db:
            if h.owned(db, actor, chat)["archived"]:
                raise HTTPException(409, "Restore the chat before changing analyses.")
            yield db
    except HTTPException as error:
        if error.status_code in (409, 422):
            with h.engine().begin() as db:
                h.event(db, actor, chat, None, "analysis_blocked",
                        plan=str(plan) if plan else None, reason=error.detail)
        raise


@router.post("", status_code=201)
def propose(chat: UUID, data: Proposal, actor=Depends(h.local_actor)):
    with _edit(actor, chat) as db:
        area = h._map_state(db, chat)
        if not area["area"] or area["version"] != data.area_version:
            raise HTTPException(409, "Review the current confirmed area before planning.")
        if data.source_run:
            if not h.execute(db, """SELECT 1 FROM runs WHERE chat=:chat AND id=:source
                    AND status='complete' AND ndvi IS NOT NULL""",
                    chat=chat, source=data.source_run).first():
                raise HTTPException(404, "Unknown analysis request.")
            if h.execute(db, """SELECT 1 FROM analysis_plans p
                    LEFT JOIN analysis_decisions d ON d.plan=p.id
                    LEFT JOIN analysis_results r ON r.run_id=d.run_id
                    WHERE p.source_run=:source AND ((p.area_id=:area AND d.plan IS NULL)
                    OR (d.run_id IS NOT NULL AND r.run_id IS NULL))""",
                    source=data.source_run, area=area["areaId"]).first():
                raise HTTPException(409, "Review the existing plan first.")
        _, snapshot = _snapshot(area["area"], data.start_year, data.end_year)
        plan = h.execute(db, """INSERT INTO analysis_plans(area_id,actor,snapshot,source_run)
            VALUES (:area,:actor,CAST(:snapshot AS jsonb),:source) RETURNING id""",
            area=area["areaId"], actor=actor, source=data.source_run, snapshot=json.dumps(snapshot, allow_nan=False)).scalar_one()
        h.event(db, actor, chat, data.source_run, "analysis_proposed", plan=str(plan),
                area_id=str(area["areaId"]), version=area["version"])
        return {"id": plan, "area_version": area["version"], "snapshot": snapshot}


# The referenced area row, proposal and decision are all immutable. The current
# map is only consulted to determine whether a pending plan can still run.
_RECORDS = """
    SELECT p.id,p.source_run,p.area_id,p.snapshot,p.created,p.actor,a.chat,a.version AS area_version,
           a.boundary,d.decision,d.decided,d.run_id,r.status,r.finished,r.details
    FROM analysis_plans p JOIN study_areas a ON a.id=p.area_id
    LEFT JOIN analysis_decisions d ON d.plan=p.id
    LEFT JOIN analysis_results r ON r.run_id=d.run_id
"""


@router.get("")
def records(chat: UUID, source_run: UUID | None = None, offset: int = Query(0, ge=0), actor=Depends(h.local_actor)):
    with h.engine().begin() as db:
        h.owned(db, actor, chat)
        current = h._map_state(db, chat)
        rows = h.execute(db, _RECORDS + """
            WHERE a.chat=:chat AND (CAST(:source AS uuid) IS NULL OR p.source_run=:source) ORDER BY p.created DESC,p.id LIMIT 25 OFFSET :offset""",
            chat=chat, source=source_run, offset=offset).mappings()
        items = []
        for record in rows:
            item = dict(record)
            if not item["status"]:
                if item["decision"]:
                    item["status"] = "running" if item["run_id"] else "declined"
                else:
                    item["status"] = "pending" if item["area_id"] == current["areaId"] else "stale"
            items.append(item)
        return items


@router.post("/{plan}/decision")
def decide(chat: UUID, plan: UUID, data: Decision, tasks: BackgroundTasks,
           actor=Depends(h.local_actor)):
    with _edit(actor, chat, plan) as db:
        row = h.execute(db, _RECORDS + " WHERE a.chat=:chat AND p.id=:plan",
                        chat=chat, plan=plan).mappings().first()
        if not row:
            raise HTTPException(404, "Unknown analysis plan.")
        if row["decision"]:
            raise HTTPException(409, "This plan already has a decision.")
        run = None
        if data.approve:
            if h._map_state(db, chat)["areaId"] != row["area_id"]:
                raise HTTPException(409, "The study area changed. Create a new plan.")
            saved = row["snapshot"]
            args = saved["request"]
            request, check = _snapshot(row["boundary"], args["start_year"], args["end_year"])
            if saved != check:
                raise HTTPException(409, "Workflow or settings changed. Review a new plan.")
            # Serialize admission across chats. Release the transaction before any I/O.
            h.execute(db, "SELECT pg_advisory_xact_lock(418731, 3)")
            if h.execute(db, """SELECT 1 FROM analysis_decisions d
                    LEFT JOIN analysis_results r ON r.run_id=d.run_id
                    WHERE d.run_id IS NOT NULL AND r.run_id IS NULL LIMIT 1""").first():
                raise HTTPException(409, "Another analysis is running. Try again after it finishes.")
            run = uuid4()
        decision = "approved" if run else "declined"
        h.execute(db, """INSERT INTO analysis_decisions(plan,actor,decision,run_id)
            VALUES (:plan,:actor,:decision,:run)""", plan=plan, actor=actor, decision=decision, run=run)
        h.event(db, actor, chat, None, "analysis_" + decision, plan=str(plan),
                area_id=str(row["area_id"]), analysis_run=str(run) if run else None)
    if run:
        tasks.add_task(_execute, actor, chat, plan, run, request, saved,
                       row["area_id"], row["area_version"])
    return {"decision": decision, "run_id": run}


def _finish(db, actor, chat, plan, run, status, details):
    inserted = h.execute(db, """INSERT INTO analysis_results(run_id,status,details)
        VALUES (:run,:status,CAST(:details AS jsonb)) ON CONFLICT (run_id) DO NOTHING""",
        run=run, status=status, details=json.dumps(details, allow_nan=False))
    if inserted.rowcount:
        h.event(db, actor, chat, None, "analysis_" + status,
                plan=str(plan), analysis_run=str(run), result=details.get("result"))


def _execute(actor, chat, plan, run, request, snapshot, area_id, version):
    try:
        workflow = resolve(snapshot["capability"])
        if workflow.version != snapshot["version"]:
            raise ValueError("Workflow version changed")
        directory = OUTPUT / str(run)
        directory.mkdir(parents=True, exist_ok=False)
        with (directory / "snapshot.json").open("x", encoding="utf8") as file:
            json.dump({"chat": str(chat), "plan": str(plan), "run_id": str(run),
                       "area_id": str(area_id), "area_version": version, "snapshot": snapshot},
                      file, allow_nan=False, indent=2)
        result = workflow.execute(request, snapshot["request"], directory, CACHE)
        if result["request"] != snapshot["request"]:
            raise ValueError("Result inputs differ from approved snapshot")
        details = {
            "result": result["status"], "outcome": result["outcome"],
            "available_years": result["available_years"], "missing_years": result["missing_years"],
            "observations": [{"year": item["year"], "date": item.get("acquisition_date"),
                              "item_id": item.get("item_id"), "coverage": item.get("valid_coverage")}
                             for item in result["annual_observations"]],
            "record": str(Path(result["outputs"]["execution_record"])
                          .relative_to(OUTPUT / str(run))),
        }
        json.dumps(details, allow_nan=False)
        status = "completed"
    except Exception as exc:
        logging.error("Analysis %s failed (%s)", run, type(exc).__name__)
        status, details = "failed", {"error": type(exc).__name__}
    with h.engine().begin() as db:
        _finish(db, actor, chat, plan, run, status, details)


def recover():
    """Single API worker startup. Never resubmit an interrupted download."""
    with h.engine().begin() as db:
        for row in h.execute(db, _RECORDS + """
                WHERE d.run_id IS NOT NULL AND r.run_id IS NULL""").mappings():
            _finish(db, row["actor"], row["chat"], row["id"], row["run_id"], "interrupted", {})
