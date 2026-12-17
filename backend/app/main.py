from __future__ import annotations

import asyncio
import os
from contextlib import asynccontextmanager
from typing import Any, Dict, List, Set

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware

from .agent_orchestrator import AgenticOrchestrator
from .models import (
    ApprovalDecisionRequest,
    CopilotChatRequest,
    IncidentStatus,
    NaturalLanguageSparqlRequest,
    ScenarioTriggerRequest,
    SparqlQueryRequest,
    default_gemini_model,
)
from .ontology_engine import OntologyEngine, SHACL_TTL
from .scenarios import PRESET_SCENARIOS

load_dotenv()


class ConnectionManager:
    def __init__(self) -> None:
        self.active: Set[WebSocket] = set()

    async def connect(self, ws: WebSocket) -> None:
        await ws.accept()
        self.active.add(ws)

    def disconnect(self, ws: WebSocket) -> None:
        self.active.discard(ws)

    async def broadcast(self, message: Dict[str, Any]) -> None:
        dead: List[WebSocket] = []
        for ws in list(self.active):
            try:
                await ws.send_json(message)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.active.discard(ws)


ws_manager = ConnectionManager()
ontology_engine = OntologyEngine()
orchestrator = AgenticOrchestrator(ontology_engine, ws_manager.broadcast)


@asynccontextmanager
async def lifespan(app: FastAPI):
    orchestrator.set_event_loop(asyncio.get_running_loop())
    yield


