import React, { useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Activity,
  AlertTriangle,
  Box,
  Building2,
  Cpu,
  FileCheck2,
  Layers,
  Plane,
  Radio,
  RotateCcw,
  ShieldAlert,
  Wrench,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { CHANNEL_PLAIN_META, humanizeNodeType, humanizeStatus } from '../humanize';
import type { ChannelActionPlan, GraphEdge, GraphNode, ShaclViolation } from '../types';

interface OntologyGraphProps {
  nodes: GraphNode[];
  edges: GraphEdge[];
  violations: ShaclViolation[];
  channelActions: ChannelActionPlan[];
  selectedNodeId: string | null;
  onSelectNode: (id: string | null) => void;
}

const VIEW_W = 1320;
const VIEW_H = 760;
const GROUP_HEADER = 20;
const GROUP_PADDING = 6;
const GROUP_GAP = 7;
const NODE_GAP = 5;

interface EntityGroup {
  type: string;
  label: string;
  nodes: GraphNode[];
}

interface GroupRegion {
  type: string;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
  count: number;
}

const TYPE_STYLE: Record<string, { accent: string; surface: string }> = {
  ErrorIncident: { accent: '#f43f5e', surface: 'rgba(69, 10, 26, 0.92)' },
  SparePart: { accent: '#38bdf8', surface: 'rgba(12, 25, 48, 0.92)' },
  Aircraft: { accent: '#34d399', surface: 'rgba(9, 32, 34, 0.92)' },
  FlightSchedule: { accent: '#a78bfa', surface: 'rgba(26, 18, 52, 0.9)' },
  PartLot: { accent: '#fbbf24', surface: 'rgba(40, 24, 12, 0.9)' },
  Certificate: { accent: '#2dd4bf', surface: 'rgba(10, 34, 38, 0.9)' },
  Supplier: { accent: '#94a3b8', surface: 'rgba(20, 28, 44, 0.92)' },
  Station: { accent: '#60a5fa', surface: 'rgba(15, 28, 56, 0.9)' },
  WorkOrder: { accent: '#f472b6', surface: 'rgba(45, 16, 40, 0.9)' },
  Channel: { accent: '#818cf8', surface: 'rgba(19, 22, 54, 0.94)' },
};

function NodeIcon({ type, className = 'w-4 h-4' }: { type: string; className?: string }) {
  switch (type) {
    case 'Aircraft':
      return <Plane className={className} />;
    case 'SparePart':
      return <Cpu className={className} />;
    case 'PartLot':
      return <Layers className={className} />;
    case 'Certificate':
      return <FileCheck2 className={className} />;
    case 'Supplier':
      return <Building2 className={className} />;
    case 'Station':
      return <Box className={className} />;
    case 'WorkOrder':
      return <Wrench className={className} />;
    case 'FlightSchedule':
      return <Activity className={className} />;
    case 'Channel':
      return <Radio className={className} />;
    case 'ErrorIncident':
      return <ShieldAlert className={className} />;
    default:
      return <Box className={className} />;
  }
}

function getFriendlyLabel(node: GraphNode): string {
  if (node.node_type === 'Channel') {
    const code = String(node.properties.channelCode || '');
    if (CHANNEL_PLAIN_META[code]) return CHANNEL_PLAIN_META[code].plainName;
  }
  if (node.node_type === 'Aircraft') {
    const tail = String(node.properties.tailNumber || node.id);
    const model = String(node.properties.aircraftModel || '').split(' ').slice(0, 2).join(' ');
    return `${tail} • ${model}`;
  }
  return node.label;
}

function computeCausalLayout(visibleNodes: GraphNode[], cardWidth: number, cardHeight: number) {
  const pos: Record<string, { x: number; y: number }> = {};
  const regions: GroupRegion[] = [];

  const groupsFor = (definitions: [string, string][]): EntityGroup[] =>
    definitions.map(([type, label]) => ({
      type,
      label,
      nodes: visibleNodes.filter((node) => node.node_type === type),
    })).filter((group) => group.nodes.length > 0);

  const provenanceGroups = groupsFor([
    ['ErrorIncident', 'Active Incidents'],
    ['Certificate', 'Safety Certificates'],
    ['PartLot', 'Manufacturing Lots'],
    ['Supplier', 'Manufacturers'],
  ]);
  const operationGroups = groupsFor([
    ['Aircraft', 'Aircraft'],
    ['FlightSchedule', 'Scheduled Flights'],
    ['WorkOrder', 'Maintenance Orders'],
    ['Station', 'MRO Stations'],
  ]);
  const col2Parts = visibleNodes.filter((node) => node.node_type === 'SparePart');
  const col4Channels = visibleNodes.filter((node) => node.node_type === 'Channel');

  const placedTypes = new Set([
    ...provenanceGroups.map((group) => group.type),
    ...operationGroups.map((group) => group.type),
    'SparePart', 'Channel',
  ]);
  const otherNodes = visibleNodes.filter((node) => !placedTypes.has(node.node_type));
  if (otherNodes.length) {
    operationGroups.push({ type: 'Other', label: 'Other Entities', nodes: otherNodes });
  }

  const minimumHeight = (groups: EntityGroup[]) => groups.reduce(
    (total, group) =>
      total + GROUP_HEADER + GROUP_PADDING + group.nodes.length * cardHeight
      + (group.nodes.length - 1) * NODE_GAP,
    Math.max(0, groups.length - 1) * GROUP_GAP,
  );
  const top = 50;
  const bottom = 42;
  const viewHeight = Math.max(
    VIEW_H,
    top + bottom + minimumHeight(provenanceGroups),
    top + bottom + minimumHeight(operationGroups),
    top + bottom + Math.max(col2Parts.length, col4Channels.length) * (cardHeight + NODE_GAP),
  );
  const availableHeight = viewHeight - top - bottom;

  const placeGroups = (groups: EntityGroup[], x: number) => {
    if (!groups.length) return;
    const extra = availableHeight - minimumHeight(groups);
    const memberGaps = groups.reduce((count, group) => count + group.nodes.length - 1, 0);
    const sectionGaps = groups.length - 1;
    const addedSpacing = extra / Math.max(1, memberGaps + sectionGaps);
    const nodeGap = NODE_GAP + addedSpacing;
    const groupGap = GROUP_GAP + addedSpacing;
    let y = top + (groups.length === 1 && memberGaps === 0 ? extra / 2 : 0);

    for (const group of groups) {
      const height = GROUP_HEADER + GROUP_PADDING
        + group.nodes.length * cardHeight + (group.nodes.length - 1) * nodeGap;
      regions.push({
        type: group.type,
        label: group.label,
        x: x - cardWidth / 2 - 9,
        y,
        width: cardWidth + 18,
        height,
        count: group.nodes.length,
      });
      group.nodes.forEach((node, index) => {
        pos[node.id] = {
          x,
          y: y + GROUP_HEADER + cardHeight / 2 + index * (cardHeight + nodeGap),
        };
      });
      y += height + groupGap;
    }
  };

  const placeSpread = (list: GraphNode[], x: number, yMin: number, yMax: number) => {
    if (list.length === 0) return;
    if (list.length === 1) {
      pos[list[0].id] = { x, y: Math.round((yMin + yMax) / 2) };
      return;
    }
    const step = (yMax - yMin) / (list.length - 1);
    list.forEach((n, idx) => {
      pos[n.id] = { x, y: Math.round(yMin + idx * step) };
    });
  };

  placeGroups(provenanceGroups, 165);
  placeSpread(col2Parts, 470, 95, viewHeight - 85);
  placeGroups(operationGroups, 795);
  placeSpread(col4Channels, 1135, 100, viewHeight - 90);

  return { positions: pos, regions, viewHeight };
}

export const OntologyGraph: React.FC<OntologyGraphProps> = ({
  nodes,
  edges,
  violations,
  channelActions,
  selectedNodeId,
  onSelectNode,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [draggingCanvas, setDraggingCanvas] = useState(false);
  const [dragOrigin, setDragOrigin] = useState({ x: 0, y: 0 });
  const [nodeOverrides, setNodeOverrides] = useState<Record<string, { x: number; y: number }>>({});
  const [draggingNode, setDraggingNode] = useState<string | null>(null);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [viewScope, setViewScope] = useState<'FOCUS' | 'ALL'>('FOCUS');

  const focusNodes = useMemo(() => {
    const hasActiveError = nodes.some(
      (n) => n.is_root_cause || n.in_blast_radius || n.node_type === 'ErrorIncident'
    );

    if (hasActiveError) {
      return nodes.filter(
        (n) =>
          n.in_blast_radius ||
          n.is_root_cause ||
          n.node_type === 'ErrorIncident' ||
          n.node_type === 'Channel' ||
          n.node_type === 'Aircraft' ||
          n.status === 'RESERVED_AOG'
      );
    }

    const installedPartIds = new Set(
      edges.filter((e) => e.predicate === 'installedOn').map((e) => e.source)
    );
    const activeLotIds = new Set(
      edges
        .filter((e) => e.predicate === 'belongsToLot' && installedPartIds.has(e.source))
        .map((e) => e.target)
    );

    return nodes.filter(
      (n) =>
        n.node_type === 'Aircraft' ||
        n.node_type === 'Channel' ||
        (n.node_type === 'SparePart' && installedPartIds.has(n.id)) ||
        (n.node_type === 'PartLot' && activeLotIds.has(n.id))
    );
  }, [nodes, edges]);

  const visibleNodes = useMemo(
    () => (viewScope === 'ALL' ? nodes : focusNodes),
    [viewScope, nodes, focusNodes]
  );

  const visibleNodeSet = useMemo(() => new Set(visibleNodes.map((n) => n.id)), [visibleNodes]);

  const visibleEdges = useMemo(() => {
    const direct = edges.filter((e) => visibleNodeSet.has(e.source) && visibleNodeSet.has(e.target));

    const hasIncidentEdge = direct.some((e) => e.predicate === 'propagatesToChannel');
    if (!hasIncidentEdge) {
      const channelNodes = visibleNodes.filter((n) => n.node_type === 'Channel');
      const aircraftNodes = visibleNodes.filter((n) => n.node_type === 'Aircraft');
      const synthetic: GraphEdge[] = [];
      if (aircraftNodes.length > 0) {
        channelNodes.forEach((ch, i) => {
          const ac = aircraftNodes[i % aircraftNodes.length];
          synthetic.push({
            id: `sync-${ac.id}-${ch.id}`,
            source: ac.id,
            target: ch.id,
            predicate: 'monitoredBy',
            label: 'monitored by',
            in_blast_radius: false,
            propagating: false,
          });
        });
      }
      return [...direct, ...synthetic];
    }

    return direct;
  }, [edges, visibleNodeSet, visibleNodes]);

  const compactCard = viewScope === 'ALL' && visibleNodes.length > 26;
  const cardWidth = compactCard ? 192 : 210;
  const cardHeight = compactCard ? 36 : 50;
  const layout = useMemo(
    () => computeCausalLayout(visibleNodes, cardWidth, cardHeight),
    [visibleNodes, cardWidth, cardHeight],
  );
  const { viewHeight } = layout;
  const getPos = (id: string) => nodeOverrides[id] || layout.positions[id] || { x: 640, y: viewHeight / 2 };

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId) || null,
    [nodes, selectedNodeId]
  );

  const channelActionById = useMemo(() => {
    const map: Record<string, ChannelActionPlan> = {};
    channelActions.forEach((a) => {
      map[a.channel_id] = a;
    });
    return map;
  }, [channelActions]);

  const hoveredNeighbors = useMemo(() => {
    if (!hoveredNodeId) return null;
    const set = new Set<string>([hoveredNodeId]);
    visibleEdges.forEach((e) => {
      if (e.source === hoveredNodeId) set.add(e.target);
      if (e.target === hoveredNodeId) set.add(e.source);
    });
    return set;
  }, [hoveredNodeId, visibleEdges]);

  const getSvgScale = () => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return 1;
    return Math.max(VIEW_W / rect.width, viewHeight / rect.height);
  };

  // Scroll wheel intentionally NOT zooming to keep the map stable during page scrolling
  const adjustZoom = (delta: number) => {
    setZoom((z) => Math.min(2.1, Math.max(0.65, Number((z + delta).toFixed(2)))));
  };

  const handleCanvasMouseDown = (e: React.MouseEvent) => {
    if (draggingNode) return;
    setDraggingCanvas(true);
    setDragOrigin({ x: e.clientX, y: e.clientY });
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    const viewScale = getSvgScale();
    if (draggingNode) {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const offsetX = (rect.width - VIEW_W / viewScale) / 2;
      const offsetY = (rect.height - viewHeight / viewScale) / 2;
      const svgX =
        VIEW_W / 2 + ((e.clientX - rect.left - offsetX) * viewScale - (VIEW_W / 2 + pan.x)) / zoom;
      const svgY =
        viewHeight / 2 + ((e.clientY - rect.top - offsetY) * viewScale - (viewHeight / 2 + pan.y)) / zoom;
      setNodeOverrides((prev) => ({ ...prev, [draggingNode]: { x: svgX, y: svgY } }));
      return;
    }
    if (draggingCanvas) {
      const dx = (e.clientX - dragOrigin.x) * viewScale;
      const dy = (e.clientY - dragOrigin.y) * viewScale;
      setDragOrigin({ x: e.clientX, y: e.clientY });
      setPan((p) => ({ x: p.x + dx, y: p.y + dy }));
    }
  };

  const handleMouseUp = () => {
    setDraggingCanvas(false);
    setDraggingNode(null);
  };

  const resetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setNodeOverrides({});
  };

  const violatedIds = useMemo(() => new Set(violations.map((v) => v.focus_node)), [violations]);

  return (
    <div className="h-full w-full min-h-0 overflow-hidden rounded-2xl glass-panel flex flex-col">
      {/* Graph Header */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-white/8 bg-[#070c19]/90">
        <div className="flex items-center gap-2.5">
          <span className="w-2 h-2 rounded-full bg-cyan-400 shadow-[0_0_8px_#22d3ee]" />
          <div>
            <span className="font-display text-xs font-semibold text-white">
              Live Connection Map
            </span>
            <span className="hidden sm:inline text-[11px] text-slate-400 ml-2">
              Batches &amp; Tags → Spare Parts → Aircraft → 6 Systems
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <div className="inline-flex p-0.5 rounded-lg bg-slate-950/90 border border-white/10">
            <button
              onClick={() => {
                setViewScope('FOCUS');
                setNodeOverrides({});
              }}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-all cursor-pointer ${
                viewScope === 'FOCUS'
                  ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/40'
                  : 'text-slate-400 hover:text-white border border-transparent'
              }`}
            >
              Smart Focus{focusNodes.length > 0 ? ` (${focusNodes.length})` : ''}
            </button>
            <button
              onClick={() => {
                setViewScope('ALL');
                setNodeOverrides({});
              }}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-all cursor-pointer ${
                viewScope === 'ALL'
                  ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/40'
                  : 'text-slate-400 hover:text-white border border-transparent'
              }`}
            >
              All Entities{nodes.length > 0 ? ` (${nodes.length})` : ''}
            </button>
          </div>

          <button
            onClick={() => adjustZoom(-0.15)}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 cursor-pointer"
            title="Zoom Out"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="text-[10px] font-mono-tech text-slate-300 w-9 text-center select-none">
            {Math.round(zoom * 100)}%
          </span>
          <button
            onClick={() => adjustZoom(0.15)}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 cursor-pointer"
            title="Zoom In"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={resetView}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 cursor-pointer"
            title="Center Graph"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Interactive SVG Canvas */}
      <div
        ref={containerRef}
        onMouseDown={handleCanvasMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        className="relative flex-1 min-h-0 w-full cursor-grab active:cursor-grabbing select-none overflow-hidden"
      >
        <svg viewBox={`0 0 ${VIEW_W} ${viewHeight}`} preserveAspectRatio="xMidYMid meet" className="w-full h-full">
          <defs>
            <filter id="glow-crimson" x="-40%" y="-40%" width="180%" height="180%">
              <feGaussianBlur stdDeviation="4" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
            <filter id="glow-cyan" x="-40%" y="-40%" width="180%" height="180%">
              <feGaussianBlur stdDeviation="3.5" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
            <linearGradient id="blast-edge-grad" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#f43f5e" />
              <stop offset="50%" stopColor="#fb923c" />
              <stop offset="100%" stopColor="#f43f5e" />
            </linearGradient>
            <linearGradient id="channel-beam-grad" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#38bdf8" />
              <stop offset="100%" stopColor="#34d399" />
            </linearGradient>
          </defs>

          <g
            transform={`translate(${VIEW_W / 2 + pan.x}, ${viewHeight / 2 + pan.y}) scale(${zoom}) translate(${-VIEW_W / 2}, ${-viewHeight / 2})`}
          >
            {/* Column Headers */}
            <text x={165} y={32} textAnchor="middle" fill="rgba(148,163,184,0.65)" fontSize={11} fontWeight={600} className="font-mono-tech uppercase">
              1. Batches, Safety &amp; Manufacturers
            </text>
            <text x={470} y={32} textAnchor="middle" fill="rgba(56,189,248,0.75)" fontSize={11} fontWeight={600} className="font-mono-tech uppercase">
              2. Flight Spare Parts
            </text>
            <text x={795} y={32} textAnchor="middle" fill="rgba(52,211,153,0.75)" fontSize={11} fontWeight={600} className="font-mono-tech uppercase">
              3. Aircraft, Flights &amp; Maintenance
            </text>
            <text x={1135} y={32} textAnchor="middle" fill="rgba(165,180,252,0.8)" fontSize={11} fontWeight={600} className="font-mono-tech uppercase">
              4. 6 Connected Systems
            </text>

            {/* Type-group enclosures sit behind the connections and stay non-interactive. */}
            {layout.regions.map((region) => {
              const accent = TYPE_STYLE[region.type]?.accent || '#94a3b8';
              return (
                <g key={region.type} pointerEvents="none">
                  <rect
                    x={region.x}
                    y={region.y}
                    width={region.width}
                    height={region.height}
                    rx={12}
                    fill={accent}
                    fillOpacity={0.035}
                    stroke={accent}
                    strokeOpacity={0.28}
                    strokeWidth={1}
                  />
                  <text
                    x={region.x + 10}
                    y={region.y + 13}
                    fill={accent}
                    fontSize={11}
                    fontWeight={700}
                    className="font-sans"
                  >
                    {region.label}
                  </text>
                  <text
                    x={region.x + region.width - 10}
                    y={region.y + 13}
                    fill={accent}
                    fillOpacity={0.65}
                    textAnchor="end"
                    fontSize={10}
                    className="font-mono-tech"
                  >
                    {region.count}
                  </text>
                </g>
              );
            })}

            {/* Curved Semantic Connections */}
            {visibleEdges.map((edge) => {
              const s = getPos(edge.source);
              const t = getPos(edge.target);
              const sameColumn = Math.abs(t.x - s.x) < 20;
              let d: string;
              if (sameColumn) {
                const dir = s.x >= 700 ? 1 : -1;
                const bow = Math.min(135, Math.max(68, Math.abs(t.y - s.y) * 0.38)) * dir;
                d = `M ${s.x} ${s.y} C ${s.x + bow} ${s.y}, ${t.x + bow} ${t.y}, ${t.x} ${t.y}`;
              } else {
                const dx = Math.abs(t.x - s.x) * 0.48;
                const c1x = s.x <= t.x ? s.x + dx : s.x - dx;
                const c2x = s.x <= t.x ? t.x - dx : t.x + dx;
                d = `M ${s.x} ${s.y} C ${c1x} ${s.y}, ${c2x} ${t.y}, ${t.x} ${t.y}`;
              }

              const isDimmed =
                hoveredNeighbors &&
                (!hoveredNeighbors.has(edge.source) || !hoveredNeighbors.has(edge.target));

              const isBlast = edge.in_blast_radius;
              const isProp = edge.propagating;

              let strokeColor = 'rgba(148, 163, 184, 0.22)';
              let strokeWidth = 1.5;
              if (edge.predicate === 'monitoredBy') {
                strokeColor = 'rgba(99, 102, 241, 0.16)';
                strokeWidth = 1.2;
              }
              if (isBlast) {
                strokeColor = 'url(#blast-edge-grad)';
                strokeWidth = 2.8;
              } else if (isProp) {
                strokeColor = 'url(#channel-beam-grad)';
                strokeWidth = 2.6;
              } else if (hoveredNeighbors && !isDimmed) {
                strokeColor = 'rgba(56, 189, 248, 0.85)';
                strokeWidth = 2.2;
              }

              return (
                <g key={edge.id} style={{ opacity: isDimmed ? 0.12 : 1, transition: 'opacity 180ms' }}>
                  <path
                    d={d}
                    fill="none"
                    stroke={strokeColor}
                    strokeWidth={strokeWidth}
                    strokeDasharray={edge.predicate === 'monitoredBy' ? '4 5' : undefined}
                    className={isBlast || isProp ? 'animate-dash-flow' : ''}
                    filter={isBlast ? 'url(#glow-crimson)' : isProp ? 'url(#glow-cyan)' : undefined}
                  />
                  {(isBlast || isProp) && (
                    <circle
                      r={4}
                      fill={isBlast ? '#fb7185' : '#34d399'}
                      filter={isBlast ? 'url(#glow-crimson)' : 'url(#glow-cyan)'}
                    >
                      <animateMotion dur={isProp ? '1.3s' : '1.8s'} repeatCount="indefinite" path={d} />
                    </circle>
                  )}
                </g>
              );
            })}

            {/* Nodes */}
            {visibleNodes.map((node) => {
              const { x, y } = getPos(node.id);
              const style = TYPE_STYLE[node.node_type] || TYPE_STYLE.SparePart;
              const hasViolation = violatedIds.has(node.id) || node.status === 'VIOLATION';
              const isChannel = node.node_type === 'Channel';
              const chAct = isChannel ? channelActionById[node.id] : undefined;
              const isChannelExecuting = chAct?.status === 'EXECUTING';
              const isChannelCompleted =
                chAct?.status === 'COMPLETED' || node.status === 'MITIGATED_SYNCED';

              const isDanger =
                node.is_root_cause ||
                hasViolation ||
                node.status === 'RECALLED' ||
                node.status === 'NON_CONFORMING' ||
                node.node_type === 'ErrorIncident';
              const isWarn =
                node.status === 'QUARANTINED' ||
                node.status === 'AOG_HOLD' ||
                node.status === 'PAUSED_DEFECT';

              let ring = style.accent;
              let fillBg = style.surface;
              if (isDanger) {
                ring = '#f43f5e';
                fillBg = 'rgba(69, 10, 26, 0.94)';
              } else if (isWarn) {
                ring = '#f59e0b';
                fillBg = 'rgba(54, 30, 8, 0.92)';
              } else if (
                isChannelCompleted ||
                node.status === 'RESERVED_AOG' ||
                node.status === 'SWAP_COMPLETED'
              ) {
                ring = '#10b981';
                fillBg = 'rgba(6, 48, 38, 0.92)';
              } else if (isChannelExecuting) {
                ring = '#38bdf8';
                fillBg = 'rgba(12, 42, 68, 0.95)';
              }

              const w = cardWidth;
              const h = cardHeight;
              const isSelected = selectedNodeId === node.id;
              const isDimmed = hoveredNeighbors && !hoveredNeighbors.has(node.id);

              const labelText = getFriendlyLabel(node);
              const statusText = humanizeStatus(isChannel && chAct ? chAct.status : node.status);

              return (
                <g
                  key={node.id}
                  transform={`translate(${x}, ${y})`}
                  style={{ opacity: isDimmed ? 0.2 : 1, transition: 'opacity 180ms', cursor: 'pointer' }}
                  onMouseEnter={() => setHoveredNodeId(node.id)}
                  onMouseLeave={() => setHoveredNodeId(null)}
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    setDraggingNode(node.id);
                    onSelectNode(node.id);
                  }}
                >
                  {(node.is_root_cause || hasViolation || isChannelExecuting) && (
                    <motion.rect
                      x={-w / 2 - 4}
                      y={-h / 2 - 4}
                      width={w + 8}
                      height={h + 8}
                      rx={16}
                      fill="none"
                      stroke={isChannelExecuting ? '#38bdf8' : '#f43f5e'}
                      strokeWidth={2}
                      initial={{ opacity: 0.85, scale: 0.96 }}
                      animate={{ opacity: 0, scale: 1.12 }}
                      transition={{ duration: 1.6, repeat: Infinity, ease: 'easeOut' }}
                    />
                  )}

                  <rect
                    x={-w / 2}
                    y={-h / 2}
                    width={w}
                    height={h}
                    rx={compactCard ? 10 : 14}
                    fill={fillBg}
                    stroke={isSelected ? '#ffffff' : ring}
                    strokeOpacity={isSelected ? 1 : isDanger || isChannelCompleted || node.in_blast_radius ? 0.9 : 0.45}
                    strokeWidth={isSelected ? 2.2 : isDanger || node.in_blast_radius ? 1.8 : 1.1}
                    filter={isDanger ? 'url(#glow-crimson)' : isChannelCompleted ? 'url(#glow-cyan)' : undefined}
                  />

                  <circle
                    cx={-w / 2 + (compactCard ? 18 : 24)}
                    cy={0}
                    r={compactCard ? 11 : 14}
                    fill="rgba(2, 6, 23, 0.7)"
                    stroke={ring}
                    strokeOpacity={0.55}
                    strokeWidth={1}
                  />
                  <foreignObject
                    x={-w / 2 + (compactCard ? 10 : 16)}
                    y={-8}
                    width={16}
                    height={16}
                  >
                    <div className="flex items-center justify-center" style={{ color: ring }}>
                      <NodeIcon type={node.node_type} className={compactCard ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
                    </div>
                  </foreignObject>

                  <text
                    x={-w / 2 + (compactCard ? 36 : 46)}
                    y={compactCard ? 3 : -4}
                    fill="#f8fafc"
                    fontSize={compactCard ? 10 : 11.5}
                    fontWeight={600}
                    className="font-sans"
                  >
                    {labelText.length > 24 ? `${labelText.slice(0, 23)}…` : labelText}
                  </text>
                  {!compactCard && (
                    <text
                      x={-w / 2 + 46}
                      y={12}
                      fill={ring}
                      fontSize={9.5}
                      fontWeight={600}
                      className="font-mono-tech"
                    >
                      {statusText}
                    </text>
                  )}
                </g>
              );
            })}
          </g>
        </svg>

        {/* Clean Legend */}
        <div className="absolute bottom-3 left-3 flex flex-wrap items-center gap-3 px-3 py-1.5 rounded-xl bg-[#070b16]/90 border border-white/10 text-[11px] text-slate-300 backdrop-blur-md">
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-rose-500 shadow-[0_0_8px_#f43f5e]" />
            Broken / Unsafe
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-amber-400" />
            Quarantined / Held
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-cyan-400" />
            Fixing Now
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-400" />
            Safe &amp; Updated
          </span>
        </div>

        {/* Slide-Over Detail Card */}
        <AnimatePresence>
          {selectedNode && (
            <motion.div
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 20 }}
              className="absolute top-3 right-3 w-80 max-h-[84%] overflow-y-auto rounded-2xl bg-[#080e1d]/95 border border-white/15 shadow-2xl p-4 backdrop-blur-xl z-20"
            >
              <div className="flex items-start justify-between gap-2 pb-3 border-b border-white/10">
                <div>
                  <span className="text-[10px] font-mono-tech uppercase tracking-wider text-cyan-400">
                    {humanizeNodeType(selectedNode.node_type)}
                  </span>
                  <h4 className="text-sm font-bold text-white leading-snug mt-0.5">
                    {getFriendlyLabel(selectedNode)}
                  </h4>
                  <span className="inline-block mt-1.5 px-2 py-0.5 rounded-md text-[10px] font-mono-tech bg-white/5 text-slate-200 border border-white/10">
                    {humanizeStatus(selectedNode.status)} • {selectedNode.id}
                  </span>
                </div>
                <button
                  onClick={() => onSelectNode(null)}
                  className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {violations.filter((v) => v.focus_node === selectedNode.id).length > 0 && (
                <div className="mt-3 p-2.5 rounded-xl bg-rose-950/60 border border-rose-500/40">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-300 mb-1">
                    <AlertTriangle className="w-3.5 h-3.5" /> Safety Rule Broken
                  </div>
                  {violations
                    .filter((v) => v.focus_node === selectedNode.id)
                    .map((v, i) => (
                      <p key={i} className="text-[11px] text-rose-100 leading-relaxed">
                        {v.message}
                      </p>
                    ))}
                </div>
              )}

              <div className="mt-3 space-y-1.5">
                <div className="text-[10px] font-mono-tech uppercase text-slate-400">
                  Live Details
                </div>
                <div className="rounded-xl bg-slate-950/70 border border-white/8 divide-y divide-white/5">
                  {Object.entries(selectedNode.properties).map(([k, v]) => (
                    <div key={k} className="flex items-start justify-between px-3 py-2 text-[11px] gap-3">
                      <span className="text-slate-400 shrink-0">{k}</span>
                      <span className="font-mono-tech text-cyan-200 font-medium text-right break-words">
                        {String(v)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
};
