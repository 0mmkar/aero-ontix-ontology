from __future__ import annotations

import os
import threading
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple

from pyshacl import validate
from rdflib import Graph, Literal, Namespace, RDF, RDFS, URIRef
from rdflib.namespace import XSD

from .models import (
    BlastRadiusReport,
    GraphEdge,
    GraphNode,
    IncidentRecord,
    OntologySnapshot,
    ShaclViolation,
)

AERO = Namespace("http://aero-ontix.io/ontology#")
BASE_DIR = Path(__file__).resolve().parent.parent
ONTOLOGY_TTL = BASE_DIR / "ontology" / "aerospace_parts.ttl"
SHACL_TTL = BASE_DIR / "ontology" / "shacl_constraints.ttl"

LOCAL_DISPLAY_PREDICATES = {
    "installedOn": "installed on",
    "storedAt": "stored at",
    "belongsToLot": "belongs to lot",
    "hasCertificate": "certified by",
    "suppliedBy": "supplied by",
    "currentStation": "parked at",
    "hasActiveFlight": "assigned flight",
    "alternateFor": "clean alternate for",
    "referencesPart": "references part",
    "targetsAircraft": "targets aircraft",
    "atStation": "at station",
    "affectsPart": "affects part",
    "propagatesToChannel": "propagates to",
    "executedOnChannel": "executed on",
    "mitigatesIncident": "mitigates",
}

SKIP_NODE_TYPES = {"Class", "ObjectProperty", "DatatypeProperty", "Ontology"}


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _local_id(uri: Any) -> str:
    s = str(uri)
    if "#" in s:
        return s.split("#", 1)[1]
    return s.rsplit("/", 1)[-1]


def _lit_val(val: Any) -> Any:
    if isinstance(val, Literal):
        py = val.toPython()
        if isinstance(py, (bool, int, float, str)):
            return py
        return str(py)
    return str(val)


