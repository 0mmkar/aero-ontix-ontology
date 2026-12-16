import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  AlertOctagon,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cpu,
  GitBranch,
  Loader2,
  Play,
  Radar,
  ShieldCheck,
  Sparkles,
  Users,
  XCircle,
} from 'lucide-react';
import type { AgentStepTrace, IncidentRecord } from '../types';
import { AnimatedCounter } from './AnimatedCounter';

interface AgentWarRoomProps {
  incident: IncidentRecord | null;
  activePhase: string | null;
  onApprove: (approved: boolean, note?: string) => void;
  onOpenLauncher: () => void;
  onOpenChannelMatrix: () => void;
}

const STAGES = [
  { id: 'OntoDetect', label: '1. Spot Error', sub: 'AI Inspector', icon: Radar },
  { id: 'BlastRadius', label: '2. Find Impact', sub: 'Link Scanner', icon: GitBranch },
  { id: 'MitigationArchitect', label: '3. Plan Fixes', sub: 'Action Planner', icon: Cpu },
  { id: 'ChannelVerifier', label: '4. Sync 6 Systems', sub: 'Fix & Verify', icon: ShieldCheck },
];

const AGENT_FRIENDLY: Record<string, { label: string; color: string }> = {
  OntoDetect: { label: 'AI Inspector', color: 'text-rose-300 border-rose-500/35 bg-rose-500/12' },
  BlastRadius: { label: 'Impact Scanner', color: 'text-amber-300 border-amber-500/35 bg-amber-500/12' },
  MitigationArchitect: { label: 'Fix Planner', color: 'text-violet-300 border-violet-500/35 bg-violet-500/12' },
  ChannelVerifier: { label: 'System Sync & QA', color: 'text-emerald-300 border-emerald-500/35 bg-emerald-500/12' },
  HumanEngineer: { label: 'Engineer Sign-Off', color: 'text-cyan-300 border-cyan-500/35 bg-cyan-500/12' },
  Orchestrator: { label: 'System Alert', color: 'text-rose-300 border-rose-500/35 bg-rose-500/12' },
};

const TOOL_FRIENDLY: Record<string, string> = {
  list_fleet_inventory: 'Scanned Fleet & Parts',
  inspect_entity: 'Checked Item Details',
  assert_anomaly_and_validate: 'Logged Fault & Checked Safety Rules',
  run_sparql: 'Queried Knowledge Graph',
  traverse_blast_radius: 'Traced Connected Planes & Stock',
  find_alternates: 'Found Clean Replacement Part',
  run_shacl_audit: 'Verified All Safety Rules Pass',
  inspect_post_state: 'Confirmed Final Status',
  'channel.erp_inventory': 'Warehouse & Stock',
  'channel.flight_ops': 'Flight Dispatch',
  'channel.maint_execution': 'Maintenance Crew',
  'channel.supply_chain': 'Parts Suppliers',
  'channel.regulatory_qa': 'Aviation Safety (FAA)',
  'channel.crew_comms': 'Pilot & Ops Alerts',
};

