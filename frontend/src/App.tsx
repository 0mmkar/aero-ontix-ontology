import { useCallback, useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Activity,
  Bot,
  CheckCircle2,
  Cpu,
  Database,
  KeyRound,
  Network,
  Play,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import { api, createEventSocket } from './api';
import { AgentCopilotDrawer } from './components/AgentCopilotDrawer';
import { AgentWarRoom } from './components/AgentWarRoom';
import { ChannelMatrix } from './components/ChannelMatrix';
import { OntologyGraph } from './components/OntologyGraph';
import { OntologyStudio } from './components/OntologyStudio';
import { ScenarioLauncherModal } from './components/ScenarioLauncherModal';
import { CHANNEL_PLAIN_META, humanizeStatus } from './humanize';
import type {
  ExecutionMode,
  GeminiModelInfo,
  IncidentRecord,
  OntologySnapshot,
  PresetSparqlQuery,
  ScenarioPreset,
} from './types';

type ActiveTab = 'command' | 'channels' | 'studio';

const DEFAULT_MODELS: GeminiModelInfo[] = [
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite', tier: 'Fast & High-Quota Default' },
  { id: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash-Lite', tier: 'Backup Flash-Lite Quota' },
  { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', tier: 'Standard Agentic Flash' },
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen', tier: 'Flagship Reasoning' },
];

export default function App() {
  const [snapshot, setSnapshot] = useState<OntologySnapshot | null>(null);
  const [scenarios, setScenarios] = useState<ScenarioPreset[]>([]);
  const [presetSparql, setPresetSparql] = useState<PresetSparqlQuery[]>([]);
  const [models, setModels] = useState<GeminiModelInfo[]>(DEFAULT_MODELS);
  const [selectedModel, setSelectedModel] = useState('gemini-3.5-flash-lite');
  const [mode, setMode] = useState<ExecutionMode>('AUTONOMOUS');
  const [apiKeyConfigured, setApiKeyConfigured] = useState(false);
  const [geminiProvider, setGeminiProvider] = useState('Gemini API');
  const [apiKeyOverride, setApiKeyOverride] = useState('');
  const [baseUrlOverride, setBaseUrlOverride] = useState('');
  const [customModelInput, setCustomModelInput] = useState('');
  const [showKeyModal, setShowKeyModal] = useState(false);

  const [activeTab, setActiveTab] = useState<ActiveTab>('command');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [activePhase, setActivePhase] = useState<string | null>(null);
  const [wsConnected, setWsConnected] = useState(false);

  const [launcherOpen, setLauncherOpen] = useState(false);
  const [copilotOpen, setCopilotOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 3500);
  }, []);

  useEffect(() => {
    api
      .health()
      .then((h) => {
        setApiKeyConfigured(h.gemini_key_configured);
        if (h.gemini_provider) setGeminiProvider(h.gemini_provider);
        if (h.models?.length) {
          setModels(h.models);
          setSelectedModel(h.models[0].id);
        }
      })
      .catch(() => {});

    api
      .snapshot()
      .then(setSnapshot)
      .catch(() => {});

    api
      .scenarios()
      .then((data) => {
        setScenarios(data.scenarios);
        setPresetSparql(data.preset_sparql);
        if (data.models?.length) setModels(data.models);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const cleanup = createEventSocket((ev) => {
      setWsConnected(true);
      const t = ev.type as string;
      if (t === 'snapshot' && ev.snapshot) {
        setSnapshot(ev.snapshot as OntologySnapshot);
      } else if (t === 'phase_change') {
        setActivePhase((ev.phase as string) || null);
      } else if (t === 'incident_started' && ev.incident) {
        const inc = ev.incident as IncidentRecord;
        setSnapshot((prev) => (prev ? { ...prev, active_incident: inc } : prev));
        setActivePhase('OntoDetect');
      } else if (t === 'agent_trace' && ev.trace) {
        setSnapshot((prev) => {
          if (!prev?.active_incident) return prev;
          const traces = [...prev.active_incident.agent_traces];
          const tr = ev.trace as IncidentRecord['agent_traces'][number];
          if (!traces.some((x) => x.id === tr.id)) traces.push(tr);
          return {
            ...prev,
            active_incident: { ...prev.active_incident, agent_traces: traces },
          };
        });
      } else if (t === 'channel_action_update' && ev.action) {
        const updatedAct = ev.action as IncidentRecord['channel_actions'][number];
        setSnapshot((prev) => {
          if (!prev?.active_incident) return prev;
          const actions = prev.active_incident.channel_actions.map((a) =>
            a.action_id === updatedAct.action_id ? updatedAct : a
          );
          return {
            ...prev,
            active_incident: { ...prev.active_incident, channel_actions: actions },
          };
        });
      } else if ((t === 'awaiting_approval' || t === 'incident_completed') && ev.incident) {
        const inc = ev.incident as IncidentRecord;
        setSnapshot((prev) => (prev ? { ...prev, active_incident: inc } : prev));
        if (t === 'incident_completed') {
          setActivePhase(null);
        }
      }
    });
    return cleanup;
  }, []);

  const effectiveModel = customModelInput.trim() || selectedModel;

  const handleTriggerScenario = async (scenarioId: string) => {
    try {
      setActiveTab('command');
      await api.triggerIncident({
        scenario_id: scenarioId,
        mode,
        model: effectiveModel,
        api_key_override: apiKeyOverride || undefined,
        base_url_override: baseUrlOverride || undefined,
      });
      showToast(`Simulation started using ${effectiveModel}`);
    } catch (err) {
      showToast(`Failed to start: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleTriggerFreeText = async (reportText: string) => {
    try {
      setActiveTab('command');
      await api.triggerIncident({
        natural_language_report: reportText,
        mode,
        model: effectiveModel,
        api_key_override: apiKeyOverride || undefined,
        base_url_override: baseUrlOverride || undefined,
      });
      showToast(`Analyzing custom report using ${effectiveModel}`);
    } catch (err) {
      showToast(`Failed to start: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleApprove = async (approved: boolean, note?: string) => {
    const inc = snapshot?.active_incident;
    if (!inc) return;
    try {
      await api.approveIncident({
        incident_id: inc.incident_id,
        approved,
        engineer_note: note,
        model: effectiveModel,
        api_key_override: apiKeyOverride || undefined,
        base_url_override: baseUrlOverride || undefined,
      });
      showToast(approved ? 'Approved — updating all 6 systems...' : 'Mitigation cancelled.');
    } catch (err) {
      showToast(`Approval error: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleReset = async () => {
    try {
      const snap = await api.resetOntology();
      setSnapshot(snap);
      setActivePhase(null);
      setSelectedNodeId(null);
      showToast('System reset to healthy baseline.');
    } catch (err) {
      showToast(`Reset error: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const activeIncident = snapshot?.active_incident || null;
  const conforms = snapshot?.conforms ?? true;
  const violationCount = snapshot?.violations?.length ?? 0;
  const channelActions = activeIncident?.channel_actions || [];

  return (
    <div className="min-h-screen bg-aero-grid text-slate-100 flex flex-col">
      {/* Top Bar (Exact 04:41 Clean Single-Row Layout) */}
      <header className="sticky top-0 z-40 border-b border-white/10 bg-[#040711]/90 backdrop-blur-xl px-4 lg:px-6 py-3">
        <div className="max-w-[1620px] mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="relative w-9 h-9 rounded-xl bg-gradient-to-br from-cyan-500/20 to-indigo-500/25 border border-cyan-400/40 flex items-center justify-center">
              <Network className="w-4 h-4 text-cyan-300" />
              <span
                className={`absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-[#040711] ${
                  wsConnected ? 'bg-emerald-400' : 'bg-amber-400'
                }`}
              />
            </div>
            <div>
              <h1 className="font-display text-base font-bold tracking-tight text-white">
                AERO-ONTIX
              </h1>
              <p className="text-[11px] text-slate-400">
                Smart Flight Part Error &amp; Multi-System Mitigation
              </p>
            </div>
          </div>

          <motion.div
            animate={{ scale: conforms ? 1 : [1, 1.02, 1] }}
            transition={{ duration: 1.4, repeat: conforms ? 0 : Infinity }}
            className={`px-3.5 py-1.5 rounded-full border flex items-center gap-2 text-xs font-semibold ${
              conforms
                ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-300'
                : 'bg-rose-500/15 border-rose-500/55 text-rose-200 shadow-[0_0_24px_rgba(244,63,94,0.3)]'
            }`}
          >
            {conforms ? (
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
            ) : (
              <ShieldAlert className="w-4 h-4 text-rose-400" />
            )}
            {conforms
              ? 'All Safety Rules Passed'
              : `Alert: ${violationCount} Safety Violation${violationCount > 1 ? 's' : ''} Found`}
          </motion.div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="hidden md:flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/[0.04] border border-white/10">
              <Cpu className="w-3.5 h-3.5 text-violet-400" />
              <select
                value={selectedModel}
                onChange={(e) => {
                  setSelectedModel(e.target.value);
                  setCustomModelInput('');
                  setBaseUrlOverride('');
                }}
                className="bg-transparent text-xs text-slate-200 focus:outline-none cursor-pointer"
              >
                {models.map((m) => (
                  <option key={m.id} value={m.id} className="bg-slate-950 text-slate-100">
                    {m.label}
                  </option>
                ))}
              </select>
            </div>

            <button
              onClick={() => setShowKeyModal((v) => !v)}
              className={`p-2 rounded-xl border transition-colors cursor-pointer ${
                apiKeyConfigured || apiKeyOverride
                  ? 'bg-white/[0.04] border-white/10 text-emerald-300 hover:border-white/25'
                  : 'bg-amber-950/50 border-amber-500/50 text-amber-300'
              }`}
              title="Cloud AI API Settings (Gemini / Groq / OpenRouter / OpenAI)"
            >
              <KeyRound className="w-4 h-4" />
            </button>

            <button
              onClick={() => setCopilotOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-violet-500/15 hover:bg-violet-500/25 border border-violet-400/35 text-violet-200 text-xs font-semibold transition-all cursor-pointer"
            >
              <Bot className="w-3.5 h-3.5" />
              Ask AI
            </button>

            <button
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 text-slate-300 text-xs font-medium transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset
            </button>

            <motion.button
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.98 }}
              onClick={() => setLauncherOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-gradient-to-r from-rose-500 to-amber-500 hover:from-rose-400 hover:to-amber-400 text-white text-xs font-bold shadow-lg cursor-pointer"
            >
              <Zap className="w-3.5 h-3.5 fill-current" />
              Simulate Error
            </motion.button>
          </div>
        </div>

        <AnimatePresence>
          {showKeyModal && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="max-w-[1620px] mx-auto overflow-hidden"
            >
              <div className="mt-2.5 p-3 rounded-xl bg-slate-900/95 border border-white/15 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-slate-300 font-semibold">
                    Cloud AI API Provider • {geminiProvider}:{' '}
                    {apiKeyConfigured ? 'Connected' : 'Not Set'}
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      onClick={() => {
                        setBaseUrlOverride('');
                        setCustomModelInput('');
                        setSelectedModel(models[0].id);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-cyan-500/15 border border-cyan-400/40 text-cyan-200 cursor-pointer"
                    >
                      Google Gemini
                    </button>
                    <button
                      onClick={() => {
                        setBaseUrlOverride('https://api.groq.com/openai/v1');
                        setCustomModelInput('llama-3.3-70b-versatile');
                      }}
                      className="px-2.5 py-1 rounded-lg bg-orange-500/15 border border-orange-400/40 text-orange-200 cursor-pointer"
                    >
                      Groq API
                    </button>
                    <button
                      onClick={() => {
                        setBaseUrlOverride('https://openrouter.ai/api/v1');
                        setCustomModelInput('google/gemini-2.5-flash');
                      }}
                      className="px-2.5 py-1 rounded-lg bg-violet-500/15 border border-violet-400/40 text-violet-200 cursor-pointer"
                    >
                      OpenRouter
                    </button>
                    <button
                      onClick={() => {
                        setBaseUrlOverride('https://api.openai.com/v1');
                        setCustomModelInput('gpt-4o-mini');
                      }}
                      className="px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-400/40 text-emerald-200 cursor-pointer"
                    >
                      OpenAI
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                  <input
                    type="password"
                    value={apiKeyOverride}
                    onChange={(e) => setApiKeyOverride(e.target.value)}
                    placeholder="API Key (Gemini, gsk_..., sk-or-..., sk-...)"
                    className="rounded-lg bg-slate-950 border border-white/15 px-3 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-400"
                  />
                  <input
                    type="text"
                    value={baseUrlOverride}
                    onChange={(e) => setBaseUrlOverride(e.target.value)}
                    placeholder="Base URL (blank = Gemini, or https://api.groq.com/openai/v1)"
                    className="rounded-lg bg-slate-950 border border-white/15 px-3 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-400"
                  />
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={customModelInput}
                      onChange={(e) => setCustomModelInput(e.target.value)}
                      placeholder="Custom model ID (optional)"
                      className="flex-1 rounded-lg bg-slate-950 border border-white/15 px-3 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-400"
                    />
                    <button
                      onClick={() => setShowKeyModal(false)}
                      className="px-3.5 py-1.5 rounded-lg bg-cyan-500 text-slate-950 font-bold cursor-pointer"
                    >
                      Save
                    </button>
                  </div>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </header>

      {/* Sub-Nav + 1-Click Test Bar */}
      <div className="max-w-[1620px] w-full mx-auto px-4 lg:px-6 pt-3 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex p-1 rounded-xl bg-white/[0.03] border border-white/10">
          {(
            [
              { id: 'command', label: 'Live Map & AI Monitor', icon: Activity },
              { id: 'channels', label: '6 Connected Systems', icon: Sparkles },
              { id: 'studio', label: 'Data & Search', icon: Database },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`relative px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                  active ? 'text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {active && (
                  <motion.div
                    layoutId="active-tab-pill"
                    transition={{ type: 'spring', stiffness: 380, damping: 30 }}
                    className="absolute inset-0 rounded-lg bg-white/10 border border-white/15"
                  />
                )}
                <Icon className="w-3.5 h-3.5 relative z-10 text-cyan-300" />
                <span className="relative z-10">{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="hidden xl:flex items-center gap-2 min-h-[30px]">
          <span className="text-[11px] text-slate-400">Try an error:</span>
          {scenarios.length === 0 ? (
            <span className="text-[11px] text-slate-500">Loading scenarios...</span>
          ) : (
            scenarios.map((sc) => (
              <button
                key={sc.id}
                onClick={() => handleTriggerScenario(sc.id)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.04] hover:bg-cyan-500/15 border border-white/10 hover:border-cyan-400/40 text-[11px] font-medium text-slate-200 hover:text-cyan-100 transition-all cursor-pointer"
              >
                <Play className="w-2.5 h-2.5 text-cyan-400 fill-current" />
                {sc.short_label || sc.title}
              </button>
            ))
          )}
        </div>
      </div>

      {/* Main Content */}
      <main className="flex-1 max-w-[1620px] w-full mx-auto px-4 lg:px-6 py-3 flex flex-col gap-3">
        {activeTab === 'command' && (
          <>
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 h-[600px] lg:h-[calc(100vh-225px)] lg:min-h-[520px] lg:max-h-[680px]">
              <div className="lg:col-span-7 h-full min-h-0 overflow-hidden">
                <OntologyGraph
                  nodes={snapshot?.nodes || []}
                  edges={snapshot?.edges || []}
                  violations={snapshot?.violations || []}
                  channelActions={channelActions}
                  selectedNodeId={selectedNodeId}
                  onSelectNode={setSelectedNodeId}
                />
              </div>
              <div className="lg:col-span-5 h-full min-h-0 overflow-hidden">
                <AgentWarRoom
                  incident={activeIncident}
                  activePhase={activePhase}
                  onApprove={handleApprove}
                  onOpenLauncher={() => setLauncherOpen(true)}
                  onOpenChannelMatrix={() => setActiveTab('channels')}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2.5">
              {(snapshot?.channels || []).map((ch) => {
                const act = channelActions.find((a) => a.channel_code === ch.code);
                const plain = CHANNEL_PLAIN_META[ch.code];
                const rawStatus = act ? act.status : ch.status;
                const isExec = rawStatus === 'EXECUTING';
                const isDone = rawStatus === 'COMPLETED' || rawStatus === 'MITIGATED_SYNCED';
                const isWait = rawStatus === 'AWAITING_APPROVAL';

                return (
                  <motion.button
                    key={ch.id}
                    whileHover={{ y: -2 }}
                    onClick={() => setActiveTab('channels')}
                    className={`rounded-xl p-3 text-left glass-panel transition-all cursor-pointer relative overflow-hidden ${
                      isExec
                        ? 'border-cyan-400/70 shadow-[0_0_20px_rgba(34,211,238,0.2)]'
                        : isDone
                        ? 'border-emerald-500/45'
                        : isWait
                        ? 'border-amber-500/55'
                        : ''
                    }`}
                  >
                    {isExec && (
                      <motion.div
                        className="absolute inset-x-0 top-0 h-0.5 bg-cyan-400"
                        animate={{ opacity: [0.3, 1, 0.3] }}
                        transition={{ duration: 0.7, repeat: Infinity }}
                      />
                    )}
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[10px] font-medium text-indigo-300 truncate">
                        {plain?.shortTag || ch.target_system}
                      </span>
                      {isDone && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
                    </div>
                    <div className="text-xs font-bold text-white truncate mt-0.5">
                      {plain?.plainName || ch.name}
                    </div>
                    <div
                      className={`text-[11px] font-medium mt-1 ${
                        isDone
                          ? 'text-emerald-300'
                          : isExec
                          ? 'text-cyan-300 animate-pulse'
                          : isWait
                          ? 'text-amber-300'
                          : 'text-slate-400'
                      }`}
                    >
                      {humanizeStatus(rawStatus)}
                    </div>
                  </motion.button>
                );
              })}
            </div>
          </>
        )}

        {activeTab === 'channels' && (
          <ChannelMatrix
            channels={snapshot?.channels || []}
            actions={channelActions}
            incidentTitle={activeIncident?.title}
          />
        )}

        {activeTab === 'studio' && (
          <OntologyStudio
            conforms={conforms}
            violations={snapshot?.violations || []}
            tripleCount={snapshot?.triple_count ?? 0}
            presetQueries={presetSparql}
            selectedModel={effectiveModel}
            apiKeyOverride={apiKeyOverride}
            baseUrlOverride={baseUrlOverride}
          />
        )}
      </main>

      <ScenarioLauncherModal
        open={launcherOpen}
        onClose={() => setLauncherOpen(false)}
        scenarios={scenarios}
        models={models}
        selectedModel={selectedModel}
        onSelectModel={setSelectedModel}
        mode={mode}
        onSelectMode={setMode}
        onTriggerScenario={handleTriggerScenario}
        onTriggerFreeText={handleTriggerFreeText}
      />

      <AgentCopilotDrawer
        open={copilotOpen}
        onClose={() => setCopilotOpen(false)}
        selectedModel={effectiveModel}
        apiKeyOverride={apiKeyOverride}
        baseUrlOverride={baseUrlOverride}
      />

      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: -12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            className="fixed top-16 right-4 z-50 px-4 py-2 rounded-xl bg-slate-900/95 border border-cyan-400/45 text-xs text-cyan-100 shadow-2xl backdrop-blur-xl pointer-events-none"
          >
            {toast}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
