from __future__ import annotations

from typing import Any, Dict, List

PRESET_SCENARIOS: List[Dict[str, Any]] = [
    {
        "id": "LOT-RECALL-HYD",
        "title": "Defective Hydraulic Seal Batch (Boeing 787-9)",
        "short_label": "Bad Seal Batch (B787)",
        "category": "LOT_RECALL_CONTAMINATION",
        "severity": "CRITICAL_AOG",
        "part_id": "PART_HYD_44109",
        "summary": "A faulty hydraulic seal batch (LOT-HYD-99B) affects a wing actuator installed on Boeing 787-9 (flight to London, 284 passengers) AND a spare unit sitting in JFK storage.",
        "report_text": (
            "URGENT OEM SAFETY BULLETIN (Moog MSB-27-99B): Thermal elastomer seal degradation detected in manufacturing "
            "lot LOT-HYD-99B for Wing Aileron Actuator P/N MG-2714-ACT. "
            "Unit S/N SN-HYD-44109 is currently installed on Boeing 787-9 tail N787AX scheduled for flight AX-104 (JFK -> LHR, 284 PAX). "
            "All parts belonging to LOT-HYD-99B must be quarantined across fleet and MRO warehouses immediately, airworthiness verified, "
            "and replaced with certified serviceable inventory from an unaffected lot."
        ),
        "mutations": {
            "lot_id": "LOT_HYD_99B",
            "lot_status": "RECALLED",
            "part_status": "RECALLED",
        },
    },
    {
        "id": "COUNTERFEIT-CERT-AVN",
        "title": "Unverified Safety Certificate on Flight Computer (A350)",
        "short_label": "Fake Certificate (A350)",
        "category": "CERTIFICATE_TRACEABILITY_FAILURE",
        "severity": "CRITICAL_AOG",
        "part_id": "PART_AVN_77210",
        "summary": "The digital safety certificate for the Flight Control Computer on Airbus A350 (Frankfurt to Singapore, 312 passengers) failed verification — suspected unapproved part.",
        "report_text": (
            "COMPLIANCE ALERT (EASA Part-145 Traceability Gate): Cryptographic verification failed for EASA Form 1 "
            "certificate EASA-DE-2026-77210 attached to Flight Control Computer S/N SN-AVN-77210 (P/N COL-FCC-900) "
            "installed on Airbus A350-900 tail N350DL at FRA-B2 ahead of flight DL-402 (FRA -> SIN, 312 PAX). "
            "Suspected Unapproved Part (SUP) protocol required across ERP, Flight Ops, AMOS, Supply Chain, and Regulatory channels."
        ),
        "mutations": {
            "cert_id": "CERT_EASA_77210",
            "cert_valid": False,
            "traceability_verified": False,
            "part_status": "NON_CONFORMING",
        },
    },
    {
        "id": "CAL-DRIFT-BLEED",
        "title": "Overheating Air Valve Sensor Drift (Boeing 737 MAX)",
        "short_label": "Sensor Drift (B737)",
        "category": "CALIBRATION_DRIFT",
        "severity": "HIGH",
        "part_id": "PART_BLE_50288",
        "summary": "Live aircraft telemetry reports +18°C sensor drift on a Bleed Air Valve aboard Boeing 737 MAX (Dubai to Mumbai, departing in 2h).",
        "report_text": (
            "ACARS TELEMETRY ANOMALY (ATA 36-11): Bleed Air Precooler Valve S/N SN-BLE-50288 (P/N HW-3611-PCV) "
            "on Boeing 737 MAX 9 tail N737MX (DXB-MRO) reports calibration drift (+18C thermal threshold exceedance) "
            "ahead of flight MX-819 (DXB -> BOM, 178 PAX, ETD 125m). Assess MEL/swap options and coordinate multi-channel recovery."
        ),
        "mutations": {
            "calibration_status": "DRIFT_DETECTED",
            "part_status": "NON_CONFORMING",
        },
    },
    {
        "id": "LIFE-LIMIT-HPT",
        "title": "Expired Engine Turbine Blade Life Limit (A321neo)",
        "short_label": "Expired Blade (A321)",
        "category": "LIFE_LIMIT_EXCEEDED",
        "severity": "CRITICAL_AOG",
        "part_id": "PART_TRB_88412",
        "summary": "Flight-hour reconciliation shows 0 safe hours left on the Engine Turbine Blade Set installed on Airbus A321neo in Singapore.",
        "report_text": (
            "ENGINEERING LIFE-LIMIT ALERT (ATA 72-51 LLP): Post-flight cycle reconciliation shows Engine "
            "Turbine Blade Set S/N SN-TRB-88412 (P/N SAF-7251-HPT) installed on Airbus A321neo N321NX at SIN-RV1 has reached 0 "
            "remaining certified hours due to hot-section thermal derate adjustment. Mandatory immediate removal, scrap tag, and alternate allocation."
        ),
        "mutations": {
            "remaining_hours": 0,
            "part_status": "NON_CONFORMING",
        },
    },
]