function formatCleanDetail(raw: string): React.ReactNode {
  const cleaned = raw
    .replace(/\$\\rightarrow\$/g, '→')
    .replace(/\\rightarrow/g, '→')
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/`([^`]+)`/g, '$1');

  return cleaned.split('\n').map((line, li) => {
    const segments = line.split(/(\*\*[^*]+\*\*)/g);
    return (
      <span key={li} className="block">
        {segments.map((seg, si) =>
          seg.startsWith('**') && seg.endsWith('**') ? (
            <strong key={si} className="font-semibold text-white">
              {seg.slice(2, -2)}
            </strong>
          ) : (
            <React.Fragment key={si}>{seg}</React.Fragment>
          )
        )}
      </span>
    );
  });
}

function TraceItem({ trace }: { trace: AgentStepTrace }) {
  const [expanded, setExpanded] = useState(false);
  const hasPayload = Boolean(trace.tool_args || trace.tool_result);
  const agentMeta = AGENT_FRIENDLY[trace.agent_name] || {
    label: trace.agent_name,
    color: 'text-cyan-300 border-cyan-500/35 bg-cyan-500/12',
  };
  const friendlyTool = trace.tool_name ? TOOL_FRIENDLY[trace.tool_name] || trace.tool_name : null;

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
      className={`rounded-xl border p-3 transition-colors ${
        trace.event_type === 'verified'
          ? 'bg-emerald-950/35 border-emerald-500/40'
          : trace.event_type === 'warning'
          ? 'bg-rose-950/35 border-rose-500/40'
          : 'bg-[#0b1222]/85 border-white/8'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <span className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border ${agentMeta.color}`}>
            {agentMeta.label}
          </span>
          {friendlyTool && (
            <span className="px-2 py-0.5 rounded-md bg-white/5 text-cyan-200 border border-white/10 text-[10px]">
              {friendlyTool}
            </span>
          )}
        </div>
        {trace.duration_ms != null && (
          <span className="text-[10px] font-mono-tech text-slate-500 shrink-0">
            {trace.duration_ms}ms
          </span>
        )}
      </div>

      <h5 className="text-xs font-semibold text-white mt-1.5">{trace.title}</h5>
      <div className="text-[11px] text-slate-300/90 mt-1 leading-relaxed break-words space-y-0.5">
        {formatCleanDetail(trace.detail)}
      </div>

      {hasPayload && (
        <div className="mt-2">
          <button
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1 text-[10px] text-slate-400 hover:text-cyan-300 cursor-pointer"
          >
            {expanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
            {expanded ? 'Hide Technical Data' : 'View Technical Data'}
          </button>
          <AnimatePresence>
            {expanded && (
              <motion.pre
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                className="mt-1.5 p-2.5 rounded-lg bg-slate-950 border border-white/10 text-[10px] font-mono-tech text-cyan-100/90 overflow-x-auto max-h-44 overflow-y-auto"
              >
                {JSON.stringify(
                  {
                    ...(trace.tool_args ? { args: trace.tool_args } : {}),
                    ...(trace.tool_result !== undefined ? { result: trace.tool_result } : {}),
                  },
                  null,
                  2
                )}
              </motion.pre>
            )}
          </AnimatePresence>
        </div>
      )}
    </motion.div>
  );
}

export const AgentWarRoom: React.FC<AgentWarRoomProps> = ({
  incident,
  activePhase,
  onApprove,
  onOpenLauncher,
  onOpenChannelMatrix,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [engineerNote, setEngineerNote] = useState('');

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [incident?.agent_traces.length]);

  const currentStageIndex = getStageIndex(incident, activePhase);

  if (!incident) {
    return (
      <div className="h-full min-h-0 rounded-2xl glass-panel p-6 flex flex-col items-center justify-center text-center relative overflow-hidden">
        <div className="w-14 h-14 rounded-2xl bg-cyan-500/12 border border-cyan-400/35 flex items-center justify-center mb-4">
          <Bot className="w-7 h-7 text-cyan-300" />
        </div>

        <h3 className="font-display text-base font-bold text-white">
          AI Mitigation Assistant Ready
        </h3>
        <p className="text-xs text-slate-400 max-w-sm mt-2 leading-relaxed">
          All aircraft and spare parts currently pass every safety check. Pick any scenario above or
          click below to watch Gemini find connected impacts and coordinate fixes across all 6
          systems.
        </p>

        <motion.button
          whileHover={{ scale: 1.03 }}
          whileTap={{ scale: 0.97 }}
          onClick={onOpenLauncher}
          className="mt-5 inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-600 text-white text-xs font-semibold shadow-lg cursor-pointer"
        >
          <Play className="w-3.5 h-3.5 fill-current" />
          Simulate a Part Error
        </motion.button>
      </div>
    );
  }

  const blast = incident.blast_radius;
  const completedCount = incident.channel_actions.filter((a) => a.status === 'COMPLETED').length;

  const friendlyStatus =
    incident.status === 'VERIFIED_MITIGATED'
      ? 'Fixed & Verified'
      : incident.status === 'AWAITING_APPROVAL'
      ? 'Needs Approval'
      : incident.status === 'FAILED'
      ? 'Stopped'
      : 'AI Working...';

  return (
    <div className="h-full min-h-0 rounded-2xl glass-panel flex flex-col overflow-hidden">
      <div className="shrink-0 px-4 py-3 border-b border-white/10 bg-[#070c19]/90">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="w-4 h-4 text-violet-400 shrink-0" />
            <span className="text-xs font-bold text-white truncate">{incident.title}</span>
          </div>

          <span
            className={`px-2.5 py-0.5 rounded-full text-[10px] font-semibold shrink-0 border ${
              incident.status === 'VERIFIED_MITIGATED'
                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                : incident.status === 'AWAITING_APPROVAL'
                ? 'bg-amber-500/15 text-amber-300 border-amber-500/50 animate-pulse'
                : incident.status === 'FAILED'
                ? 'bg-rose-500/15 text-rose-300 border-rose-500/40'
                : 'bg-cyan-500/15 text-cyan-300 border-cyan-500/40'
            }`}
          >
            {friendlyStatus}
          </span>
        </div>

        <div className="mt-3 grid grid-cols-4 gap-1.5">
          {STAGES.map((st, idx) => {
            const Icon = st.icon;
            const isDone = incident.status === 'VERIFIED_MITIGATED' || currentStageIndex > idx;
            const isActive =
              incident.status !== 'VERIFIED_MITIGATED' &&
              incident.status !== 'FAILED' &&
              currentStageIndex === idx;

            return (
              <div
                key={st.id}
                className={`rounded-xl px-2.5 py-1.5 border transition-all ${
                  isDone
                    ? 'bg-emerald-950/40 border-emerald-500/35 text-emerald-200'
                    : isActive
                    ? 'bg-cyan-950/60 border-cyan-400/60 text-cyan-100'
                    : 'bg-white/[0.03] border-white/8 text-slate-500'
                }`}
              >
                <div className="flex items-center gap-1.5">
                  {isActive ? (
                    <Loader2 className="w-3 h-3 text-cyan-400 animate-spin shrink-0" />
                  ) : isDone ? (
                    <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
                  ) : (
                    <Icon className="w-3 h-3 shrink-0" />
                  )}
                  <span className="text-[10px] font-semibold truncate">{st.label}</span>
                </div>
                <div className="text-[9px] opacity-70 truncate mt-0.5">{st.sub}</div>
              </div>
            );
          })}
        </div>

        {blast && (
          <div className="mt-2.5 grid grid-cols-4 gap-1.5">
            <div className="rounded-xl bg-white/[0.03] border border-white/8 px-2.5 py-1.5">
              <div className="text-[9px] text-slate-400">Delay Cost Risk</div>
              <div className="text-xs font-bold font-mono-tech text-rose-300">
                <AnimatedCounter value={blast.estimated_aog_exposure_usd_hr} prefix="$" suffix="/hr" />
              </div>
            </div>
            <div className="rounded-xl bg-white/[0.03] border border-white/8 px-2.5 py-1.5">
              <div className="text-[9px] text-slate-400">Passengers</div>
              <div className="text-xs font-bold font-mono-tech text-amber-300 flex items-center gap-1">
                <Users className="w-3 h-3" />
                <AnimatedCounter value={blast.total_passengers_exposed} />
              </div>
            </div>
            <div className="rounded-xl bg-white/[0.03] border border-white/8 px-2.5 py-1.5">
              <div className="text-[9px] text-slate-400">Safety Issues</div>
              <div className="text-xs font-bold font-mono-tech text-cyan-300">
                {incident.shacl_violations_before.length} →{' '}
                <span
                  className={
                    incident.status === 'VERIFIED_MITIGATED' ? 'text-emerald-400' : 'text-rose-400'
                  }
                >
                  {incident.status === 'VERIFIED_MITIGATED'
                    ? incident.shacl_violations_after.length
                    : '?'}
                </span>
              </div>
            </div>
            <button
              onClick={onOpenChannelMatrix}
              className="rounded-xl bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-400/35 px-2.5 py-1.5 text-left transition-colors cursor-pointer"
            >
              <div className="text-[9px] text-indigo-300">Systems Fixed</div>
              <div className="text-xs font-bold font-mono-tech text-white">
                {completedCount}/{incident.channel_actions.length || 6} →
              </div>
            </button>
          </div>
        )}
      </div>

      <AnimatePresence>
        {incident.status === 'AWAITING_APPROVAL' && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="shrink-0 mx-3 mt-3 rounded-xl bg-amber-950/50 border border-amber-400/60 p-3.5"
          >
            <div className="flex items-start gap-2.5">
              <AlertOctagon className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
              <div className="flex-1 min-w-0">
                <div className="text-xs font-bold text-amber-200">
                  HITL Approval Gate: Dispatch 6-System Fixes?
                </div>
                <p className="text-[11px] text-amber-100/85 mt-0.5">
                  Prepared coordinated fixes across Warehouse, Dispatch, Maintenance, Suppliers,
                  Safety QA, and Pilot Alerts.
                </p>
                <input
                  type="text"
                  value={engineerNote}
                  onChange={(e) => setEngineerNote(e.target.value)}
                  placeholder="Optional engineer sign-off note..."
                  className="mt-2 w-full rounded-lg bg-slate-950/80 border border-amber-500/30 px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                />
                <div className="mt-2.5 flex items-center gap-2">
                  <button
                    onClick={() => onApprove(true, engineerNote)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold transition-colors cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Approve &amp; Execute
                  </button>
                  <button
                    onClick={() => onApprove(false, engineerNote)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-200 text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    Cancel
                  </button>
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-2.5">
        {incident.agent_traces.map((tr) => (
          <TraceItem key={tr.id} trace={tr} />
        ))}

        {incident.status !== 'VERIFIED_MITIGATED' &&
          incident.status !== 'FAILED' &&
          incident.status !== 'AWAITING_APPROVAL' && (
            <div className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-cyan-950/30 border border-cyan-500/25 text-xs text-cyan-200">
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0 text-cyan-400" />
              <span>AI is checking linked systems and coordinating repairs...</span>
            </div>
          )}
      </div>
    </div>
  );
};

function getStageIndex(incident: IncidentRecord | null, activePhase: string | null): number {
  if (!incident) return -1;
  if (incident.status === 'VERIFIED_MITIGATED') return 4;
  if (incident.status === 'AWAITING_APPROVAL') return 2;
  if (incident.status === 'MITIGATING') return 3;
  const idx = STAGES.findIndex((s) => s.id === activePhase);
  if (idx >= 0) return idx;
  const last = incident.agent_traces[incident.agent_traces.length - 1]?.agent_name;
  const fallback = STAGES.findIndex((s) => s.id === last);
  return fallback >= 0 ? fallback : 0;
}
