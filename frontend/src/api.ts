import type {
  ExecutionMode,
  GeminiModelInfo,
  OntologySnapshot,
  PresetSparqlQuery,
  ScenarioPreset,
} from './types';

const API_BASE = '/api';

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(options?.headers || {}) },
    ...options,
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  health: () =>
    request<{
      status: string;
      gemini_key_configured: boolean;
      gemini_provider?: string;
      models: GeminiModelInfo[];
      triple_count: number;
      shacl_conforms: boolean;
      violation_count: number;
    }>('/health'),

  snapshot: () => request<OntologySnapshot>('/snapshot'),

  scenarios: () =>
    request<{
      scenarios: ScenarioPreset[];
      preset_sparql: PresetSparqlQuery[];
      models: GeminiModelInfo[];
    }>('/scenarios'),

  resetOntology: () => request<OntologySnapshot>('/ontology/reset', { method: 'POST' }),

  getEntity: (entityId: string) =>
    request<Record<string, unknown>>(`/ontology/entity/${encodeURIComponent(entityId)}`),

  getTurtle: () =>
    request<{ ontology_turtle: string; shacl_turtle: string }>('/ontology/turtle'),

  runSparql: (query: string) =>
    request<{
      type: string;
      columns?: string[];
      rows?: Array<Record<string, unknown>>;
      row_count?: number;
      boolean?: boolean;
      elapsed_ms: number;
    }>('/sparql/query', {
      method: 'POST',
      body: JSON.stringify({ query }),
    }),

  nlToSparql: (question: string, model: string, apiKeyOverride?: string, baseUrlOverride?: string) =>
    request<{
      question: string;
      sparql: string;
      explanation: string;
      result: {
        type: string;
        columns?: string[];
        rows?: Array<Record<string, unknown>>;
        row_count?: number;
        elapsed_ms?: number;
        error?: string;
      };
    }>('/sparql/nl', {
      method: 'POST',
      body: JSON.stringify({
        question,
        model,
        api_key_override: apiKeyOverride || undefined,
        base_url_override: baseUrlOverride || undefined,
      }),
    }),

  triggerIncident: (params: {
    scenario_id?: string;
    natural_language_report?: string;
    part_id?: string;
    error_type?: string;
    mode: ExecutionMode;
    model: string;
    api_key_override?: string;
    base_url_override?: string;
  }) =>
    request<{ status: string; mode: string; model: string }>('/incidents/trigger', {
      method: 'POST',
      body: JSON.stringify(params),
    }),

  approveIncident: (params: {
    incident_id: string;
    approved: boolean;
    engineer_note?: string;
    model: string;
    api_key_override?: string;
    base_url_override?: string;
  }) =>
    request<{ status: string }>('/incidents/approve', {
      method: 'POST',
      body: JSON.stringify(params),
    }),

  copilotChat: (params: {
    message: string;
    history: Array<{ role: string; content: string }>;
    model: string;
    api_key_override?: string;
    base_url_override?: string;
  }) =>
    request<{
      reply: string;
      tool_calls: Array<{ tool: string; args: Record<string, unknown>; result: unknown }>;
    }>('/copilot/chat', {
      method: 'POST',
      body: JSON.stringify(params),
    }),
};

export function createEventSocket(onEvent: (event: Record<string, unknown>) => void): () => void {
  let ws: WebSocket | null = null;
  let closed = false;
  let retryTimer: number | undefined;

  const connect = () => {
    if (closed) return;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws/events`;
    ws = new WebSocket(url);

    ws.onmessage = (ev) => {
      try {
        const data = JSON.parse(ev.data) as Record<string, unknown>;
        onEvent(data);
      } catch {
        // Ignore malformed frame
      }
    };

    ws.onclose = () => {
      if (!closed) {
        retryTimer = window.setTimeout(connect, 1500);
      }
    };

    ws.onerror = () => {
      ws?.close();
    };
  };

  connect();

  return () => {
    closed = true;
    if (retryTimer) window.clearTimeout(retryTimer);
    ws?.close();
  };
}
