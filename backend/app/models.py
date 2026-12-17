from __future__ import annotations

from datetime import datetime
from enum import Enum
import os
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field


def default_gemini_model() -> str:
    return os.environ.get("GEMINI_MODEL", "gemini-3.5-flash-lite")


class SeverityLevel(str, Enum):
    LOW = "LOW"
    MEDIUM = "MEDIUM"
    HIGH = "HIGH"
    CRITICAL_AOG = "CRITICAL_AOG"


class ExecutionMode(str, Enum):
    AUTONOMOUS = "AUTONOMOUS"
    HITL_APPROVAL = "HITL_APPROVAL"


class IncidentStatus(str, Enum):
    DETECTED = "DETECTED"
    ANALYZING = "ANALYZING"
    AWAITING_APPROVAL = "AWAITING_APPROVAL"
    MITIGATING = "MITIGATING"
    VERIFIED_MITIGATED = "VERIFIED_MITIGATED"
    FAILED = "FAILED"


class ChannelStepStatus(str, Enum):
    IDLE = "IDLE"
    QUEUED = "QUEUED"
    EXECUTING = "EXECUTING"
    COMPLETED = "COMPLETED"
    BLOCKED = "BLOCKED"
    AWAITING_APPROVAL = "AWAITING_APPROVAL"


class GraphNode(BaseModel):
    id: str
    uri: str
    label: str
    node_type: str  # Aircraft, SparePart, PartLot, Certificate, Supplier, Station, FlightSchedule, WorkOrder, Channel, ErrorIncident
    status: str = "NOMINAL"
    severity: Optional[str] = None
    in_blast_radius: bool = False
    is_root_cause: bool = False
    properties: Dict[str, Any] = Field(default_factory=dict)


class GraphEdge(BaseModel):
    id: str
    source: str
    target: str
    predicate: str
    label: str
    in_blast_radius: bool = False
    propagating: bool = False


class ShaclViolation(BaseModel):
    shape_name: str
    focus_node: str
    focus_label: str
    severity: str
    message: str


class OntologySnapshot(BaseModel):
    triple_count: int
    conforms: bool
    violations: List[ShaclViolation]
    nodes: List[GraphNode]
    edges: List[GraphEdge]
    channels: List[Dict[str, Any]]
    active_incident: Optional["IncidentRecord"] = None
    incidents_history: List["IncidentRecord"] = Field(default_factory=list)
    last_updated: str


class ChannelActionPlan(BaseModel):
    action_id: str
    channel_id: str
    channel_code: str
    channel_name: str
    target_system: str
    action_title: str
    action_summary: str
    priority: int = 1
    requires_approval: bool = False
    status: ChannelStepStatus = ChannelStepStatus.QUEUED
    before_state: str = ""
    after_state: str = ""
    payload: Dict[str, Any] = Field(default_factory=dict)
    executed_at: Optional[str] = None
    latency_ms: Optional[int] = None


class AgentStepTrace(BaseModel):
    id: str
    timestamp: str
    agent_name: str  # OntoDetect, BlastRadius, MitigationArchitect, ChannelVerifier, Copilot
    phase: str
    event_type: str  # thought, tool_call, tool_result, status, decision, warning, verified
    title: str
    detail: str
    tool_name: Optional[str] = None
    tool_args: Optional[Dict[str, Any]] = None
    tool_result: Optional[Any] = None
    duration_ms: Optional[int] = None


class BlastRadiusReport(BaseModel):
    root_part_id: str
    root_part_serial: str
    lot_id: Optional[str] = None
    sibling_parts: List[Dict[str, Any]] = Field(default_factory=list)
    affected_aircraft: List[Dict[str, Any]] = Field(default_factory=list)
    affected_flights: List[Dict[str, Any]] = Field(default_factory=list)
    affected_work_orders: List[Dict[str, Any]] = Field(default_factory=list)
    affected_stations: List[Dict[str, Any]] = Field(default_factory=list)
    alternate_spares: List[Dict[str, Any]] = Field(default_factory=list)
    impacted_channel_ids: List[str] = Field(default_factory=list)
    estimated_aog_exposure_usd_hr: int = 0
    total_passengers_exposed: int = 0
    blast_node_ids: List[str] = Field(default_factory=list)
    blast_edge_ids: List[str] = Field(default_factory=list)


class IncidentRecord(BaseModel):
    incident_id: str
    title: str
    source_input: str
    error_category: str
    severity: SeverityLevel
    status: IncidentStatus
    mode: ExecutionMode
    model_used: str
    created_at: str
    updated_at: str
    root_part_id: Optional[str] = None
    root_cause_summary: str = ""
    shacl_violations_before: List[ShaclViolation] = Field(default_factory=list)
    shacl_violations_after: List[ShaclViolation] = Field(default_factory=list)
    blast_radius: Optional[BlastRadiusReport] = None
    channel_actions: List[ChannelActionPlan] = Field(default_factory=list)
    agent_traces: List[AgentStepTrace] = Field(default_factory=list)
    final_verification_summary: str = ""


class ScenarioTriggerRequest(BaseModel):
    scenario_id: Optional[str] = None
    natural_language_report: Optional[str] = None
    part_id: Optional[str] = None
    error_type: Optional[str] = None
    mode: ExecutionMode = ExecutionMode.AUTONOMOUS
    model: str = Field(default_factory=default_gemini_model)
    api_key_override: Optional[str] = None
    base_url_override: Optional[str] = None


class ApprovalDecisionRequest(BaseModel):
    incident_id: str
    approved: bool
    engineer_note: Optional[str] = None
    modified_actions: Optional[List[str]] = None
    model: str = Field(default_factory=default_gemini_model)
    api_key_override: Optional[str] = None
    base_url_override: Optional[str] = None


class SparqlQueryRequest(BaseModel):
    query: str


class NaturalLanguageSparqlRequest(BaseModel):
    question: str
    model: str = Field(default_factory=default_gemini_model)
    api_key_override: Optional[str] = None
    base_url_override: Optional[str] = None


class CopilotChatRequest(BaseModel):
    message: str
    history: List[Dict[str, str]] = Field(default_factory=list)
    model: str = Field(default_factory=default_gemini_model)
    api_key_override: Optional[str] = None
    base_url_override: Optional[str] = None


OntologySnapshot.model_rebuild()
