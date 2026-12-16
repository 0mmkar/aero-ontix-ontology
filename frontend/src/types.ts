export type ExecutionMode = 'AUTONOMOUS' | 'HITL_APPROVAL';

export type IncidentStatus =
  | 'DETECTED'
  | 'ANALYZING'
  | 'AWAITING_APPROVAL'
  | 'MITIGATING'
  | 'VERIFIED_MITIGATED'
  | 'FAILED';

export type ChannelStepStatus =
  | 'IDLE'
  | 'QUEUED'
  | 'EXECUTING'
  | 'COMPLETED'
  | 'BLOCKED'
  | 'AWAITING_APPROVAL';

export interface GraphNode {
  id: string;
  uri: string;
  label: string;
  node_type:
    | 'Aircraft'
    | 'FlightSchedule'
    | 'SparePart'
    | 'PartLot'
    | 'Certificate'
    | 'Supplier'
    | 'Station'
    | 'WorkOrder'
    | 'Channel'
    | 'ErrorIncident'
    | string;
  status: string;
  severity?: string | null;
  in_blast_radius: boolean;
  is_root_cause: boolean;
  properties: Record<string, unknown>;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  predicate: string;
  label: string;
  in_blast_radius: boolean;
  propagating: boolean;
}

export interface ShaclViolation {
  shape_name: string;
  focus_node: string;
  focus_label: string;
  severity: string;
  message: string;
}

export interface ChannelMeta {
  id: string;
  code: string;
  name: string;
  target_system: string;
  owner: string;
  sla_seconds: number;
  status: string;
}

export interface ChannelActionPlan {
  action_id: string;
  channel_id: string;
  channel_code: string;
  channel_name: string;
  target_system: string;
  action_title: string;
  action_summary: string;
  priority: number;
  requires_approval: boolean;
  status: ChannelStepStatus;
  before_state: string;
  after_state: string;
  payload: Record<string, unknown>;
  executed_at?: string | null;
  latency_ms?: number | null;
}

export interface AgentStepTrace {
  id: string;
  timestamp: string;
  agent_name: string;
  phase: string;
  event_type: 'thought' | 'tool_call' | 'tool_result' | 'status' | 'decision' | 'warning' | 'verified' | string;
  title: string;
  detail: string;
  tool_name?: string | null;
  tool_args?: Record<string, unknown> | null;
  tool_result?: unknown;
  duration_ms?: number | null;
}

export interface BlastRadiusReport {
  root_part_id: string;
  root_part_serial: string;
  lot_id?: string | null;
  sibling_parts: Array<Record<string, unknown>>;
  affected_aircraft: Array<Record<string, unknown>>;
  affected_flights: Array<Record<string, unknown>>;
  affected_work_orders: Array<Record<string, unknown>>;
  affected_stations: Array<Record<string, unknown>>;
  alternate_spares: Array<Record<string, unknown>>;
  impacted_channel_ids: string[];
  estimated_aog_exposure_usd_hr: number;
  total_passengers_exposed: number;
  blast_node_ids: string[];
  blast_edge_ids: string[];
}

export interface IncidentRecord {
  incident_id: string;
  title: string;
  source_input: string;
  error_category: string;
  severity: string;
  status: IncidentStatus;
  mode: ExecutionMode;
  model_used: string;
  created_at: string;
  updated_at: string;
  root_part_id?: string | null;
  root_cause_summary: string;
  shacl_violations_before: ShaclViolation[];
  shacl_violations_after: ShaclViolation[];
  blast_radius?: BlastRadiusReport | null;
  channel_actions: ChannelActionPlan[];
  agent_traces: AgentStepTrace[];
  final_verification_summary: string;
}

export interface OntologySnapshot {
  triple_count: number;
  conforms: boolean;
  violations: ShaclViolation[];
  nodes: GraphNode[];
  edges: GraphEdge[];
  channels: ChannelMeta[];
  active_incident: IncidentRecord | null;
  incidents_history: IncidentRecord[];
  last_updated: string;
}

export interface ScenarioPreset {
  id: string;
  title: string;
  short_label?: string;
  category: string;
  severity: string;
  part_id: string;
  summary: string;
  report_text: string;
}

export interface GeminiModelInfo {
  id: string;
  label: string;
  tier: string;
}

export interface PresetSparqlQuery {
  id: string;
  title: string;
  query: string;
}
