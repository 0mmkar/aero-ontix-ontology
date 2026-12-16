import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Database,
  FileWarning,
  Loader2,
  Plane,
  Radio,
  ShieldAlert,
  Truck,
  Wrench,
} from 'lucide-react';
import type { ChannelActionPlan, ChannelMeta } from '../types';

interface ChannelMatrixProps {
  channels: ChannelMeta[];
  actions: ChannelActionPlan[];
  incidentTitle?: string;
}

const CHANNEL_ICON: Record<string, React.ComponentType<{ className?: string }>> = {
  ERP_INVENTORY: Database,
  FLIGHT_OPS: Plane,
  MAINT_EXECUTION: Wrench,
  SUPPLY_CHAIN: Truck,
  REGULATORY_QA: FileWarning,
  CREW_COMMS: Radio,
};

export const ChannelMatrix: React.FC<ChannelMatrixProps> = ({
  channels,
  actions,
  incidentTitle,
}) => {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const actionByCode: Record<string, ChannelActionPlan> = {};
  actions.forEach((a) => {
    actionByCode[a.channel_code] = a;
  });

  const completed = actions.filter((a) => a.status === 'COMPLETED').length;

  return (
    <div className="space-y-4">
      <div className="rounded-2xl glass-panel p-5 relative overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-4 relative z-10">
          <div>
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-indigo-400 animate-pulse shadow-[0_0_10px_#818cf8]" />
              <span className="font-mono-tech text-[11px] uppercase tracking-widest text-indigo-300">
                Synchronized Enterprise Channel Bus
              </span>
            </div>
            <h2 className="font-display text-lg font-bold text-white mt-1">
              {incidentTitle
                ? `Active Multi-Channel Mitigation: ${incidentTitle}`
                : '6 Enterprise Channels Standing By for Semantic Propagation'}
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              A single spare-part ontology defect triggers coordinated state transitions across
              Inventory, Dispatch, Maintenance, Supply Chain, Regulatory QA, and Cockpit Comms.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <div className="px-4 py-2 rounded-xl bg-slate-950/80 border border-indigo-500/30 text-right">
              <div className="text-[10px] font-mono-tech text-slate-400 uppercase">
                Channel Sync Progress
              </div>
              <div className="text-lg font-bold font-mono-tech text-cyan-300">
                {completed} / {channels.length}{' '}
                <span className="text-xs text-slate-400 font-normal">Synced</span>
              </div>
            </div>
          </div>
        </div>

        <div className="mt-4 h-1.5 w-full rounded-full bg-slate-900 overflow-hidden relative">
          <motion.div
            className="h-full bg-gradient-to-r from-cyan-400 via-indigo-400 to-emerald-400"
            initial={{ width: '0%' }}
            animate={{
              width:
                actions.length > 0
                  ? `${Math.max(8, Math.round((completed / Math.max(channels.length, 1)) * 100))}%`
                  : '0%',
            }}
            transition={{ type: 'spring', stiffness: 120, damping: 20 }}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {channels.map((ch, idx) => {
          const act = actionByCode[ch.code];
          const Icon = CHANNEL_ICON[ch.code] || ShieldAlert;
          const isExecuting = act?.status === 'EXECUTING';
          const isCompleted = act?.status === 'COMPLETED';
          const isAwaiting = act?.status === 'AWAITING_APPROVAL';
          const isExpanded = expandedId === ch.code;

          return (
            <motion.div
              key={ch.id}
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: idx * 0.05 }}
              className={`rounded-2xl glass-panel overflow-hidden flex flex-col transition-all ${
                isExecuting
                  ? 'border-cyan-400/70 shadow-[0_0_28px_rgba(34,211,238,0.28)]'
                  : isCompleted
                  ? 'border-emerald-500/45 shadow-[0_0_24px_-6px_rgba(16,185,129,0.25)]'
                  : isAwaiting
                  ? 'border-amber-500/55'
                  : ''
              }`}
            >
              <div className="h-1 w-full bg-slate-900 relative overflow-hidden">
                {isExecuting && (
                  <motion.div
                    className="absolute inset-y-0 w-1/2 bg-gradient-to-r from-transparent via-cyan-400 to-transparent"
                    animate={{ x: ['-100%', '220%'] }}
                    transition={{ duration: 0.9, repeat: Infinity, ease: 'linear' }}
                  />
                )}
                {isCompleted && <div className="h-full w-full bg-emerald-400" />}
                {isAwaiting && <div className="h-full w-full bg-amber-400/70" />}
              </div>

              <div className="p-4 flex-1 flex flex-col">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center border ${
                        isCompleted
                          ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                          : isExecuting
                          ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-200'
                          : isAwaiting
                          ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                          : 'bg-slate-900/90 border-slate-700 text-indigo-300'
                      }`}
                    >
                      <Icon className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="text-[10px] font-mono-tech uppercase text-indigo-300">
                        {ch.target_system}
                      </div>
                      <h3 className="text-sm font-bold text-white leading-tight">{ch.name}</h3>
                    </div>
                  </div>

                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-mono-tech font-semibold border flex items-center gap-1 ${
                      isCompleted
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                        : isExecuting
                        ? 'bg-cyan-500/15 text-cyan-300 border-cyan-400/50'
                        : isAwaiting
                        ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                        : 'bg-slate-900 text-slate-400 border-slate-700'
                    }`}
                  >
                    {isExecuting && <Loader2 className="w-2.5 h-2.5 animate-spin" />}
                    {isCompleted && <CheckCircle2 className="w-2.5 h-2.5" />}
                    {act ? act.status : ch.status}
                  </span>
                </div>

                <div className="mt-2.5 flex items-center justify-between text-[11px] text-slate-400 font-mono-tech">
                  <span>Owner: {ch.owner}</span>
                  <span className="inline-flex items-center gap-1 text-slate-300">
                    <Clock className="w-3 h-3 text-cyan-400" />
                    SLA {ch.sla_seconds}s
                    {act?.latency_ms ? ` • ${act.latency_ms}ms` : ''}
                  </span>
                </div>

                {act ? (
                  <div className="mt-3 pt-3 border-t border-slate-800/80 flex-1 flex flex-col">
                    <div className="text-xs font-semibold text-cyan-200">{act.action_title}</div>
                    <p className="text-[11px] text-slate-300/90 mt-1 leading-relaxed flex-1">
                      {act.action_summary}
                    </p>

                    <div className="mt-3 flex items-center gap-1.5 text-[10px] font-mono-tech flex-wrap">
                      <span className="px-2 py-0.5 rounded bg-rose-950/60 border border-rose-500/30 text-rose-200">
                        {act.before_state}
                      </span>
                      <ArrowRight className="w-3 h-3 text-slate-500" />
                      <span className="px-2 py-0.5 rounded bg-emerald-950/60 border border-emerald-500/35 text-emerald-200">
                        {act.after_state}
                      </span>
                    </div>

                    <button
                      onClick={() => setExpandedId(isExpanded ? null : ch.code)}
                      className="mt-3 inline-flex items-center gap-1 text-[11px] font-mono-tech text-cyan-400 hover:text-cyan-300 cursor-pointer"
                    >
                      {isExpanded ? (
                        <ChevronDown className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5" />
                      )}
                      {isExpanded ? 'Hide Enterprise Payload' : 'Inspect Enterprise Payload & RDF Mutations'}
                    </button>

                    <AnimatePresence>
                      {isExpanded && (
                        <motion.pre
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          className="mt-2 p-2.5 rounded-xl bg-slate-950/90 border border-slate-800 text-[10px] font-mono-tech text-emerald-200/90 overflow-x-auto max-h-48 overflow-y-auto"
                        >
                          {JSON.stringify(act.payload, null, 2)}
                        </motion.pre>
                      )}
                    </AnimatePresence>
                  </div>
                ) : (
                  <div className="mt-4 pt-3 border-t border-slate-800/70 text-[11px] text-slate-500 font-mono-tech">
                    Connected to RDF Ontology Event Bus. Awaiting anomaly propagation...
                  </div>
                )}
              </div>
            </motion.div>
          );
        })}
      </div>
    </div>
  );
};
