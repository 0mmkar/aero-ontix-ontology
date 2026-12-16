import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Bot, Loader2, Send, Sparkles, Terminal, X } from 'lucide-react';
import { api } from '../api';

interface AgentCopilotDrawerProps {
  open: boolean;
  onClose: () => void;
  selectedModel: string;
  apiKeyOverride: string;
  baseUrlOverride: string;
}

interface ChatMsg {
  role: 'user' | 'model';
  content: string;
  toolCalls?: Array<{ tool: string; args: Record<string, unknown>; result: unknown }>;
}

const SUGGESTIONS = [
  'Audit all installed parts and check current SHACL compliance.',
  'Which spare parts share LOT-HYD-99B and what flights are exposed?',
  'Find clean alternate spares and check station availability.',
];

export const AgentCopilotDrawer: React.FC<AgentCopilotDrawerProps> = ({
  open,
  onClose,
  selectedModel,
  apiKeyOverride,
  baseUrlOverride,
}) => {
  const [messages, setMessages] = useState<ChatMsg[]>([
    {
      role: 'model',
      content:
        'AERO-ONTIX Copilot online. Ask me anything about fleet spare-part genealogy, FAA 8130-3 / EASA Form 1 certificates, SHACL violations, or blast-radius exposure—I query the live RDF ontology directly.',
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);

  const sendMessage = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || loading) return;

    const nextHistory = [...messages, { role: 'user' as const, content: trimmed }];
    setMessages(nextHistory);
    setInput('');
    setLoading(true);

    try {
      const res = await api.copilotChat({
        message: trimmed,
        history: messages.map((m) => ({ role: m.role, content: m.content })),
        model: selectedModel,
        api_key_override: apiKeyOverride || undefined,
        base_url_override: baseUrlOverride || undefined,
      });
      setMessages((prev) => [
        ...prev,
        { role: 'model', content: res.reply, toolCalls: res.tool_calls },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          role: 'model',
          content: `Error querying Copilot: ${err instanceof Error ? err.message : String(err)}`,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex justify-end bg-slate-950/60 backdrop-blur-sm"
          onClick={onClose}
        >
          <motion.div
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', stiffness: 320, damping: 32 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md h-full glass-panel border-l border-cyan-500/30 flex flex-col"
          >
            <div className="px-4 py-3.5 border-b border-slate-800 flex items-center justify-between bg-slate-950/80">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-violet-500/20 border border-violet-400/40 flex items-center justify-center text-violet-300">
                  <Bot className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-display text-sm font-bold text-white">
                    Ontology AI Copilot
                  </h3>
                  <p className="text-[10px] font-mono-tech text-cyan-300">
                    Grounded in RDF/SHACL • {selectedModel}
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

            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {messages.map((m, idx) => (
                <div
                  key={idx}
                  className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                      m.role === 'user'
                        ? 'bg-cyan-600/30 border border-cyan-400/40 text-cyan-50'
                        : 'bg-slate-900/90 border border-slate-800 text-slate-200'
                    }`}
                  >
                    {m.content}
                  </div>
                  {m.toolCalls && m.toolCalls.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1 max-w-[90%]">
                      {m.toolCalls.map((tc, i) => (
                        <span
                          key={i}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-950 border border-violet-500/30 text-[10px] font-mono-tech text-violet-300"
                        >
                          <Terminal className="w-2.5 h-2.5" />
                          {tc.tool}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}

              {loading && (
                <div className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-900/70 border border-violet-500/30 text-xs text-violet-300 font-mono-tech">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Querying RDF tools...
                </div>
              )}
            </div>

            <div className="px-4 py-2 border-t border-slate-800/80 flex flex-wrap gap-1.5 bg-slate-950/50">
              {SUGGESTIONS.map((s, i) => (
                <button
                  key={i}
                  onClick={() => sendMessage(s)}
                  className="text-[10px] px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 transition-colors cursor-pointer text-left"
                >
                  <Sparkles className="w-2.5 h-2.5 inline mr-1 text-violet-400" />
                  {s}
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendMessage(input);
              }}
              className="p-3 border-t border-slate-800 bg-slate-950/90 flex gap-2"
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask about parts, certificates, lots, or channels..."
                className="flex-1 rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
              />
              <button
                type="submit"
                disabled={loading}
                className="px-3.5 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-bold cursor-pointer"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
