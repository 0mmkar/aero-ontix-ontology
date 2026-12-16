import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  AlertTriangle,
  Bot,
  Cpu,
  FileText,
  Play,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import type { ExecutionMode, GeminiModelInfo, ScenarioPreset } from '../types';

interface ScenarioLauncherModalProps {
  open: boolean;
  onClose: () => void;
  scenarios: ScenarioPreset[];
  models: GeminiModelInfo[];
  selectedModel: string;
  onSelectModel: (m: string) => void;
  mode: ExecutionMode;
  onSelectMode: (m: ExecutionMode) => void;
  onTriggerScenario: (scenarioId: string) => void;
  onTriggerFreeText: (text: string) => void;
}

const SAMPLE_FREE_TEXT =
  'LINE MRO URGENT SNAG (FRA-B2): Flight Crew reported secondary channel fault on Collins Flight Control Computer S/N SN-AVN-77210 installed on A350-900 N350DL. Digital QA check indicates EASA Form 1 traceability hash mismatch. Assess blast radius, quarantine suspect unit, hold aircraft or swap serviceable FCC from stock, and update all channels.';

export const ScenarioLauncherModal: React.FC<ScenarioLauncherModalProps> = ({
  open,
  onClose,
  scenarios,
  models,
  selectedModel,
  onSelectModel,
  mode,
  onSelectMode,
  onTriggerScenario,
  onTriggerFreeText,
}) => {
  const [tab, setTab] = useState<'presets' | 'freetext'>('presets');
  const [freeText, setFreeText] = useState(SAMPLE_FREE_TEXT);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 16 }}
            transition={{ type: 'spring', stiffness: 320, damping: 28 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-3xl rounded-2xl glass-panel border border-cyan-500/35 shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between bg-slate-950/75">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-rose-500/15 border border-rose-500/40 flex items-center justify-center text-rose-400">
                  <Zap className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-display text-base font-bold text-white">
                    Fault Injection &amp; Agentic Mitigation Launcher
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Trigger an ontology-grounded spare-part anomaly and watch agents orchestrate
                    6-channel remediation.
                  </p>
                </div>
              </div>
              <button
                onClick={onClose}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-5 py-3 bg-slate-900/60 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-mono-tech text-slate-400 uppercase">
                  Governance Mode:
                </span>
                <div className="inline-flex rounded-lg p-0.5 bg-slate-950 border border-slate-800">
                  <button
                    onClick={() => onSelectMode('AUTONOMOUS')}
                    className={`px-3 py-1 rounded-md text-[11px] font-semibold transition-all cursor-pointer ${
                      mode === 'AUTONOMOUS'
                        ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/50'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Autonomous Sync
                  </button>
                  <button
                    onClick={() => onSelectMode('HITL_APPROVAL')}
                    className={`px-3 py-1 rounded-md text-[11px] font-semibold transition-all cursor-pointer ${
                      mode === 'HITL_APPROVAL'
                        ? 'bg-amber-500/20 text-amber-200 border border-amber-400/50'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    HITL Approval Gate
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <Cpu className="w-3.5 h-3.5 text-violet-400" />
                <select
                  value={selectedModel}
                  onChange={(e) => onSelectModel(e.target.value)}
                  className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1 text-xs text-cyan-200 font-mono-tech focus:outline-none focus:border-cyan-400"
                >
                  {models.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label} ({m.tier})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="px-5 pt-3 flex gap-2 border-b border-slate-800/80">
              <button
                onClick={() => setTab('presets')}
                className={`pb-2.5 px-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 ${
                  tab === 'presets'
                    ? 'border-cyan-400 text-cyan-200'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                Aerospace Fault Scenarios ({scenarios.length})
              </button>
              <button
                onClick={() => setTab('freetext')}
                className={`pb-2.5 px-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 ${
                  tab === 'freetext'
                    ? 'border-violet-400 text-violet-200'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                Free-Text Snag / AD Ingestion (LLM)
              </button>
            </div>

            <div className="p-5 max-h-[60vh] overflow-y-auto">
              {tab === 'presets' ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {scenarios.map((sc) => (
                    <motion.div
                      key={sc.id}
                      whileHover={{ y: -2, borderColor: 'rgba(56,189,248,0.5)' }}
                      className="rounded-xl bg-slate-900/75 border border-slate-800 p-4 flex flex-col justify-between transition-colors"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono-tech text-[10px] px-2 py-0.5 rounded bg-rose-500/15 text-rose-300 border border-rose-500/35">
                            {sc.severity}
                          </span>
                          <span className="font-mono-tech text-[10px] text-slate-400">
                            {sc.part_id}
                          </span>
                        </div>
                        <h4 className="text-sm font-bold text-white mt-2">{sc.title}</h4>
                        <p className="text-[11px] text-slate-300/90 mt-1.5 leading-relaxed">
                          {sc.summary}
                        </p>
                      </div>

                      <button
                        onClick={() => {
                          onTriggerScenario(sc.id);
                          onClose();
                        }}
                        className="mt-4 w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-white text-xs font-bold transition-all cursor-pointer shadow-lg"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        Inject &amp; Run Agents
                      </button>
                    </motion.div>
                  ))}
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex items-center gap-2 text-xs text-violet-200 bg-violet-950/35 border border-violet-500/30 rounded-xl p-3">
                    <Bot className="w-4 h-4 text-violet-400 shrink-0" />
                    <span>
                      Paste any unstructured MRO discrepancy, ACARS fault, or FAA/EASA bulletin.{' '}
                      <strong>OntoDetect</strong> will query the live RDF ontology via SPARQL,
                      resolve the exact part URI, assert SHACL violations, and mitigate across all 6
                      channels.
                    </span>
                  </div>

                  <textarea
                    value={freeText}
                    onChange={(e) => setFreeText(e.target.value)}
                    rows={5}
                    className="w-full rounded-xl bg-slate-950 border border-slate-700 p-3 text-xs text-slate-100 leading-relaxed focus:outline-none focus:border-violet-400"
                  />

                  <div className="flex justify-end">
                    <button
                      onClick={() => {
                        if (!freeText.trim()) return;
                        onTriggerFreeText(freeText);
                        onClose();
                      }}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-violet-600 to-cyan-600 hover:from-violet-500 hover:to-cyan-500 text-white text-xs font-bold cursor-pointer shadow-lg"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      Ingest via LLM &amp; Propagate Channels
                    </button>
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