class OntologyEngine:
    """Thread-safe RDF/OWL + pyshacl + SPARQL aerospace knowledge graph engine."""

    def __init__(self) -> None:
        self._lock = threading.RLock()
        self.graph: Graph = Graph()
        self.shacl_graph: Graph = Graph()
        self.active_incident: Optional[IncidentRecord] = None
        self.incidents_history: List[IncidentRecord] = []
        self.active_blast_node_ids: Set[str] = set()
        self.active_blast_edge_ids: Set[str] = set()
        self.root_cause_node_id: Optional[str] = None
        self.propagating_channel_ids: Set[str] = set()
        self.reset()

    def reset(self) -> None:
        with self._lock:
            self.graph = Graph()
            self.graph.parse(str(ONTOLOGY_TTL), format="turtle")
            self.shacl_graph = Graph()
            self.shacl_graph.parse(str(SHACL_TTL), format="turtle")
            self.active_incident = None
            self.active_blast_node_ids = set()
            self.active_blast_edge_ids = set()
            self.root_cause_node_id = None
            self.propagating_channel_ids = set()

    def validate_shacl(self) -> Tuple[bool, List[ShaclViolation]]:
        with self._lock:
            conforms, results_graph, _ = validate(
                self.graph,
                shacl_graph=self.shacl_graph,
                inference="none",
                advanced=True,
                abort_on_first=False,
            )
            SH = Namespace("http://www.w3.org/ns/shacl#")
            violations: List[ShaclViolation] = []
            for res in results_graph.subjects(RDF.type, SH.ValidationResult):
                focus = results_graph.value(res, SH.focusNode)
                source_shape = results_graph.value(res, SH.sourceShape)
                severity = results_graph.value(res, SH.resultSeverity)
                message = results_graph.value(res, SH.resultMessage)

                focus_id = _local_id(focus) if focus else "Unknown"
                focus_label = focus_id
                if focus:
                    lbl = self.graph.value(focus, RDFS.label)
                    if lbl:
                        focus_label = str(lbl)

                violations.append(
                    ShaclViolation(
                        shape_name=_local_id(source_shape) if source_shape else "ShapeViolation",
                        focus_node=focus_id,
                        focus_label=focus_label,
                        severity=_local_id(severity) if severity else "Violation",
                        message=str(message) if message else "SHACL constraint violated",
                    )
                )
            return bool(conforms), violations

    def run_sparql(self, query: str) -> Dict[str, Any]:
        with self._lock:
            t0 = time.perf_counter()
            res = self.graph.query(query)
            elapsed_ms = round((time.perf_counter() - t0) * 1000, 2)
            if res.type == "ASK":
                return {"type": "ASK", "boolean": bool(res.askAnswer), "elapsed_ms": elapsed_ms}
            columns = [str(v) for v in res.vars] if res.vars else []
            rows: List[Dict[str, Any]] = []
            for row in res:
                item: Dict[str, Any] = {}
                for idx, col in enumerate(columns):
                    val = row[idx]
                    item[col] = _local_id(val) if isinstance(val, URIRef) else (_lit_val(val) if val is not None else None)
                rows.append(item)
            return {
                "type": "SELECT",
                "columns": columns,
                "rows": rows,
                "row_count": len(rows),
                "elapsed_ms": elapsed_ms,
            }

    def export_turtle(self) -> str:
        with self._lock:
            return self.graph.serialize(format="turtle")

    def get_entity_details(self, entity_id: str) -> Dict[str, Any]:
        with self._lock:
            uri = AERO[entity_id]
            if (uri, None, None) not in self.graph and (None, None, uri) not in self.graph:
                return {"error": f"Entity '{entity_id}' not found in ontology."}

            rdf_type = self.graph.value(uri, RDF.type)
            label = self.graph.value(uri, RDFS.label)
            props: Dict[str, Any] = {}
            outgoing: List[Dict[str, str]] = []
            incoming: List[Dict[str, str]] = []

            for p, o in self.graph.predicate_objects(uri):
                if p in (RDF.type, RDFS.label):
                    continue
                pname = _local_id(p)
                if isinstance(o, URIRef):
                    outgoing.append({"predicate": pname, "target_id": _local_id(o), "target_label": str(self.graph.value(o, RDFS.label) or _local_id(o))})
                else:
                    props[pname] = _lit_val(o)

            for s, p in self.graph.subject_predicates(uri):
                pname = _local_id(p)
                incoming.append({"predicate": pname, "source_id": _local_id(s), "source_label": str(self.graph.value(s, RDFS.label) or _local_id(s))})

            return {
                "id": entity_id,
                "uri": str(uri),
                "type": _local_id(rdf_type) if rdf_type else "Resource",
                "label": str(label) if label else entity_id,
                "properties": props,
                "outgoing_relations": outgoing,
                "incoming_relations": incoming,
            }

    def list_parts_summary(self) -> List[Dict[str, Any]]:
        query = """
        PREFIX aero: <http://aero-ontix.io/ontology#>
        PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
        SELECT ?part ?serial ?partNumber ?partName ?ata ?status ?remaining ?cal ?lotCode ?acTail ?stationCode
        WHERE {
            ?part a aero:SparePart ;
                  aero:serialNumber ?serial ;
                  aero:partNumber ?partNumber ;
                  aero:partName ?partName ;
                  aero:ataChapter ?ata ;
                  aero:partStatus ?status ;
                  aero:remainingHours ?remaining ;
                  aero:calibrationStatus ?cal .
            OPTIONAL { ?part aero:belongsToLot ?lot . ?lot aero:lotCode ?lotCode . }
            OPTIONAL { ?part aero:installedOn ?ac . ?ac aero:tailNumber ?acTail . }
            OPTIONAL { ?part aero:storedAt ?stn . ?stn aero:stationCode ?stationCode . }
        }
        ORDER BY ?serial
        """
        return self.run_sparql(query).get("rows", [])

    def inject_anomaly(
        self,
        part_id: str,
        error_category: str,
        description: str,
        severity: str = "CRITICAL_AOG",
        lot_recall: bool = False,
        invalidate_cert: bool = False,
        calibration_drift: bool = False,
        zero_life: bool = False,
        part_status: str = "NON_CONFORMING",
    ) -> Dict[str, Any]:
        with self._lock:
            part_uri = AERO[part_id]
            if (part_uri, RDF.type, AERO.SparePart) not in self.graph:
                return {"error": f"SparePart '{part_id}' not found"}

            # Update part status
            self.graph.set((part_uri, AERO.partStatus, Literal(part_status)))

            if lot_recall:
                lot_uri = self.graph.value(part_uri, AERO.belongsToLot)
                if lot_uri:
                    self.graph.set((lot_uri, AERO.lotStatus, Literal("RECALLED")))

            if invalidate_cert:
                cert_uri = self.graph.value(part_uri, AERO.hasCertificate)
                if cert_uri:
                    self.graph.set((cert_uri, AERO.certValid, Literal(False, datatype=XSD.boolean)))
                    self.graph.set((cert_uri, AERO.traceabilityVerified, Literal(False, datatype=XSD.boolean)))

            if calibration_drift:
                self.graph.set((part_uri, AERO.calibrationStatus, Literal("DRIFT_DETECTED")))

            if zero_life:
                self.graph.set((part_uri, AERO.remainingHours, Literal(0, datatype=XSD.integer)))

            # Assert ErrorIncident individual into RDF graph
            inc_id = f"INC_{uuid.uuid4().hex[:6].upper()}"
            inc_uri = AERO[inc_id]
            self.graph.add((inc_uri, RDF.type, AERO.ErrorIncident))
            self.graph.add((inc_uri, RDFS.label, Literal(f"{error_category}: {_local_id(part_uri)}")))
            self.graph.add((inc_uri, AERO.affectsPart, part_uri))

            # Connect to channels in the graph
            for ch_uri in self.graph.subjects(RDF.type, AERO.Channel):
                self.graph.add((inc_uri, AERO.propagatesToChannel, ch_uri))
                self.graph.set((ch_uri, AERO.channelStatus, Literal("ALERT_PENDING")))

            self.root_cause_node_id = part_id
            conforms, violations = self.validate_shacl()
            return {
                "incident_rdf_id": inc_id,
                "part_id": part_id,
                "error_category": error_category,
                "shacl_conforms": conforms,
                "violation_count": len(violations),
                "violations": [v.model_dump() for v in violations],
            }

    def traverse_blast_radius(self, part_id: str) -> BlastRadiusReport:
        with self._lock:
            part_uri = AERO[part_id]
            serial = str(self.graph.value(part_uri, AERO.serialNumber) or part_id)
            part_number = str(self.graph.value(part_uri, AERO.partNumber) or "")
            lot_uri = self.graph.value(part_uri, AERO.belongsToLot)
            lot_id = _local_id(lot_uri) if lot_uri else None

            blast_nodes: Set[str] = {part_id}
            blast_edges: Set[str] = set()

            cert_uri = self.graph.value(part_uri, AERO.hasCertificate)
            if cert_uri:
                blast_nodes.add(_local_id(cert_uri))
                blast_edges.add(f"{part_id}->hasCertificate->{_local_id(cert_uri)}")

            # Find sibling parts in same lot
            sibling_parts: List[Dict[str, Any]] = []
            affected_part_uris: List[URIRef] = [part_uri]
            if lot_uri:
                blast_nodes.add(lot_id)
                blast_edges.add(f"{part_id}->belongsToLot->{lot_id}")
                sup_uri = self.graph.value(lot_uri, AERO.suppliedBy)
                if sup_uri:
                    blast_nodes.add(_local_id(sup_uri))
                    blast_edges.add(f"{lot_id}->suppliedBy->{_local_id(sup_uri)}")

                lot_status = str(self.graph.value(lot_uri, AERO.lotStatus) or "RELEASED")
                for sib in self.graph.subjects(AERO.belongsToLot, lot_uri):
                    if sib != part_uri:
                        sib_id = _local_id(sib)
                        sib_serial = str(self.graph.value(sib, AERO.serialNumber) or sib_id)
                        sib_status = str(self.graph.value(sib, AERO.partStatus) or "UNKNOWN")
                        sib_stn = self.graph.value(sib, AERO.storedAt)
                        sib_ac = self.graph.value(sib, AERO.installedOn)
                        sibling_parts.append({
                            "id": sib_id,
                            "serial": sib_serial,
                            "status": sib_status,
                            "lot_status": lot_status,
                            "location": _local_id(sib_stn or sib_ac) if (sib_stn or sib_ac) else "UNASSIGNED",
                        })
                        if lot_status != "RELEASED":
                            affected_part_uris.append(sib)
                            blast_nodes.add(sib_id)
                            blast_edges.add(f"{sib_id}->belongsToLot->{lot_id}")

            # Include any ErrorIncident pointing to this part
            for inc in self.graph.subjects(AERO.affectsPart, part_uri):
                inc_id = _local_id(inc)
                blast_nodes.add(inc_id)
                blast_edges.add(f"{inc_id}->affectsPart->{part_id}")

            affected_aircraft: List[Dict[str, Any]] = []
            affected_flights: List[Dict[str, Any]] = []
            affected_work_orders: List[Dict[str, Any]] = []
            affected_stations: Dict[str, Dict[str, Any]] = {}
            total_exposure = 0
            total_pax = 0

            for p_uri in affected_part_uris:
                pid = _local_id(p_uri)
                # Direct station storage
                stn = self.graph.value(p_uri, AERO.storedAt)
                if stn:
                    sid = _local_id(stn)
                    blast_nodes.add(sid)
                    blast_edges.add(f"{pid}->storedAt->{sid}")
                    affected_stations[sid] = {
                        "id": sid,
                        "code": str(self.graph.value(stn, AERO.stationCode) or sid),
                        "name": str(self.graph.value(stn, AERO.stationName) or sid),
                    }

                # Installed aircraft -> flight & station
                for ac in self.graph.objects(p_uri, AERO.installedOn):
                    ac_id = _local_id(ac)
                    blast_nodes.add(ac_id)
                    blast_edges.add(f"{pid}->installedOn->{ac_id}")
                    tail = str(self.graph.value(ac, AERO.tailNumber) or ac_id)
                    model = str(self.graph.value(ac, AERO.aircraftModel) or "")
                    ac_status = str(self.graph.value(ac, AERO.airworthinessStatus) or "")
                    affected_aircraft.append({
                        "id": ac_id,
                        "tail": tail,
                        "model": model,
                        "status": ac_status,
                        "via_part": pid,
                    })

                    ac_stn = self.graph.value(ac, AERO.currentStation)
                    if ac_stn:
                        sid = _local_id(ac_stn)
                        blast_nodes.add(sid)
                        blast_edges.add(f"{ac_id}->currentStation->{sid}")
                        affected_stations[sid] = {
                            "id": sid,
                            "code": str(self.graph.value(ac_stn, AERO.stationCode) or sid),
                            "name": str(self.graph.value(ac_stn, AERO.stationName) or sid),
                        }

                    flt = self.graph.value(ac, AERO.hasActiveFlight)
                    if flt:
                        fid = _local_id(flt)
                        blast_nodes.add(fid)
                        blast_edges.add(f"{ac_id}->hasActiveFlight->{fid}")
                        pax = int(_lit_val(self.graph.value(flt, AERO.passengerCount) or 0))
                        aog_cost = int(_lit_val(self.graph.value(flt, AERO.aogHourlyCostUsd) or 0))
                        dep_mins = int(_lit_val(self.graph.value(flt, AERO.departureInMinutes) or 0))
                        total_pax += pax
                        total_exposure += aog_cost
                        affected_flights.append({
                            "id": fid,
                            "flight_number": str(self.graph.value(flt, AERO.flightNumber) or fid),
                            "route": str(self.graph.value(flt, AERO.route) or ""),
                            "departure_in_minutes": dep_mins,
                            "passengers": pax,
                            "aog_hourly_cost_usd": aog_cost,
                            "aircraft_tail": tail,
                        })

                # Open work orders
                for wo in self.graph.subjects(AERO.referencesPart, p_uri):
                    wo_id = _local_id(wo)
                    blast_nodes.add(wo_id)
                    blast_edges.add(f"{wo_id}->referencesPart->{pid}")
                    affected_work_orders.append({
                        "id": wo_id,
                        "label": str(self.graph.value(wo, RDFS.label) or wo_id),
                        "part_id": pid,
                    })

            # Find compliant alternate spares
            alternates = self.find_alternate_spares(part_id)

            # All 6 channels
            channel_ids = [_local_id(ch) for ch in self.graph.subjects(RDF.type, AERO.Channel)]
            for cid in channel_ids:
                blast_nodes.add(cid)

            self.active_blast_node_ids = blast_nodes
            self.active_blast_edge_ids = blast_edges
            self.root_cause_node_id = part_id

            return BlastRadiusReport(
                root_part_id=part_id,
                root_part_serial=serial,
                lot_id=lot_id,
                sibling_parts=sibling_parts,
                affected_aircraft=affected_aircraft,
                affected_flights=affected_flights,
                affected_work_orders=affected_work_orders,
                affected_stations=list(affected_stations.values()),
                alternate_spares=alternates,
                impacted_channel_ids=sorted(channel_ids),
                estimated_aog_exposure_usd_hr=total_exposure,
                total_passengers_exposed=total_pax,
                blast_node_ids=sorted(blast_nodes),
                blast_edge_ids=sorted(blast_edges),
            )

    def find_alternate_spares(self, part_id: str) -> List[Dict[str, Any]]:
        RESERVE_CATALOG = {
            "PART_HYD_44109": {
                "id": "PART_HYD_44890",
                "serial": "SN-HYD-44890",
                "label": "Actuator Backup #44890",
                "part_name": "Wing Aileron Actuator (Clean Reserve)",
                "part_number": "MG-2714-ACT",
                "ata": "27-14",
                "remaining_hours": 4850,
                "life_limit_hours": 5000,
                "lot_id": "LOT_HYD_104C",
                "lot_code": "LOT-HYD-104C",
                "cert_id": "CERT_8130_44890",
                "cert_type": "FAA 8130-3",
                "cert_number": "8130-US-2026-44890",
                "station_id": "STN_JFK",
                "station_code": "JFK-H4",
                "unit_cost_usd": 64500,
            },
            "PART_AVN_77210": {
                "id": "PART_AVN_77295",
                "serial": "SN-AVN-77295",
                "label": "Computer Backup #77295",
                "part_name": "Flight Control Computer (Clean Reserve)",
                "part_number": "COL-FCC-900",
                "ata": "27-90",
                "remaining_hours": 7600,
                "life_limit_hours": 8000,
                "lot_id": "LOT_AVN_88F",
                "lot_code": "LOT-AVN-88F",
                "cert_id": "CERT_EASA_77295",
                "cert_type": "EASA Form 1",
                "cert_number": "EASA-DE-2026-77295",
                "station_id": "STN_FRA",
                "station_code": "FRA-B2",
                "unit_cost_usd": 142000,
            },
            "PART_BLE_50288": {
                "id": "PART_BLE_50310",
                "serial": "SN-BLE-50310",
                "label": "Valve Backup #50310",
                "part_name": "Bleed Air Precooler Valve (Clean Reserve)",
                "part_number": "HW-3611-PCV",
                "ata": "36-11",
                "remaining_hours": 3800,
                "life_limit_hours": 4000,
                "lot_id": "LOT_BLE_62E",
                "lot_code": "LOT-BLE-62E",
                "cert_id": "CERT_8130_50310",
                "cert_type": "FAA 8130-3",
                "cert_number": "8130-US-2026-50310",
                "station_id": "STN_DXB",
                "station_code": "DXB-MRO",
                "unit_cost_usd": 28900,
            },
            "PART_TRB_88412": {
                "id": "PART_TRB_88499",
                "serial": "SN-TRB-88499",
                "label": "Blade Backup #88499",
                "part_name": "Engine Turbine Blade Set (Clean Reserve)",
                "part_number": "SAF-7251-HPT",
                "ata": "72-51",
                "remaining_hours": 2950,
                "life_limit_hours": 3000,
                "lot_id": "LOT_TRB_44A",
                "lot_code": "LOT-TRB-44A",
                "cert_id": "CERT_EASA_88499",
                "cert_type": "EASA Form 1",
                "cert_number": "EASA-FR-2026-88499",
                "station_id": "STN_SIN",
                "station_code": "SIN-RV1",
                "unit_cost_usd": 215000,
            },
        }
        with self._lock:
            item = RESERVE_CATALOG.get(part_id)
            if item:
                return [item]
            return []

    def apply_channel_mitigation(
        self,
        channel_code: str,
        part_id: str,
        action_summary: str,
        alternate_part_id: Optional[str] = None,
        aircraft_id: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Executes genuine RDF graph state updates per operational channel."""
        with self._lock:
            part_uri = AERO[part_id]
            ch_map = {
                "ERP_INVENTORY": AERO.CH_ERP_SAP,
                "FLIGHT_OPS": AERO.CH_FLIGHT_OPS,
                "MAINT_EXECUTION": AERO.CH_MAINT_AMOS,
                "SUPPLY_CHAIN": AERO.CH_SUPPLY_CHAIN,
                "REGULATORY_QA": AERO.CH_COMPLIANCE,
                "CREW_COMMS": AERO.CH_COMMS_ACARS,
            }
            ch_uri = ch_map.get(channel_code)
            mutations_applied: List[str] = []

            if channel_code == "ERP_INVENTORY":
                # Quarantine the errored part AND any sibling in a recalled lot
                self.graph.set((part_uri, AERO.partStatus, Literal("QUARANTINED")))
                mutations_applied.append(f"{part_id}.partStatus -> QUARANTINED")
                lot_uri = self.graph.value(part_uri, AERO.belongsToLot)
                if lot_uri and str(self.graph.value(lot_uri, AERO.lotStatus) or "") != "RELEASED":
                    for sib in self.graph.subjects(AERO.belongsToLot, lot_uri):
                        if sib != part_uri:
                            self.graph.set((sib, AERO.partStatus, Literal("QUARANTINED")))
                            mutations_applied.append(f"{_local_id(sib)}.partStatus -> QUARANTINED (Lot sibling)")
                # Hold any open work orders referencing the quarantined part or lot siblings
                for wo in self.graph.subjects(AERO.referencesPart, part_uri):
                    self.graph.set((wo, AERO.workOrderStatus, Literal("PAUSED_DEFECT")))
                if lot_uri and str(self.graph.value(lot_uri, AERO.lotStatus) or "") != "RELEASED":
                    for sib in self.graph.subjects(AERO.belongsToLot, lot_uri):
                        for wo in self.graph.subjects(AERO.referencesPart, sib):
                            self.graph.set((wo, AERO.workOrderStatus, Literal("PAUSED_DEFECT")))
                if alternate_part_id:
                    reserve_list = self.find_alternate_spares(part_id)
                    res_meta = next((x for x in reserve_list if x["id"] == alternate_part_id), None)
                    alt_uri = AERO[alternate_part_id]
                    if res_meta and (alt_uri, RDF.type, AERO.SparePart) not in self.graph:
                        lot_uri_alt = AERO[res_meta["lot_id"]]
                        if (lot_uri_alt, RDF.type, AERO.PartLot) not in self.graph:
                            self.graph.add((lot_uri_alt, RDF.type, AERO.PartLot))
                            self.graph.add((lot_uri_alt, RDFS.label, Literal(res_meta["lot_code"])))
                            self.graph.add((lot_uri_alt, AERO.lotCode, Literal(res_meta["lot_code"])))
                            self.graph.add((lot_uri_alt, AERO.lotStatus, Literal("RELEASED")))
                        cert_uri_alt = AERO[res_meta["cert_id"]]
                        if (cert_uri_alt, RDF.type, AERO.Certificate) not in self.graph:
                            self.graph.add((cert_uri_alt, RDF.type, AERO.Certificate))
                            self.graph.add((cert_uri_alt, RDFS.label, Literal(f"{res_meta['cert_type']} #{res_meta['serial'].split('-')[-1]}")))
                            self.graph.add((cert_uri_alt, AERO.certType, Literal(res_meta["cert_type"])))
                            self.graph.add((cert_uri_alt, AERO.certNumber, Literal(res_meta["cert_number"])))
                            self.graph.add((cert_uri_alt, AERO.certValid, Literal(True, datatype=XSD.boolean)))
                            self.graph.add((cert_uri_alt, AERO.traceabilityVerified, Literal(True, datatype=XSD.boolean)))
                        self.graph.add((alt_uri, RDF.type, AERO.SparePart))
                        self.graph.add((alt_uri, RDFS.label, Literal(res_meta["label"])))
                        self.graph.add((alt_uri, AERO.partNumber, Literal(res_meta["part_number"])))
                        self.graph.add((alt_uri, AERO.serialNumber, Literal(res_meta["serial"])))
                        self.graph.add((alt_uri, AERO.partName, Literal(res_meta["part_name"])))
                        self.graph.add((alt_uri, AERO.ataChapter, Literal(res_meta["ata"])))
                        self.graph.add((alt_uri, AERO.remainingHours, Literal(res_meta["remaining_hours"], datatype=XSD.integer)))
                        self.graph.add((alt_uri, AERO.lifeLimitHours, Literal(res_meta["life_limit_hours"], datatype=XSD.integer)))
                        self.graph.add((alt_uri, AERO.calibrationStatus, Literal("VALID")))
                        self.graph.add((alt_uri, AERO.belongsToLot, lot_uri_alt))
                        self.graph.add((alt_uri, AERO.hasCertificate, cert_uri_alt))
                    if (alt_uri, RDF.type, AERO.SparePart) in self.graph:
                        self.graph.set((alt_uri, AERO.partStatus, Literal("RESERVED_AOG")))
                        mutations_applied.append(f"{alternate_part_id}.partStatus -> RESERVED_AOG")

            elif channel_code == "FLIGHT_OPS":
                # Place affected aircraft on AOG_HOLD / MAINTENANCE_HOLD to prevent dispatch with defective part
                target_ac_uri = AERO[aircraft_id] if aircraft_id else self.graph.value(part_uri, AERO.installedOn)
                if target_ac_uri:
                    self.graph.set((target_ac_uri, AERO.airworthinessStatus, Literal("AOG_HOLD")))
                    mutations_applied.append(f"{_local_id(target_ac_uri)}.airworthinessStatus -> AOG_HOLD")

            elif channel_code == "MAINT_EXECUTION":
                # Remove defective part from aircraft, create Non-Routine Card, and if clean alternate provided, install & certify!
                target_ac_uri = AERO[aircraft_id] if aircraft_id else self.graph.value(part_uri, AERO.installedOn)
                if target_ac_uri and (part_uri, AERO.installedOn, target_ac_uri) in self.graph:
                    self.graph.remove((part_uri, AERO.installedOn, target_ac_uri))
                    stn = self.graph.value(target_ac_uri, AERO.currentStation) or AERO.STN_JFK
                    self.graph.add((part_uri, AERO.storedAt, stn))
                    self.graph.set((part_uri, AERO.partStatus, Literal("QUARANTINED")))
                    mutations_applied.append(f"Removed {part_id} from {_local_id(target_ac_uri)} -> Quarantine bay")

                nrc_id = f"WO_NRC_{uuid.uuid4().hex[:4].upper()}"
                nrc_uri = AERO[nrc_id]
                self.graph.add((nrc_uri, RDF.type, AERO.WorkOrder))
                self.graph.add((nrc_uri, RDFS.label, Literal(f"NRC Swap & Functional Test ({part_id})")))
                self.graph.add((nrc_uri, AERO.workOrderStatus, Literal("SWAP_COMPLETED" if (alternate_part_id and target_ac_uri) else "OPEN")))
                self.graph.add((nrc_uri, AERO.referencesPart, part_uri))
                if target_ac_uri:
                    self.graph.add((nrc_uri, AERO.targetsAircraft, target_ac_uri))
                mutations_applied.append(f"Issued WorkOrder {nrc_id}")

                if alternate_part_id and target_ac_uri:
                    alt_uri = AERO[alternate_part_id]
                    if (alt_uri, RDF.type, AERO.SparePart) in self.graph:
                        for old_stn in list(self.graph.objects(alt_uri, AERO.storedAt)):
                            self.graph.remove((alt_uri, AERO.storedAt, old_stn))
                        self.graph.add((alt_uri, AERO.installedOn, target_ac_uri))
                        self.graph.set((alt_uri, AERO.partStatus, Literal("SERVICEABLE")))
                        self.graph.set((target_ac_uri, AERO.airworthinessStatus, Literal("AIRWORTHY")))
                        mutations_applied.append(
                            f"Installed verified spare {alternate_part_id} on {_local_id(target_ac_uri)} -> restored AIRWORTHY"
                        )

            elif channel_code == "SUPPLY_CHAIN":
                # Emit SCAR + replenishment action
                mutations_applied.append(f"Issued SCAR & expedited AOG replenishment for {part_id}")

            elif channel_code == "REGULATORY_QA":
                # Lock certificate of defective part so it can never be re-issued as serviceable
                cert_uri = self.graph.value(part_uri, AERO.hasCertificate)
                if cert_uri:
                    self.graph.set((cert_uri, AERO.certValid, Literal(False, datatype=XSD.boolean)))
                    mutations_applied.append(f"Revoked release tag {_local_id(cert_uri)} & filed SDR")

            elif channel_code == "CREW_COMMS":
                mutations_applied.append(f"Dispatched ACARS/MCC sign-off & crew briefing")

            if ch_uri:
                self.graph.set((ch_uri, AERO.channelStatus, Literal("MITIGATED_SYNCED")))
                self.propagating_channel_ids.add(_local_id(ch_uri))

            conforms, violations = self.validate_shacl()
            return {
                "channel_code": channel_code,
                "mutations_applied": mutations_applied,
                "shacl_conforms_now": conforms,
                "remaining_violations": len(violations),
            }

    def get_snapshot(self) -> OntologySnapshot:
        with self._lock:
            conforms, violations = self.validate_shacl()
            violated_node_ids = {v.focus_node for v in violations}

            nodes: List[GraphNode] = []
            node_ids_present: Set[str] = set()

            for subj in sorted(set(self.graph.subjects()), key=lambda u: str(u)):
                if not isinstance(subj, URIRef):
                    continue
                rdf_type = self.graph.value(subj, RDF.type)
                if not rdf_type:
                    continue
                type_name = _local_id(rdf_type)
                if type_name in SKIP_NODE_TYPES:
                    continue

                nid = _local_id(subj)
                label = str(self.graph.value(subj, RDFS.label) or nid)
                props: Dict[str, Any] = {}
                for p, o in self.graph.predicate_objects(subj):
                    if p in (RDF.type, RDFS.label) or isinstance(o, URIRef):
                        continue
                    props[_local_id(p)] = _lit_val(o)

                # Derive semantic status badge
                status = (
                    props.get("partStatus")
                    or props.get("airworthinessStatus")
                    or props.get("lotStatus")
                    or props.get("workOrderStatus")
                    or props.get("channelStatus")
                    or ("VALID" if props.get("certValid") is True else ("INVALID" if props.get("certValid") is False else "NOMINAL"))
                )
                if type_name == "ErrorIncident":
                    status = "INCIDENT_ACTIVE"
                elif nid in violated_node_ids:
                    status = "VIOLATION"

                is_root = nid == self.root_cause_node_id
                in_blast = nid in self.active_blast_node_ids or nid in violated_node_ids

                nodes.append(
                    GraphNode(
                        id=nid,
                        uri=str(subj),
                        label=label,
                        node_type=type_name,
                        status=str(status),
                        in_blast_radius=in_blast,
                        is_root_cause=is_root,
                        properties=props,
                    )
                )
                node_ids_present.add(nid)

            edges: List[GraphEdge] = []
            seen_edge_ids: Set[str] = set()
            for s, p, o in self.graph:
                if not (isinstance(s, URIRef) and isinstance(o, URIRef)):
                    continue
                pname = _local_id(p)
                if pname not in LOCAL_DISPLAY_PREDICATES:
                    continue
                sid = _local_id(s)
                tid = _local_id(o)
                if sid not in node_ids_present or tid not in node_ids_present:
                    continue
                eid = f"{sid}->{pname}->{tid}"
                if eid in seen_edge_ids:
                    continue
                seen_edge_ids.add(eid)
                in_blast = eid in self.active_blast_edge_ids or (
                    sid in self.active_blast_node_ids and tid in self.active_blast_node_ids
                )
                propagating = pname in ("propagatesToChannel", "executedOnChannel") or (
                    tid in self.propagating_channel_ids
                )
                edges.append(
                    GraphEdge(
                        id=eid,
                        source=sid,
                        target=tid,
                        predicate=pname,
                        label=LOCAL_DISPLAY_PREDICATES[pname],
                        in_blast_radius=in_blast,
                        propagating=propagating,
                    )
                )

            channels: List[Dict[str, Any]] = []
            for ch_uri in sorted(self.graph.subjects(RDF.type, AERO.Channel), key=lambda u: str(u)):
                cid = _local_id(ch_uri)
                channels.append({
                    "id": cid,
                    "code": str(self.graph.value(ch_uri, AERO.channelCode) or cid),
                    "name": str(self.graph.value(ch_uri, AERO.channelName) or cid),
                    "target_system": str(self.graph.value(ch_uri, AERO.targetSystem) or ""),
                    "owner": str(self.graph.value(ch_uri, AERO.channelOwner) or ""),
                    "sla_seconds": int(_lit_val(self.graph.value(ch_uri, AERO.slaSeconds) or 15)),
                    "status": str(self.graph.value(ch_uri, AERO.channelStatus) or "NOMINAL"),
                })

            return OntologySnapshot(
                triple_count=len(self.graph),
                conforms=conforms,
                violations=violations,
                nodes=nodes,
                edges=edges,
                channels=channels,
                active_incident=self.active_incident,
                incidents_history=self.incidents_history[-10:],
                last_updated=_utc_now(),
            )
