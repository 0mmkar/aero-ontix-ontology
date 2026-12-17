# AERO-ONTIX // Sentinel

**Ontology-Driven Agentic Flight Spare-Part Error Detection & Multi-Channel Mitigation Platform**

AERO-ONTIX combines a live **RDF/OWL & SHACL semantic knowledge graph** (`rdflib` + `pyshacl` + SPARQL) with a **4-agent LLM orchestration pipeline** (Google Gemini API or any OpenAI-compatible Cloud API such as Groq, OpenRouter, or OpenAI) and an animated **React + Framer Motion** aerospace command interface.

When an anomaly occurs on a flight spare part (lot recall, unverified FAA/EASA certificate, sensor calibration drift, life-limit overrun, or an unstructured maintenance snag report), the ontology and agents discover the multi-hop blast radius across batches, aircraft, flights, and repair tickets, and coordinate synchronized corrections across **6 connected channels**:

1. **Warehouse & Stock (`ERP_INVENTORY`)** — Quarantines defective & lot-sibling serials, reserves clean backup spares.
2. **Flight Dispatch (`FLIGHT_OPS`)** — Places exposed aircraft on `AOG_HOLD` prior to swap.
3. **Maintenance Crew (`MAINT_EXECUTION`)** — Generates Non-Routine Task Cards, detaches defective units, installs verified clean spares, and restores `AIRWORTHY` status.
4. **Parts Suppliers (`SUPPLY_CHAIN`)** — Issues SCAR notices and expedited replenishment orders.
5. **Aviation Safety QA (`REGULATORY_QA`)** — Revokes release certificates (`FAA 8130-3` / `EASA Form 1`) and files safety reports.
6. **Pilot & Ops Alerts (`CREW_COMMS`)** — Broadcasts MCC sign-offs and release clearances.

## Monorepo Structure

- `backend/ontology/aerospace_parts.ttl` — OWL/RDF aerospace digital twin.
- `backend/ontology/shacl_constraints.ttl` — `pyshacl` SPARQL airworthiness & compliance constraints.
- `backend/app/ontology_engine.py` — Thread-safe RDF graph engine, `pyshacl` validator, SPARQL runner, blast-radius traverser, and channel mutation executor.
- `backend/app/agent_orchestrator.py` — 4-agent LLM orchestration (`OntoDetect`, `BlastRadius`, `MitigationArchitect`, `ChannelVerifier`), NL-to-SPARQL compiler, and tool-calling Copilot.
- `backend/app/main.py` — FastAPI REST + WebSocket (`/ws/events`) server.
- `frontend/` — React + Vite + Tailwind + Framer Motion UI.

## Quick Start

1. **Configure an API Key** (do not commit real keys to a public repo):
   - Copy `backend/.env.example` to `backend/.env` and set `GEMINI_API_KEY=...` (from [Google AI Studio](https://aistudio.google.com/apikey)), **OR**
   - Click the **Key** icon in the top header of the UI to paste a **Google Gemini**, **Groq**, **OpenRouter**, or **OpenAI** API key at runtime.
   - For Vertex AI, use the Google Cloud and Application Default Credentials settings in `backend/.env.example`. Set `GEMINI_MODEL` to the model available to your project.

2. **Install & Run Backend**:
   ```powershell
   pip install -r backend/requirements.txt
   cd backend
   python -m uvicorn app.main:app --host 127.0.0.1 --port 8008 --reload
   ```

3. **Install & Run Frontend**:
   ```powershell
   cd frontend
   npm install
   npm run dev
   ```

4. Open `http://127.0.0.1:5178/` in your browser. On Windows, `./start_all.ps1` starts both services in the background using the root `.venv` if present. Backend and frontend logs are written to the repository root.