app = FastAPI(
    title="AERO-ONTIX // Sentinel API",
    description="Ontology-driven agentic flight spare-part error detection and multi-channel mitigation engine.",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

PRESET_SPARQL_QUERIES = [
    {
        "id": "fleet_parts",
        "title": "Installed Flight Parts & Active Schedules",
        "query": """PREFIX aero: <http://aero-ontix.io/ontology#>
SELECT ?tail ?model ?airworthiness ?serial ?partName ?status ?flight ?route ?aogCostUsdHr
WHERE {
  ?part a aero:SparePart ;
        aero:serialNumber ?serial ;
        aero:partName ?partName ;
        aero:partStatus ?status ;
        aero:installedOn ?ac .
  ?ac aero:tailNumber ?tail ;
      aero:aircraftModel ?model ;
      aero:airworthinessStatus ?airworthiness .
  OPTIONAL {
    ?ac aero:hasActiveFlight ?flt .
    ?flt aero:flightNumber ?flight ;
         aero:route ?route ;
         aero:aogHourlyCostUsd ?aogCostUsdHr .
  }
}
ORDER BY ?tail""",
    },
    {
        "id": "lot_genealogy",
        "title": "Part Lot Genealogy & Supplier Traceability",
        "query": """PREFIX aero: <http://aero-ontix.io/ontology#>
SELECT ?lotCode ?lotStatus ?supplierName ?serial ?partStatus ?tail ?stationCode
WHERE {
  ?part a aero:SparePart ;
        aero:serialNumber ?serial ;
        aero:partStatus ?partStatus ;
        aero:belongsToLot ?lot .
  ?lot aero:lotCode ?lotCode ;
       aero:lotStatus ?lotStatus ;
       aero:suppliedBy ?sup .
  ?sup aero:supplierName ?supplierName .
  OPTIONAL { ?part aero:installedOn ?ac . ?ac aero:tailNumber ?tail . }
  OPTIONAL { ?part aero:storedAt ?stn . ?stn aero:stationCode ?stationCode . }
}
ORDER BY ?lotCode ?serial""",
    },
    {
        "id": "certificates_audit",
        "title": "FAA 8130-3 / EASA Form 1 Certificate Audit",
        "query": """PREFIX aero: <http://aero-ontix.io/ontology#>
SELECT ?serial ?partStatus ?certType ?certNumber ?certValid ?traceabilityVerified
WHERE {
  ?part a aero:SparePart ;
        aero:serialNumber ?serial ;
        aero:partStatus ?partStatus ;
        aero:hasCertificate ?cert .
  ?cert aero:certType ?certType ;
        aero:certNumber ?certNumber ;
        aero:certValid ?certValid ;
        aero:traceabilityVerified ?traceabilityVerified .
}""",
    },
    {
        "id": "channels_status",
        "title": "Six Enterprise Channels & SLA Matrix",
        "query": """PREFIX aero: <http://aero-ontix.io/ontology#>
SELECT ?channelCode ?channelName ?targetSystem ?channelOwner ?slaSeconds ?channelStatus
WHERE {
  ?ch a aero:Channel ;
      aero:channelCode ?channelCode ;
      aero:channelName ?channelName ;
      aero:targetSystem ?targetSystem ;
      aero:channelOwner ?channelOwner ;
      aero:slaSeconds ?slaSeconds ;
      aero:channelStatus ?channelStatus .
}
ORDER BY ?slaSeconds""",
    },
]

AVAILABLE_GEMINI_MODELS = [
    {"id": "gemini-3.5-flash-lite", "label": "Gemini 3.5 Flash-Lite", "tier": "Fast & High-Quota Default"},
    {"id": "gemini-3.1-flash-lite", "label": "Gemini 3.1 Flash-Lite", "tier": "Backup Flash-Lite Quota"},
    {"id": "gemini-2.5-flash", "label": "Gemini 2.5 Flash", "tier": "Standard Agentic Flash"},
    {"id": "gemini-4-hydrogen", "label": "Gemini 4 Hydrogen", "tier": "Flagship Reasoning"},
]

configured_model = default_gemini_model()
if configured_model != AVAILABLE_GEMINI_MODELS[0]["id"]:
    AVAILABLE_GEMINI_MODELS = [
        {"id": configured_model, "label": configured_model, "tier": "Configured default"},
        *[model for model in AVAILABLE_GEMINI_MODELS if model["id"] != configured_model],
    ]


@app.get("/api/health")
async def health():
    has_key = bool(os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY"))
    vertex_configured = (
        os.environ.get("GOOGLE_GENAI_USE_ENTERPRISE", "").lower() == "true"
        and bool(os.environ.get("GOOGLE_CLOUD_PROJECT"))
    )
    snap = ontology_engine.get_snapshot()
    return {
        "status": "ok",
        "gemini_key_configured": has_key or vertex_configured,
        "gemini_provider": "Vertex AI" if vertex_configured and not has_key else "Gemini API",
        "models": AVAILABLE_GEMINI_MODELS,
        "triple_count": snap.triple_count,
        "shacl_conforms": snap.conforms,
        "violation_count": len(snap.violations),
    }


@app.get("/api/snapshot")
async def get_snapshot():
    return ontology_engine.get_snapshot()


@app.get("/api/scenarios")
async def get_scenarios():
    return {
        "scenarios": PRESET_SCENARIOS,
        "preset_sparql": PRESET_SPARQL_QUERIES,
        "models": AVAILABLE_GEMINI_MODELS,
    }


@app.post("/api/ontology/reset")
async def reset_ontology():
    ontology_engine.reset()
    snap = ontology_engine.get_snapshot()
    await ws_manager.broadcast({"type": "snapshot", "snapshot": snap.model_dump()})
    return snap


@app.get("/api/ontology/entity/{entity_id}")
async def get_entity(entity_id: str):
    return ontology_engine.get_entity_details(entity_id)


@app.get("/api/ontology/turtle")
async def get_turtle():
    shacl_ttl = SHACL_TTL.read_text(encoding="utf-8")
    return {
        "ontology_turtle": ontology_engine.export_turtle(),
        "shacl_turtle": shacl_ttl,
    }


@app.post("/api/sparql/query")
async def run_sparql(req: SparqlQueryRequest):
    try:
        return ontology_engine.run_sparql(req.query)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"SPARQL execution error: {exc}")


@app.post("/api/sparql/nl")
async def nl_to_sparql(req: NaturalLanguageSparqlRequest):
    try:
        return await asyncio.to_thread(
            orchestrator.compile_nl_to_sparql,
            req.question,
            req.model,
            req.api_key_override,
            req.base_url_override,
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


@app.post("/api/copilot/chat")
async def copilot_chat(req: CopilotChatRequest):
    try:
        return await asyncio.to_thread(
            orchestrator.copilot_chat,
            req.message,
            req.history,
            req.model,
            req.api_key_override,
            req.base_url_override,
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


@app.post("/api/incidents/trigger")
async def trigger_incident(req: ScenarioTriggerRequest):
    ontology_engine.reset()
    snap = ontology_engine.get_snapshot()
    await ws_manager.broadcast({"type": "snapshot", "snapshot": snap.model_dump()})

    asyncio.create_task(
        asyncio.to_thread(
            orchestrator.run_incident_pipeline,
            req.scenario_id,
            req.natural_language_report,
            req.part_id,
            req.error_type,
            req.mode,
            req.model,
            req.api_key_override,
            req.base_url_override,
        )
    )
    return {"status": "started", "mode": req.mode.value, "model": req.model}


@app.post("/api/incidents/approve")
async def approve_incident(req: ApprovalDecisionRequest):
    inc = ontology_engine.active_incident
    if not inc or inc.incident_id != req.incident_id:
        raise HTTPException(status_code=404, detail="Active incident not found.")
    if inc.status != IncidentStatus.AWAITING_APPROVAL:
        raise HTTPException(status_code=400, detail=f"Incident is in state {inc.status}, not AWAITING_APPROVAL.")

    if not req.approved:
        inc.status = IncidentStatus.FAILED
        inc.final_verification_summary = f"Dispatch aborted by human engineer: {req.engineer_note or 'Rejected at HITL gate.'}"
        snap = ontology_engine.get_snapshot()
        await ws_manager.broadcast({"type": "incident_completed", "incident": inc.model_dump()})
        await ws_manager.broadcast({"type": "snapshot", "snapshot": snap.model_dump()})
        return {"status": "rejected", "incident": inc}

    asyncio.create_task(
        asyncio.to_thread(
            orchestrator.execute_mitigation_and_verify,
            inc,
            req.model,
            req.api_key_override,
            req.base_url_override,
            None,
            None,
            req.engineer_note or "Approved by MCC Lead Engineer via HITL Gate.",
        )
    )
    return {"status": "approved_executing", "incident_id": inc.incident_id}


@app.websocket("/ws/events")
async def websocket_endpoint(ws: WebSocket):
    await ws_manager.connect(ws)
    try:
        snap = ontology_engine.get_snapshot()
        await ws.send_json({"type": "snapshot", "snapshot": snap.model_dump()})
        while True:
            await ws.receive_text()
    except WebSocketDisconnect:
        ws_manager.disconnect(ws)
    except Exception:
        ws_manager.disconnect(ws)
