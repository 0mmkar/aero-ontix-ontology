import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  CheckCircle2,
  Code2,
  Database,
  Play,
  ShieldAlert,
  Sparkles,
  Wand2,
} from 'lucide-react';
import { api } from '../api';
import type { PresetSparqlQuery, ShaclViolation } from '../types';

interface OntologyStudioProps {
  conforms: boolean;
  violations: ShaclViolation[];
  tripleCount: number;
  presetQueries: PresetSparqlQuery[];
  selectedModel: string;
  apiKeyOverride: string;
  baseUrlOverride: string;
}

export const OntologyStudio: React.FC<OntologyStudioProps> = ({
  conforms,
  violations,
  tripleCount,
  presetQueries,
  selectedModel,
  apiKeyOverride,
  baseUrlOverride,
}) => {
  const [sparql, setSparql] = useState(
    presetQueries[0]?.query ||
      `PREFIX aero: <http://aero-ontix.io/ontology#>\nSELECT ?serial ?partName ?status WHERE {\n  ?p a aero:SparePart ; aero:serialNumber ?serial ; aero:partName ?partName ; aero:partStatus ?status .\n}`
  );
  const [nlQuestion, setNlQuestion] = useState('');
  const [nlExplanation, setNlExplanation] = useState('');
  const [columns, setColumns] = useState<string[]>([]);
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [elapsedMs, setElapsedMs] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadingSparql, setLoadingSparql] = useState(false);
  const [loadingNl, setLoadingNl] = useState(false);

  const [turtleTab, setTurtleTab] = useState<'ontology' | 'shacl'>('ontology');
  const [ontologyTtl, setOntologyTtl] = useState('');
  const [shaclTtl, setShaclTtl] = useState('');

  useEffect(() => {
    if (presetQueries.length > 0 && !sparql.trim()) {
      setSparql(presetQueries[0].query);
    }
  }, [presetQueries, sparql]);

  useEffect(() => {
    api
      .getTurtle()
      .then((res) => {
        setOntologyTtl(res.ontology_turtle);
        setShaclTtl(res.shacl_turtle);
      })
      .catch(() => {});
  }, [tripleCount]);

  const executeSparql = async (q?: string) => {
    const queryToRun = q ?? sparql;
    setLoadingSparql(true);
    setError(null);
    try {
      const res = await api.runSparql(queryToRun);
      setColumns(res.columns || []);
      setRows(res.rows || []);
      setElapsedMs(res.elapsed_ms);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Query error');
    } finally {
      setLoadingSparql(false);
    }
  };

  useEffect(() => {
    executeSparql();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleNlToSparql = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nlQuestion.trim()) return;
    setLoadingNl(true);
    setError(null);
    try {
      const res = await api.nlToSparql(nlQuestion, selectedModel, apiKeyOverride, baseUrlOverride);
      setSparql(res.sparql);
      setNlExplanation(res.explanation);
      if (res.result.error) {
        setError(res.result.error);
      } else {
        setColumns(res.result.columns || []);
        setRows(res.result.rows || []);
        setElapsedMs(res.result.elapsed_ms ?? null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to compile SPARQL');
    } finally {
      setLoadingNl(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
      <div className="lg:col-span-7 space-y-4">
        <div className="rounded-2xl glass-panel p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Database className="w-4 h-4 text-cyan-400" />
              <h3 className="font-display text-sm font-bold text-white">
                Natural Language → SPARQL Studio
              </h3>
            </div>
            <span className="text-[11px] font-mono-tech text-slate-400">
              {tripleCount} live triples
            </span>
          </div>

          <form onSubmit={handleNlToSparql} className="flex gap-2">
            <div className="relative flex-1">
              <Sparkles className="w-3.5 h-3.5 text-violet-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={nlQuestion}
                onChange={(e) => setNlQuestion(e.target.value)}
                placeholder="Ask anything: e.g. 'Find all spare parts in LOT-HYD-99B and their aircraft or station'"
                className="w-full rounded-xl bg-slate-950/90 border border-violet-500/35 pl-9 pr-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-violet-400"
              />
            </div>
            <button
              type="submit"
              disabled={loadingNl}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              <Wand2 className="w-3.5 h-3.5" />
              {loadingNl ? 'Compiling...' : 'AI SPARQL'}
            </button>
          </form>

          {nlExplanation && (
            <div className="px-3 py-2 rounded-lg bg-violet-950/35 border border-violet-500/30 text-[11px] text-violet-200">
              {nlExplanation}
            </div>
          )}

          <div className="flex flex-wrap gap-1.5">
            {presetQueries.map((pq) => (
              <button
                key={pq.id}
                onClick={() => {
                  setSparql(pq.query);
                  executeSparql(pq.query);
                }}
                className="px-2.5 py-1 rounded-lg bg-slate-900/90 hover:bg-slate-800 border border-slate-700/80 text-[11px] text-cyan-200 transition-colors cursor-pointer"
              >
                {pq.title}
              </button>
            ))}
          </div>

          <textarea
            value={sparql}
            onChange={(e) => setSparql(e.target.value)}
            rows={7}
            spellCheck={false}
            className="w-full rounded-xl bg-slate-950 border border-slate-800 p-3 font-mono-tech text-[11px] text-cyan-100 focus:outline-none focus:border-cyan-500/50"
          />

          <div className="flex items-center justify-between">
            <span className="text-[11px] font-mono-tech text-slate-400">
              {elapsedMs !== null && `Returned ${rows.length} rows in ${elapsedMs}ms`}
            </span>
            <button
              onClick={() => executeSparql()}
              disabled={loadingSparql}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-bold transition-colors cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              {loadingSparql ? 'Running...' : 'Run SPARQL'}
            </button>
          </div>

          {error && (
            <div className="p-2.5 rounded-lg bg-rose-950/60 border border-rose-500/40 text-xs text-rose-200 font-mono-tech">
              {error}
            </div>
          )}

          {columns.length > 0 && (
            <div className="space-y-1">
              {columns.length > 5 && (
                <div className="text-[10px] font-mono-tech text-slate-400 text-right">
                  {columns.length} columns — scroll sideways inside table →
                </div>
              )}
              <div className="overflow-x-auto rounded-xl border border-slate-800 max-h-72">
                <table className="w-full text-left border-collapse text-[11px] font-mono-tech">
                  <thead className="bg-slate-900 text-cyan-300 sticky top-0">
                    <tr>
                      {columns.map((c) => (
                        <th key={c} className="px-2.5 py-2 border-b border-slate-800 font-semibold whitespace-nowrap">
                          ?{c}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70 bg-slate-950/70">
                    {rows.map((r, i) => (
                      <tr key={i} className="hover:bg-slate-900/60">
                        {columns.map((c) => (
                          <td key={c} className="px-2.5 py-1.5 text-slate-200 whitespace-nowrap">
                            {r[c] !== null && r[c] !== undefined ? String(r[c]) : '—'}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="lg:col-span-5 space-y-4">
        <motion.div
          layout
          className={`rounded-2xl p-4 ${conforms ? 'glass-panel' : 'glass-panel-danger'}`}
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              {conforms ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-400" />
              ) : (
                <ShieldAlert className="w-5 h-5 text-rose-400 animate-pulse" />
              )}
              <div>
                <h3 className="font-display text-sm font-bold text-white">
                  Live pyshacl Airworthiness Gate
                </h3>
                <p className="text-[11px] text-slate-400">
                  {conforms
                    ? '0 SHACL constraint violations across fleet & rotables.'
                    : `${violations.length} active semantic constraint violation(s) detected!`}
                </p>
              </div>
            </div>
            <span
              className={`px-2.5 py-1 rounded-full text-[10px] font-mono-tech font-bold border ${
                conforms
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                  : 'bg-rose-500/20 text-rose-200 border-rose-500/50'
              }`}
            >
              {conforms ? 'CONFORMS' : 'NON-CONFORMANT'}
            </span>
          </div>

          {violations.length > 0 && (
            <div className="mt-3 space-y-2 max-h-44 overflow-y-auto">
              {violations.map((v, idx) => (
                <div
                  key={idx}
                  className="p-2.5 rounded-xl bg-rose-950/60 border border-rose-500/35 text-[11px]"
                >
                  <div className="font-mono-tech text-rose-300 font-semibold">
                    {v.shape_name} → {v.focus_node}
                  </div>
                  <div className="text-rose-100/90 mt-0.5">{v.message}</div>
                </div>
              ))}
            </div>
          )}
        </motion.div>

        <div className="rounded-2xl glass-panel p-4 flex flex-col">
          <div className="flex items-center justify-between mb-2.5">
            <div className="flex items-center gap-2">
              <Code2 className="w-4 h-4 text-cyan-400" />
              <span className="font-display text-sm font-bold text-white">
                Live RDF Turtle &amp; SHACL Source
              </span>
            </div>
            <div className="flex items-center gap-1">
              <button
                onClick={() => setTurtleTab('ontology')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-mono-tech cursor-pointer ${
                  turtleTab === 'ontology'
                    ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/40'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                aerospace_parts.ttl
              </button>
              <button
                onClick={() => setTurtleTab('shacl')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-mono-tech cursor-pointer ${
                  turtleTab === 'shacl'
                    ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/40'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                shacl_constraints.ttl
              </button>
            </div>
          </div>

          <pre className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-[10px] font-mono-tech text-cyan-100/85 overflow-auto h-80 leading-relaxed">
            {turtleTab === 'ontology' ? ontologyTtl : shaclTtl}
          </pre>
        </div>
      </div>
    </div>
  );
};
