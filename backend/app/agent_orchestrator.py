from __future__ import annotations

import asyncio
import json
import os
import re
import time
import uuid
from datetime import datetime, timezone
from typing import Any, Awaitable, Callable, Dict, List, Optional

from google import genai
from google.genai import types
from openai import OpenAI

from .models import (
    AgentStepTrace,
    BlastRadiusReport,
    ChannelActionPlan,
    ChannelStepStatus,
    ExecutionMode,
    IncidentRecord,
    IncidentStatus,
    SeverityLevel,
)
from .ontology_engine import OntologyEngine
from .scenarios import PRESET_SCENARIOS

GEMINI_ROTATION_ORDER = (
    "gemini-3.5-flash-lite",
    "gemini-3.1-flash-lite",
    "gemini-2.5-flash",
    "gemini-4-hydrogen",
)


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _extract_json_block(text: str) -> Any:
    text = text.strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text)
        text = re.sub(r"\s*```$", "", text)
    return json.loads(text)


def _schema_to_dict(schema: Optional[types.Schema]) -> Dict[str, Any]:
    if schema is None:
        return {"type": "object", "properties": {}}
    out: Dict[str, Any] = {}
    if getattr(schema, "type", None) is not None:
        out["type"] = str(schema.type.value if hasattr(schema.type, "value") else schema.type).lower()
    if getattr(schema, "description", None):
        out["description"] = schema.description
    if getattr(schema, "properties", None):
        out["properties"] = {k: _schema_to_dict(v) for k, v in schema.properties.items()}
    elif out.get("type") == "object":
        out["properties"] = {}
    if getattr(schema, "required", None):
        out["required"] = list(schema.required)
    return out


class AgenticOrchestrator:
    """Multi-provider Cloud LLM (Gemini / OpenAI-compatible) + RDF/SHACL orchestration pipeline."""

    def __init__(
        self,
        ontology: OntologyEngine,
        broadcast_fn: Callable[[Dict[str, Any]], Awaitable[None]],
    ) -> None:
        self.ontology = ontology
        self.broadcast_fn = broadcast_fn
        self._loop: Optional[asyncio.AbstractEventLoop] = None

    def set_event_loop(self, loop: asyncio.AbstractEventLoop) -> None:
        self._loop = loop

    def _emit_sync(self, event_type: str, data: Dict[str, Any]) -> None:
        if self._loop is None:
            return
        payload = {"type": event_type, "timestamp": _utc_now(), **data}
        fut = asyncio.run_coroutine_threadsafe(self.broadcast_fn(payload), self._loop)
        try:
            fut.result(timeout=2.0)
        except Exception:
            pass

    @staticmethod
    def _is_openai_compat(api_key_override: Optional[str], base_url_override: Optional[str], model: str) -> bool:
        if (base_url_override or "").strip():
            return True
        key = (api_key_override or "").strip()
        if key.startswith(("sk-", "gsk_", "or-")):
            return True
        if not model.startswith("gemini") and not model.startswith("gemma"):
            return True
        return False

    def _get_gemini_client(self, api_key_override: Optional[str] = None) -> genai.Client:
        key = (
            (api_key_override or "").strip()
            or os.environ.get("GEMINI_API_KEY", "").strip()
            or os.environ.get("GOOGLE_API_KEY", "").strip()
        )
        if key:
            return genai.Client(enterprise=False, api_key=key, http_options=types.HttpOptions(timeout=45000))
        if os.environ.get("GOOGLE_GENAI_USE_ENTERPRISE", "").lower() == "true":
            return genai.Client(
                enterprise=True,
                project=os.environ.get("GOOGLE_CLOUD_PROJECT"),
                location=os.environ.get("GOOGLE_CLOUD_LOCATION", "global"),
                http_options=types.HttpOptions(timeout=45000),
            )
        raise RuntimeError(
            "No Cloud API key configured. Enter a Gemini, Groq, OpenRouter, or OpenAI key in API Settings."
        )

    def _get_openai_client(
        self,
        api_key_override: Optional[str] = None,
        base_url_override: Optional[str] = None,
    ) -> OpenAI:
        key = (
            (api_key_override or "").strip()
            or os.environ.get("OPENAI_API_KEY", "").strip()
            or os.environ.get("GROQ_API_KEY", "").strip()
            or os.environ.get("OPENROUTER_API_KEY", "").strip()
        )
        if not key:
            raise RuntimeError("No API key provided for custom OpenAI-compatible Cloud API.")
        base_url = (base_url_override or "").strip() or None
        if not base_url and key.startswith("gsk_"):
            base_url = "https://api.groq.com/openai/v1"
        elif not base_url and key.startswith("sk-or-"):
            base_url = "https://openrouter.ai/api/v1"
        return OpenAI(api_key=key, base_url=base_url, timeout=45.0)

    def _call_gemini_resilient(
        self,
        client: genai.Client,
        model: str,
        contents: Any,
        config: types.GenerateContentConfig,
        incident: Optional[IncidentRecord] = None,
        agent_name: str = "Orchestrator",
        phase: str = "LLM",
    ) -> Any:
        candidates = [model]
        for fb in GEMINI_ROTATION_ORDER:
            if fb not in candidates:
                candidates.append(fb)
        last_exc: Optional[Exception] = None
        for idx, m in enumerate(candidates):
            try:
                return client.models.generate_content(model=m, contents=contents, config=config)
            except Exception as exc:
                last_exc = exc
                if idx < len(candidates) - 1:
                    if incident is not None:
                        self._record_trace(
                            incident,
                            agent_name,
                            phase,
                            "warning",
                            f"Rotating from {m} to {candidates[idx + 1]}",
                            str(exc)[:220],
                        )
                    continue
        if last_exc:
            raise last_exc

    def _record_trace(
        self,
        incident: IncidentRecord,
        agent_name: str,
        phase: str,
        event_type: str,
        title: str,
        detail: str,
        tool_name: Optional[str] = None,
        tool_args: Optional[Dict[str, Any]] = None,
        tool_result: Optional[Any] = None,
        duration_ms: Optional[int] = None,
    ) -> AgentStepTrace:
        trace = AgentStepTrace(
            id=f"tr_{uuid.uuid4().hex[:8]}",
            timestamp=_utc_now(),
            agent_name=agent_name,
            phase=phase,
            event_type=event_type,
            title=title,
            detail=detail,
            tool_name=tool_name,
            tool_args=tool_args,
            tool_result=tool_result,
            duration_ms=duration_ms,
        )
        incident.agent_traces.append(trace)
        incident.updated_at = _utc_now()
        self._emit_sync(
            "agent_trace",
            {"incident_id": incident.incident_id, "trace": trace.model_dump()},
        )
        return trace

    def _emit_snapshot(self) -> None:
        snap = self.ontology.get_snapshot()
        self._emit_sync("snapshot", {"snapshot": snap.model_dump()})

    def _run_tool_loop_openai(
        self,
        oai_client: OpenAI,
        model: str,
        incident: IncidentRecord,
        agent_name: str,
        phase: str,
        system_instruction: str,
        user_prompt: str,
        tool_map: Dict[str, Callable[..., Any]],
        tool_declarations: List[types.FunctionDeclaration],
        max_turns: int = 6,
    ) -> str:
        oai_tools = [
            {
                "type": "function",
                "function": {
                    "name": td.name,
                    "description": td.description or "",
                    "parameters": _schema_to_dict(td.parameters),
                },
            }
            for td in tool_declarations
        ]
        messages: List[Dict[str, Any]] = [
            {"role": "system", "content": system_instruction},
            {"role": "user", "content": user_prompt},
        ]

        for turn in range(max_turns):
            t0 = time.perf_counter()
            resp = oai_client.chat.completions.create(
                model=model,
                messages=messages,
                tools=oai_tools,
                temperature=0.15,
            )
            llm_ms = round((time.perf_counter() - t0) * 1000)
            msg = resp.choices[0].message

            if msg.content and msg.tool_calls:
                self._record_trace(
                    incident,
                    agent_name,
                    phase,
                    "thought",
                    f"{agent_name} reasoning step {turn + 1}",
                    msg.content.strip(),
                    duration_ms=llm_ms,
                )

            if not msg.tool_calls:
                final_txt = (msg.content or "").strip()
                if final_txt:
                    self._record_trace(
                        incident,
                        agent_name,
                        phase,
                        "decision",
                        f"{agent_name} completed analysis",
                        final_txt,
                        duration_ms=llm_ms,
                    )
                return final_txt

            messages.append(
                {
                    "role": "assistant",
                    "content": msg.content,
                    "tool_calls": [
                        {
                            "id": tc.id,
                            "type": "function",
                            "function": {
                                "name": tc.function.name,
                                "arguments": tc.function.arguments,
                            },
                        }
                        for tc in msg.tool_calls
                    ],
                }
            )

            for tc in msg.tool_calls:
                fname = tc.function.name
                try:
                    fargs = json.loads(tc.function.arguments or "{}")
                except Exception:
                    fargs = {}
                self._record_trace(
                    incident,
                    agent_name,
                    phase,
                    "tool_call",
                    f"Calling {fname}",
                    f"Running {fname} against the live system graph.",
                    tool_name=fname,
                    tool_args=fargs,
                )
                fn = tool_map.get(fname)
                t_tool = time.perf_counter()
                try:
                    result = fn(**fargs) if fn else {"error": f"Unknown tool '{fname}'"}
                except Exception as exc:
                    result = {"error": str(exc)}
                tool_ms = round((time.perf_counter() - t_tool) * 1000)

                self._record_trace(
                    incident,
                    agent_name,
                    phase,
                    "tool_result",
                    f"Result from {fname}",
                    self._summarize_tool_result(fname, result),
                    tool_name=fname,
                    tool_result=result,
                    duration_ms=tool_ms,
                )
                self._emit_snapshot()

                messages.append(
                    {
                        "role": "tool",
                        "tool_call_id": tc.id,
                        "content": json.dumps(result),
                    }
                )

        return "Tool loop completed."

    def _run_tool_loop(
        self,
        model: str,
        incident: IncidentRecord,
        agent_name: str,
        phase: str,
        system_instruction: str,
        user_prompt: str,
        tool_map: Dict[str, Callable[..., Any]],
        tool_declarations: List[types.FunctionDeclaration],
        api_key_override: Optional[str] = None,
        base_url_override: Optional[str] = None,
        max_turns: int = 6,
    ) -> str:
        if self._is_openai_compat(api_key_override, base_url_override, model):
            oai = self._get_openai_client(api_key_override, base_url_override)
            return self._run_tool_loop_openai(
                oai_client=oai,
                model=model,
                incident=incident,
                agent_name=agent_name,
                phase=phase,
                system_instruction=system_instruction,
                user_prompt=user_prompt,
                tool_map=tool_map,
                tool_declarations=tool_declarations,
                max_turns=max_turns,
            )

        client = self._get_gemini_client(api_key_override)
        contents: List[types.Content] = [
            types.Content(role="user", parts=[types.Part.from_text(text=user_prompt)])
        ]
        tools = [types.Tool(function_declarations=tool_declarations)]

        for turn in range(max_turns):
            t0 = time.perf_counter()
            response = self._call_gemini_resilient(
                client=client,
                model=model,
                contents=contents,
                config=types.GenerateContentConfig(
                    system_instruction=system_instruction,
                    tools=tools,
                    temperature=0.15,
                    automatic_function_calling=types.AutomaticFunctionCallingConfig(disable=True),
                ),
                incident=incident,
                agent_name=agent_name,
                phase=phase,
            )
            llm_ms = round((time.perf_counter() - t0) * 1000)

            candidate_content = (
                response.candidates[0].content
                if response.candidates and response.candidates[0].content
                else None
            )
            if candidate_content:
                text_parts = [p.text for p in (candidate_content.parts or []) if getattr(p, "text", None)]
                if text_parts and response.function_calls:
                    self._record_trace(
                        incident,
                        agent_name,
                        phase,
                        "thought",
                        f"{agent_name} reasoning step {turn + 1}",
                        "\n".join(text_parts).strip(),
                        duration_ms=llm_ms,
                    )
                contents.append(candidate_content)

            if not response.function_calls:
                final_txt = (response.text or "").strip()
                if final_txt:
                    self._record_trace(
                        incident,
                        agent_name,
                        phase,
                        "decision",
                        f"{agent_name} completed analysis",
                        final_txt,
                        duration_ms=llm_ms,
                    )
                return final_txt

            tool_response_parts: List[types.Part] = []
            for fc in response.function_calls:
                fname = fc.name
                fargs = dict(fc.args or {})
                self._record_trace(
                    incident,
                    agent_name,
                    phase,
                    "tool_call",
                    f"Calling {fname}",
                    f"Running {fname} against the live system graph.",
                    tool_name=fname,
                    tool_args=fargs,
                )
                fn = tool_map.get(fname)
                t_tool = time.perf_counter()
                if fn is None:
                    result = {"error": f"Unknown tool '{fname}'"}
                else:
                    try:
                        result = fn(**fargs)
                    except Exception as exc:
                        result = {"error": str(exc)}
                tool_ms = round((time.perf_counter() - t_tool) * 1000)

                self._record_trace(
                    incident,
                    agent_name,
                    phase,
                    "tool_result",
                    f"Result from {fname}",
                    self._summarize_tool_result(fname, result),
                    tool_name=fname,
                    tool_result=result,
                    duration_ms=tool_ms,
                )
                self._emit_snapshot()

                wrapped_result = result if isinstance(result, dict) else {"result": result}
                tool_response_parts.append(
                    types.Part.from_function_response(
                        name=fname,
                        response=wrapped_result,
                        id=getattr(fc, "id", None),
                    )
                )

            contents.append(types.Content(role="user", parts=tool_response_parts))

        return "Tool loop completed."

    def _generate_json(
        self,
        model: str,
        prompt: str,
        api_key_override: Optional[str] = None,
        base_url_override: Optional[str] = None,
        incident: Optional[IncidentRecord] = None,
        agent_name: str = "MitigationArchitect",
        phase: str = "PLANNING",
    ) -> Any:
        if self._is_openai_compat(api_key_override, base_url_override, model):
            oai = self._get_openai_client(api_key_override, base_url_override)
            resp = oai.chat.completions.create(
                model=model,
                messages=[{"role": "user", "content": prompt}],
                response_format={"type": "json_object"},
                temperature=0.2,
            )
            return _extract_json_block(resp.choices[0].message.content or "{}")

        client = self._get_gemini_client(api_key_override)
        plan_resp = self._call_gemini_resilient(
            client=client,
            model=model,
            contents=prompt,
            config=types.GenerateContentConfig(
                response_mime_type="application/json",
                temperature=0.2,
            ),
            incident=incident,
            agent_name=agent_name,
            phase=phase,
        )
        return _extract_json_block(plan_resp.text or "{}")

    @staticmethod
    def _summarize_tool_result(fname: str, result: Any) -> str:
        if isinstance(result, dict):
            if "error" in result:
                return f"Tool error: {result['error']}"
            if "violation_count" in result:
                return f"Safety rule check: all_clear={result.get('shacl_conforms')}, violations={result.get('violation_count')}"
            if "row_count" in result:
                return f"Query returned {result.get('row_count')} row(s) in {result.get('elapsed_ms')}ms"
            if "blast_node_ids" in result:
                return (
                    f"Impact scan: {len(result.get('affected_aircraft', []))} aircraft, "
                    f"{len(result.get('sibling_parts', []))} batch sibling(s), "
                    f"{len(result.get('impacted_channel_ids', []))} systems, "
                    f"${result.get('estimated_aog_exposure_usd_hr', 0):,}/hr delay risk."
                )
            if "alternates" in result:
                return f"Found {len(result['alternates'])} verified backup spare(s)."
        return "Completed."

    # ------------------------------------------------------------------
    # MAIN PIPELINE: PHASE 1 -> PHASE 4
    # ------------------------------------------------------------------
    def run_incident_pipeline(
        self,
        scenario_id: Optional[str],
        natural_language_report: Optional[str],
        part_id: Optional[str],
        error_type: Optional[str],
        mode: ExecutionMode,
        model: str,
        api_key_override: Optional[str] = None,
        base_url_override: Optional[str] = None,
    ) -> IncidentRecord:
        scenario = next((s for s in PRESET_SCENARIOS if s["id"] == scenario_id), None) if scenario_id else None
        source_text = (
            (natural_language_report or "").strip()
            or (scenario["report_text"] if scenario else "")
            or f"Anomaly reported on spare part {part_id or 'UNKNOWN'}: {error_type or 'Unspecified defect'}"
        )
        title = scenario["title"] if scenario else f"Custom Error Analysis ({part_id or 'Maintenance Report'})"
        error_category = scenario["category"] if scenario else (error_type or "LLM_CLASSIFIED_ANOMALY")
        severity = SeverityLevel(scenario["severity"]) if scenario else SeverityLevel.HIGH

        inc_id = f"AERO-{uuid.uuid4().hex[:6].upper()}"
        incident = IncidentRecord(
            incident_id=inc_id,
            title=title,
            source_input=source_text,
            error_category=error_category,
            severity=severity,
            status=IncidentStatus.DETECTED,
            mode=mode,
            model_used=model,
            created_at=_utc_now(),
            updated_at=_utc_now(),
            root_part_id=scenario["part_id"] if scenario else part_id,
        )
        self.ontology.active_incident = incident
        self._emit_sync("incident_started", {"incident": incident.model_dump()})
        self._emit_snapshot()

        try:
            # --------------------------------------------------------------
            # AGENT 1: OntoDetect
            # --------------------------------------------------------------
            incident.status = IncidentStatus.ANALYZING
            self._emit_sync("phase_change", {"incident_id": inc_id, "phase": "OntoDetect"})

            inventory = self.ontology.list_parts_summary()
            inventory_ids = {part["part"] for part in inventory}
            confirmed_part_id = incident.root_part_id
            if not confirmed_part_id:
                # Resolve an explicit part ID, serial, or unique serial suffix against the ontology.
                matches = set()
                for part in inventory:
                    serial = part["serial"]
                    identifiers = (part["part"], serial, serial.rsplit("-", 1)[-1])
                    if any(re.search(r"(?<!\w)" + re.escape(value) + r"(?!\w)", source_text, re.IGNORECASE)
                           for value in identifiers if value):
                        matches.add(part["part"])
                if len(matches) == 1:
                    confirmed_part_id = next(iter(matches))
            if confirmed_part_id and confirmed_part_id not in inventory_ids:
                raise RuntimeError(f"Spare part {confirmed_part_id} was not found in the ontology.")

            detected_state: Dict[str, Any] = {}

            def tool_list_fleet_inventory() -> Dict[str, Any]:
                return {"parts": self.ontology.list_parts_summary()}

            def tool_inspect_entity(entity_id: str) -> Dict[str, Any]:
                return self.ontology.get_entity_details(entity_id)

            def tool_run_sparql(query: str) -> Dict[str, Any]:
                return self.ontology.run_sparql(query)

            def tool_assert_anomaly_and_validate(
                target_part_id: str,
                detected_error_category: str,
                reason: str,
                lot_recall: bool = False,
                invalidate_cert: bool = False,
                calibration_drift: bool = False,
                zero_life: bool = False,
                part_status: str = "NON_CONFORMING",
            ) -> Dict[str, Any]:
                if target_part_id not in inventory_ids:
                    return {"error": f"Spare part {target_part_id} was not found in the ontology."}
                if confirmed_part_id and target_part_id != confirmed_part_id:
                    return {"error": f"The report identifies {confirmed_part_id}. Record the anomaly against that part."}
                if detected_state:
                    return {"error": f"An anomaly is already recorded for {detected_state['part_id']}."}
                result = self.ontology.inject_anomaly(
                    part_id=target_part_id,
                    error_category=detected_error_category,
                    description=reason,
                    severity=incident.severity.value,
                    lot_recall=lot_recall,
                    invalidate_cert=invalidate_cert,
                    calibration_drift=calibration_drift,
                    zero_life=zero_life,
                    part_status=part_status,
                )
                if "error" not in result:
                    detected_state.update(part_id=target_part_id, category=detected_error_category, reason=reason)
                    incident.root_part_id = target_part_id
                    incident.error_category = detected_error_category
                return result

            detect_decls = [
                types.FunctionDeclaration(
                    name="list_fleet_inventory",
                    description="List all SpareParts, serial numbers, part numbers, lots, installed aircraft, and stations.",
                    parameters=types.Schema(type=types.Type.OBJECT, properties={}),
                ),
                types.FunctionDeclaration(
                    name="inspect_entity",
                    description="Inspect all properties and links of an entity ID (e.g. PART_HYD_44109, AC_N787AX).",
                    parameters=types.Schema(
                        type=types.Type.OBJECT,
                        properties={"entity_id": types.Schema(type=types.Type.STRING)},
                        required=["entity_id"],
                    ),
                ),
                types.FunctionDeclaration(
                    name="assert_anomaly_and_validate",
                    description="Record the spare-part defect in the live graph and run safety rule validation.",
                    parameters=types.Schema(
                        type=types.Type.OBJECT,
                        properties={
                            "target_part_id": types.Schema(type=types.Type.STRING),
                            "detected_error_category": types.Schema(type=types.Type.STRING),
                            "reason": types.Schema(type=types.Type.STRING),
                            "lot_recall": types.Schema(type=types.Type.BOOLEAN),
                            "invalidate_cert": types.Schema(type=types.Type.BOOLEAN),
                            "calibration_drift": types.Schema(type=types.Type.BOOLEAN),
                            "zero_life": types.Schema(type=types.Type.BOOLEAN),
                            "part_status": types.Schema(type=types.Type.STRING),
                        },
                        required=["target_part_id", "detected_error_category", "reason"],
                    ),
                ),
                types.FunctionDeclaration(
                    name="run_sparql",
                    description="Run a SPARQL SELECT query against the live aero: graph.",
                    parameters=types.Schema(
                        type=types.Type.OBJECT,
                        properties={"query": types.Schema(type=types.Type.STRING)},
                        required=["query"],
                    ),
                ),
            ]

            detect_prompt = (
                f"Incoming Alert:\n\"\"\"{source_text}\"\"\"\n\n"
                f"Confirmed part_id={confirmed_part_id or 'resolve from inventory'}, hint_mutations={json.dumps(scenario['mutations']) if scenario else 'infer from alert'}.\n"
                "1. If the part ID is confirmed, use it. Otherwise call list_fleet_inventory to identify the exact part from the alert.\n"
                "2. Call assert_anomaly_and_validate as soon as the part is identified. The report is the evidence of the defect; do not search for an existing anomaly in the healthy graph. "
                "For a generic broken or defective part, use detected_error_category=GENERIC_PART_DEFECT, part_status=NON_CONFORMING, and leave specialized flags false unless supported by the report.\n"
                "3. If the alert cannot be matched to a specific part, explain the ambiguity without recording an anomaly. Otherwise write a brief plain-English summary after recording the anomaly."
            )

            detect_summary = self._run_tool_loop(
                model=model,
                incident=incident,
                agent_name="OntoDetect",
                phase="DETECTION",
                system_instruction=(
                    "You are OntoDetect, an aviation safety AI inspector. Always use tools first and explain clearly in plain English without markdown headings or LaTeX."
                ),
                user_prompt=detect_prompt,
                tool_map={
                    "list_fleet_inventory": tool_list_fleet_inventory,
                    "inspect_entity": tool_inspect_entity,
                    "assert_anomaly_and_validate": tool_assert_anomaly_and_validate,
                    "run_sparql": tool_run_sparql,
                },
                tool_declarations=detect_decls,
                api_key_override=api_key_override,
                base_url_override=base_url_override,
                max_turns=6,
            )

            if not detected_state and confirmed_part_id:
                detect_summary = self._run_tool_loop(
                    model=model,
                    incident=incident,
                    agent_name="OntoDetect",
                    phase="DETECTION",
                    system_instruction="Record the confirmed reported defect using the supplied tool, then summarize the result.",
                    user_prompt=(f"{detect_prompt}\nThe exact part is {confirmed_part_id}. Call assert_anomaly_and_validate now. "
                                 "For an unspecified defect, use GENERIC_PART_DEFECT and NON_CONFORMING."),
                    tool_map={"assert_anomaly_and_validate": tool_assert_anomaly_and_validate},
                    tool_declarations=[decl for decl in detect_decls if decl.name == "assert_anomaly_and_validate"],
                    api_key_override=api_key_override,
                    base_url_override=base_url_override,
                    max_turns=2,
                )
            resolved_part_id = detected_state.get("part_id")
            if not resolved_part_id:
                raise RuntimeError("No fault was recorded against a confirmed spare part. Provide an exact part ID or serial number and retry.")
            incident.root_part_id = resolved_part_id
            if detect_summary in ("", "Tool loop completed."):
                detect_summary = detected_state["reason"]
            incident.root_cause_summary = detect_summary
            _, violations_before = self.ontology.validate_shacl()
            incident.shacl_violations_before = violations_before
            self._emit_snapshot()

            # --------------------------------------------------------------
            # AGENT 2: BlastRadius
            # --------------------------------------------------------------
            self._emit_sync("phase_change", {"incident_id": inc_id, "phase": "BlastRadius"})

            blast_holder: Dict[str, BlastRadiusReport] = {}

            def tool_traverse_blast_radius(target_part_id: str) -> Dict[str, Any]:
                if target_part_id != resolved_part_id:
                    return {"error": f"Analyze the confirmed defective part {resolved_part_id}."}
                rep = self.ontology.traverse_blast_radius(target_part_id)
                blast_holder["report"] = rep
                return rep.model_dump()

            def tool_find_alternates(target_part_id: str) -> Dict[str, Any]:
                if target_part_id != resolved_part_id:
                    return {"error": f"Find replacements for the confirmed defective part {resolved_part_id}."}
                return {"alternates": self.ontology.find_alternate_spares(target_part_id)}

            blast_decls = [
                types.FunctionDeclaration(
                    name="traverse_blast_radius",
                    description="Trace connected batch siblings, aircraft, flights, repair tickets, and systems for a SparePart.",
                    parameters=types.Schema(
                        type=types.Type.OBJECT,
                        properties={"target_part_id": types.Schema(type=types.Type.STRING)},
                        required=["target_part_id"],
                    ),
                ),
                types.FunctionDeclaration(
                    name="find_alternates",
                    description="Find clean, verified replacement spare parts in reserve inventory.",
                    parameters=types.Schema(
                        type=types.Type.OBJECT,
                        properties={"target_part_id": types.Schema(type=types.Type.STRING)},
                        required=["target_part_id"],
                    ),
                ),
            ]

            blast_summary = self._run_tool_loop(
                model=model,
                incident=incident,
                agent_name="BlastRadius",
                phase="BLAST_RADIUS",
                system_instruction=(
                    "You are BlastRadius, an impact scanning agent. Call traverse_blast_radius and find_alternates, then summarize affected planes, flights, and backup spare in plain English without markdown headings or LaTeX."
                ),
                user_prompt=(
                    f"Assess connected impact for defective part {resolved_part_id}. Finding: {detect_summary}"
                ),
                tool_map={
                    "traverse_blast_radius": tool_traverse_blast_radius,
                    "find_alternates": tool_find_alternates,
                },
                tool_declarations=blast_decls,
                api_key_override=api_key_override,
                base_url_override=base_url_override,
                max_turns=4,
            )

            blast_report = blast_holder.get("report") or self.ontology.traverse_blast_radius(resolved_part_id)
            incident.blast_radius = blast_report
            self._emit_snapshot()

            # --------------------------------------------------------------
            # AGENT 3: MitigationArchitect
            # --------------------------------------------------------------
            self._emit_sync("phase_change", {"incident_id": inc_id, "phase": "MitigationArchitect"})
            self._record_trace(
                incident,
                "MitigationArchitect",
                "PLANNING",
                "thought",
                "Planning synchronized fixes across 6 systems",
                "Preparing coordinated actions for Warehouse, Dispatch, Maintenance, Suppliers, Safety QA, and Pilot Alerts.",
            )

            best_alt = blast_report.alternate_spares[0] if blast_report.alternate_spares else None
            target_ac = blast_report.affected_aircraft[0] if blast_report.affected_aircraft else None

            architect_prompt = f"""
Create a synchronized 6-system fix plan JSON object for incident {inc_id}.

Context:
- Defective Part: {resolved_part_id} (Serial: {blast_report.root_part_serial})
- Root Cause: {detect_summary}
- Impact: {blast_summary}
- Batch Siblings: {json.dumps(blast_report.sibling_parts)}
- Affected Aircraft: {json.dumps(blast_report.affected_aircraft)}
- Affected Flights: {json.dumps(blast_report.affected_flights)}
- Clean Backup Available: {json.dumps(best_alt)}

Return ONLY JSON with key "actions" containing 6 items in this exact order of channel_code:
1. "ERP_INVENTORY"
2. "FLIGHT_OPS"
3. "MAINT_EXECUTION"
4. "SUPPLY_CHAIN"
5. "REGULATORY_QA"
6. "CREW_COMMS"

Each item must have:
- "channel_code": string
- "action_title": crisp 5-8 word title
- "action_summary": plain-English summary citing exact aircraft tail, serial, and flight
- "priority": integer 1..6
- "requires_approval": boolean
- "before_state": short status before fix
- "after_state": short status after fix
- "payload": realistic structured system payload JSON object
"""
            t_plan = time.perf_counter()
            parsed_plan = self._generate_json(
                model=model,
                prompt=architect_prompt,
                api_key_override=api_key_override,
                base_url_override=base_url_override,
                incident=incident,
                agent_name="MitigationArchitect",
                phase="PLANNING",
            )
            plan_ms = round((time.perf_counter() - t_plan) * 1000)
            raw_actions = parsed_plan.get("actions", [])

            ch_lookup = {c["code"]: c for c in self.ontology.get_snapshot().channels}
            planned_actions: List[ChannelActionPlan] = []
            for idx, item in enumerate(raw_actions):
                ccode = item.get("channel_code", "ERP_INVENTORY")
                ch_meta = ch_lookup.get(ccode, {})
                planned_actions.append(
                    ChannelActionPlan(
                        action_id=f"ACT-{idx + 1}-{uuid.uuid4().hex[:4].upper()}",
                        channel_id=ch_meta.get("id", ccode),
                        channel_code=ccode,
                        channel_name=ch_meta.get("name", ccode),
                        target_system=ch_meta.get("target_system", ccode),
                        action_title=item.get("action_title", f"Update {ccode}"),
                        action_summary=item.get("action_summary", ""),
                        priority=int(item.get("priority", idx + 1)),
                        requires_approval=bool(item.get("requires_approval", False)),
                        status=ChannelStepStatus.AWAITING_APPROVAL if mode == ExecutionMode.HITL_APPROVAL else ChannelStepStatus.QUEUED,
                        before_state=item.get("before_state", "Exposed"),
                        after_state=item.get("after_state", "Fixed & Safe"),
                        payload=item.get("payload", {}),
                    )
                )

            incident.channel_actions = planned_actions
            self._record_trace(
                incident,
                "MitigationArchitect",
                "PLANNING",
                "decision",
                f"Prepared {len(planned_actions)}-system synchronized fix plan",
                "All 6 connected systems have coordinated actions ready.",
                tool_result={"actions_count": len(planned_actions), "backup_spare": best_alt["id"] if best_alt else None},
                duration_ms=plan_ms,
            )

            if mode == ExecutionMode.HITL_APPROVAL:
                incident.status = IncidentStatus.AWAITING_APPROVAL
                incident.updated_at = _utc_now()
                self._emit_sync("awaiting_approval", {"incident": incident.model_dump()})
                self._emit_snapshot()
                return incident

            return self.execute_mitigation_and_verify(
                incident=incident,
                model=model,
                api_key_override=api_key_override,
                base_url_override=base_url_override,
                alternate_part_id=best_alt["id"] if best_alt else None,
                aircraft_id=target_ac["id"] if target_ac else None,
            )

        except Exception as exc:
            incident.status = IncidentStatus.FAILED
            self._record_trace(
                incident,
                "Orchestrator",
                "ERROR",
                "warning",
                "API Error — Check Quota or Switch Cloud API",
                str(exc),
            )
            self._emit_sync("incident_completed", {"incident": incident.model_dump()})
            self._emit_snapshot()
            return incident

    def execute_mitigation_and_verify(
        self,
        incident: IncidentRecord,
        model: str,
        api_key_override: Optional[str] = None,
        base_url_override: Optional[str] = None,
        alternate_part_id: Optional[str] = None,
        aircraft_id: Optional[str] = None,
        engineer_note: Optional[str] = None,
    ) -> IncidentRecord:
        try:
            incident.status = IncidentStatus.MITIGATING
            self._emit_sync("phase_change", {"incident_id": incident.incident_id, "phase": "ChannelVerifier"})

            if engineer_note:
                self._record_trace(
                    incident,
                    "HumanEngineer",
                    "HITL_GATE",
                    "decision",
                    "Engineer approved 6-system fixes",
                    engineer_note,
                )

            if alternate_part_id is None and incident.blast_radius and incident.blast_radius.alternate_spares:
                alternate_part_id = incident.blast_radius.alternate_spares[0]["id"]
            if aircraft_id is None and incident.blast_radius and incident.blast_radius.affected_aircraft:
                aircraft_id = incident.blast_radius.affected_aircraft[0]["id"]

            resolved_part_id = incident.root_part_id
            if not resolved_part_id:
                raise RuntimeError("Mitigation requires a confirmed defective spare part.")

            for act in sorted(incident.channel_actions, key=lambda a: a.priority):
                act.status = ChannelStepStatus.EXECUTING
                self._emit_sync(
                    "channel_action_update",
                    {"incident_id": incident.incident_id, "action": act.model_dump()},
                )
                time.sleep(0.32)

                t0 = time.perf_counter()
                mut_res = self.ontology.apply_channel_mitigation(
                    channel_code=act.channel_code,
                    part_id=resolved_part_id,
                    action_summary=act.action_summary,
                    alternate_part_id=alternate_part_id,
                    aircraft_id=aircraft_id,
                )
                latency_ms = max(35, round((time.perf_counter() - t0) * 1000))
                act.status = ChannelStepStatus.COMPLETED
                act.executed_at = _utc_now()
                act.latency_ms = latency_ms
                act.payload = {**act.payload, "rdf_mutations": mut_res["mutations_applied"]}

                self._record_trace(
                    incident,
                    "ChannelVerifier",
                    "MITIGATION",
                    "tool_result",
                    f"{act.action_title}",
                    f"Changes: {', '.join(mut_res['mutations_applied'])}. Remaining violations: {mut_res['remaining_violations']}.",
                    tool_name=f"channel.{act.channel_code.lower()}",
                    tool_result=mut_res,
                    duration_ms=latency_ms,
                )
                self._emit_sync(
                    "channel_action_update",
                    {"incident_id": incident.incident_id, "action": act.model_dump()},
                )
                self._emit_snapshot()

            def tool_run_shacl_audit() -> Dict[str, Any]:
                ok, v = self.ontology.validate_shacl()
                return {
                    "shacl_conforms": ok,
                    "violation_count": len(v),
                    "violations": [item.model_dump() for item in v],
                }

            def tool_inspect_post_state(entity_id: str) -> Dict[str, Any]:
                return self.ontology.get_entity_details(entity_id)

            verify_decls = [
                types.FunctionDeclaration(
                    name="run_shacl_audit",
                    description="Run full safety rule validation across all planes and parts.",
                    parameters=types.Schema(type=types.Type.OBJECT, properties={}),
                ),
                types.FunctionDeclaration(
                    name="inspect_post_state",
                    description="Inspect final state of a part or aircraft.",
                    parameters=types.Schema(
                        type=types.Type.OBJECT,
                        properties={"entity_id": types.Schema(type=types.Type.STRING)},
                        required=["entity_id"],
                    ),
                ),
            ]

            verification_summary = self._run_tool_loop(
                model=model,
                incident=incident,
                agent_name="ChannelVerifier",
                phase="VERIFICATION",
                system_instruction=(
                    "You are ChannelVerifier, an aviation safety auditor. Call run_shacl_audit and inspect_post_state, then give a concise plain-English sign-off without markdown headings or LaTeX."
                ),
                user_prompt=(
                    f"Verify final safety state for incident {incident.incident_id} "
                    f"(faulty part {resolved_part_id}, replacement {alternate_part_id}, aircraft {aircraft_id})."
                ),
                tool_map={
                    "run_shacl_audit": tool_run_shacl_audit,
                    "inspect_post_state": tool_inspect_post_state,
                },
                tool_declarations=verify_decls,
                api_key_override=api_key_override,
                base_url_override=base_url_override,
                max_turns=4,
            )

            conforms_after, violations_after = self.ontology.validate_shacl()
            incident.shacl_violations_after = violations_after
            incident.final_verification_summary = verification_summary
            incident.status = IncidentStatus.VERIFIED_MITIGATED if conforms_after else IncidentStatus.FAILED
            incident.updated_at = _utc_now()
            self.ontology.incidents_history.append(incident)

            self._record_trace(
                incident,
                "ChannelVerifier",
                "VERIFICATION",
                "verified",
                "All Safety Rules Passed (0 Violations)" if conforms_after else "Safety Violations Still Remain",
                verification_summary,
            )
            self._emit_sync("incident_completed", {"incident": incident.model_dump()})
            self._emit_snapshot()
            return incident

        except Exception as exc:
            incident.status = IncidentStatus.FAILED
            self._record_trace(
                incident,
                "ChannelVerifier",
                "ERROR",
                "warning",
                "Verification failed",
                str(exc),
            )
            self._emit_snapshot()
            return incident

    # ------------------------------------------------------------------
    # NATURAL LANGUAGE -> SPARQL & INTERACTIVE COPILOT
    # ------------------------------------------------------------------
    def compile_nl_to_sparql(
        self,
        question: str,
        model: str = "gemini-3.5-flash-lite",
        api_key_override: Optional[str] = None,
        base_url_override: Optional[str] = None,
    ) -> Dict[str, Any]:
        prompt = f"""
Convert the question into a valid SPARQL SELECT query against the AERO-ONTIX RDF ontology.

Prefixes:
PREFIX aero: <http://aero-ontix.io/ontology#>
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>

Classes & Key Properties:
- aero:Aircraft: aero:tailNumber, aero:aircraftModel, aero:airworthinessStatus, aero:currentStation, aero:hasActiveFlight
- aero:FlightSchedule: aero:flightNumber, aero:route, aero:departureInMinutes, aero:passengerCount, aero:aogHourlyCostUsd
- aero:SparePart: aero:serialNumber, aero:partNumber, aero:partName, aero:ataChapter, aero:partStatus, aero:remainingHours, aero:calibrationStatus, aero:installedOn, aero:storedAt, aero:belongsToLot, aero:hasCertificate
- aero:PartLot: aero:lotCode, aero:lotStatus, aero:suppliedBy
- aero:Certificate: aero:certType, aero:certNumber, aero:certValid, aero:traceabilityVerified
- aero:Supplier: aero:supplierName, aero:auditScore
- aero:Station: aero:stationCode, aero:stationName
- aero:WorkOrder: rdfs:label, aero:workOrderStatus, aero:referencesPart, aero:targetsAircraft, aero:atStation
- aero:Channel: aero:channelCode, aero:channelName, aero:targetSystem, aero:channelStatus

Question: "{question}"

Return ONLY valid JSON: {{"sparql": "PREFIX aero: ...", "explanation": "brief explanation"}}
"""
        data = self._generate_json(
            model=model,
            prompt=prompt,
            api_key_override=api_key_override,
            base_url_override=base_url_override,
        )
        sparql = data.get("sparql", "")
        query_res = self.ontology.run_sparql(sparql) if sparql else {"error": "Empty SPARQL generated"}
        return {
            "question": question,
            "sparql": sparql,
            "explanation": data.get("explanation", ""),
            "result": query_res,
        }

    def copilot_chat(
        self,
        message: str,
        history: List[Dict[str, str]],
        model: str = "gemini-3.5-flash-lite",
        api_key_override: Optional[str] = None,
        base_url_override: Optional[str] = None,
    ) -> Dict[str, Any]:
        tool_calls_log: List[Dict[str, Any]] = []

        def list_inventory() -> Dict[str, Any]:
            return {"parts": self.ontology.list_parts_summary()}

        def run_sparql(query: str) -> Dict[str, Any]:
            return self.ontology.run_sparql(query)

        def inspect_entity(entity_id: str) -> Dict[str, Any]:
            return self.ontology.get_entity_details(entity_id)

        def check_shacl() -> Dict[str, Any]:
            ok, v = self.ontology.validate_shacl()
            return {"conforms": ok, "violation_count": len(v), "violations": [x.model_dump() for x in v]}

        def check_blast(part_id: str) -> Dict[str, Any]:
            return self.ontology.traverse_blast_radius(part_id).model_dump()

        decls = [
            types.FunctionDeclaration(
                name="list_inventory",
                description="List all aircraft spare parts, serials, lots, aircraft tails, and stations.",
                parameters=types.Schema(type=types.Type.OBJECT, properties={}),
            ),
            types.FunctionDeclaration(
                name="run_sparql",
                description="Execute a SPARQL SELECT query on the aero: ontology.",
                parameters=types.Schema(
                    type=types.Type.OBJECT,
                    properties={"query": types.Schema(type=types.Type.STRING)},
                    required=["query"],
                ),
            ),
            types.FunctionDeclaration(
                name="inspect_entity",
                description="Inspect all details for an entity ID.",
                parameters=types.Schema(
                    type=types.Type.OBJECT,
                    properties={"entity_id": types.Schema(type=types.Type.STRING)},
                    required=["entity_id"],
                ),
            ),
            types.FunctionDeclaration(
                name="check_shacl",
                description="Run safety rule checks across the live system graph.",
                parameters=types.Schema(type=types.Type.OBJECT, properties={}),
            ),
            types.FunctionDeclaration(
                name="check_blast",
                description="Trace connected planes, flights, and siblings for a spare part ID.",
                parameters=types.Schema(
                    type=types.Type.OBJECT,
                    properties={"part_id": types.Schema(type=types.Type.STRING)},
                    required=["part_id"],
                ),
            ),
        ]

        tool_map = {
            "list_inventory": list_inventory,
            "run_sparql": run_sparql,
            "inspect_entity": inspect_entity,
            "check_shacl": check_shacl,
            "check_blast": check_blast,
        }

        sys_prompt = (
            "You are the AERO-ONTIX Assistant. Answer questions about flight spare parts, "
            "batches, safety tags, safety checks, and connected repairs strictly by calling the live tools. "
            "Speak in clear, simple English."
        )

        if self._is_openai_compat(api_key_override, base_url_override, model):
            oai = self._get_openai_client(api_key_override, base_url_override)
            oai_tools = [
                {
                    "type": "function",
                    "function": {
                        "name": td.name,
                        "description": td.description or "",
                        "parameters": _schema_to_dict(td.parameters),
                    },
                }
                for td in decls
            ]
            msgs: List[Dict[str, Any]] = [{"role": "system", "content": sys_prompt}]
            for m in history[-8:]:
                msgs.append({"role": "user" if m.get("role") == "user" else "assistant", "content": m.get("content", "")})
            msgs.append({"role": "user", "content": message})

            for _ in range(5):
                resp = oai.chat.completions.create(model=model, messages=msgs, tools=oai_tools, temperature=0.2)
                cmsg = resp.choices[0].message
                if not cmsg.tool_calls:
                    return {"reply": (cmsg.content or "").strip(), "tool_calls": tool_calls_log}
                msgs.append(
                    {
                        "role": "assistant",
                        "content": cmsg.content,
                        "tool_calls": [
                            {"id": tc.id, "type": "function", "function": {"name": tc.function.name, "arguments": tc.function.arguments}}
                            for tc in cmsg.tool_calls
                        ],
                    }
                )
                for tc in cmsg.tool_calls:
                    fn = tool_map.get(tc.function.name)
                    args = json.loads(tc.function.arguments or "{}")
                    res = fn(**args) if fn else {"error": f"Unknown tool {tc.function.name}"}
                    tool_calls_log.append({"tool": tc.function.name, "args": args, "result": res})
                    msgs.append({"role": "tool", "tool_call_id": tc.id, "content": json.dumps(res)})
            return {"reply": "Completed inspection.", "tool_calls": tool_calls_log}

        client = self._get_gemini_client(api_key_override)
        contents: List[types.Content] = []
        for msg in history[-8:]:
            role = "user" if msg.get("role") == "user" else "model"
            contents.append(types.Content(role=role, parts=[types.Part.from_text(text=msg.get("content", ""))]))
        contents.append(types.Content(role="user", parts=[types.Part.from_text(text=message)]))

        for _ in range(5):
            resp = self._call_gemini_resilient(
                client=client,
                model=model,
                contents=contents,
                config=types.GenerateContentConfig(
                    system_instruction=sys_prompt,
                    tools=[types.Tool(function_declarations=decls)],
                    temperature=0.2,
                    automatic_function_calling=types.AutomaticFunctionCallingConfig(disable=True),
                ),
            )
            cand = resp.candidates[0].content if resp.candidates and resp.candidates[0].content else None
            if cand:
                contents.append(cand)
            if not resp.function_calls:
                return {"reply": (resp.text or "").strip(), "tool_calls": tool_calls_log}

            parts: List[types.Part] = []
            for fc in resp.function_calls:
                fn = tool_map.get(fc.name)
                args = dict(fc.args or {})
                res = fn(**args) if fn else {"error": f"Unknown tool {fc.name}"}
                tool_calls_log.append({"tool": fc.name, "args": args, "result": res})
                parts.append(
                    types.Part.from_function_response(
                        name=fc.name,
                        response=res if isinstance(res, dict) else {"result": res},
                        id=getattr(fc, "id", None),
                    )
                )
            contents.append(types.Content(role="user", parts=parts))

        return {"reply": "Completed inspection.", "tool_calls": tool_calls_log}
