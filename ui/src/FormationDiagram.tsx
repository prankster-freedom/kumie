import type { Formation, FormationPattern } from './api';

// 6 つのマルチエージェント構成パターンの SVG 関係図（DTP-UI-031、Issue #67）。
// compact=true でウィザード内のミニ図解、compact=false でダッシュボード上のライブ構成図を描画する。

export interface DiagramNode {
  id: string;
  role: string;
  worktree?: string;
  assignee?: string;
  status?: string;
  missing?: boolean;
}

interface Props {
  pattern: FormationPattern;
  formation?: Formation;
  nodes?: DiagramNode[];
  compact?: boolean;
  selectedWorktree?: string | null;
  onSelectWorktree?: (worktree: string) => void;
}

function statusStyle(status?: string, missing?: boolean): { fill: string; stroke: string; dot: string } {
  if (missing) return { fill: '#fef3c7', stroke: '#d97706', dot: '#d97706' };
  switch (status) {
    case 'active':
      return { fill: '#ecfeff', stroke: '#0891b2', dot: '#06b6d4' };
    case 'review':
      return { fill: '#e0f2fe', stroke: '#0c4a6e', dot: '#0284c7' };
    case 'blocked':
      return { fill: '#fef2f2', stroke: '#dc2626', dot: '#ef4444' };
    case 'idle':
      return { fill: '#f8fafc', stroke: '#94a3b8', dot: '#94a3b8' };
    default:
      return { fill: '#f0f9ff', stroke: '#0c4a6e', dot: '#0ea5e9' };
  }
}

function trunc(s: string, max: number): string {
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

const DEFAULT_COMPACT_NODES: Record<FormationPattern, DiagramNode[]> = {
  orchestrator: [
    { id: 'lead', role: 'lead' },
    { id: 'search', role: 'search' },
    { id: 'code', role: 'code' },
    { id: 'tests', role: 'tests' },
  ],
  'maker-checker': [
    { id: 'maker', role: 'maker' },
    { id: 'checker', role: 'checker' },
  ],
  'map-reduce': [
    { id: 's1', role: 'shard-1' },
    { id: 's2', role: 'shard-2' },
    { id: 's3', role: 'shard-3' },
    { id: 'r', role: 'reducer' },
  ],
  handoff: [
    { id: 't', role: 'triage' },
    { id: 's1', role: 'spec-1' },
    { id: 's2', role: 'spec-2' },
  ],
  'shared-board': [
    { id: 'ui', role: 'ui' },
    { id: 'api', role: 'api' },
    { id: 'db', role: 'db' },
    { id: 'logs', role: 'logs' },
  ],
  debate: [
    { id: 'a', role: 'debater-a' },
    { id: 'b', role: 'debater-b' },
    { id: 'j', role: 'judge' },
  ],
};

export function FormationDiagram({ pattern, formation, nodes, compact = false, selectedWorktree, onSelectWorktree }: Props) {
  const list = nodes && nodes.length > 0 ? nodes : DEFAULT_COMPACT_NODES[pattern];
  const w = compact ? 220 : 520;
  const h = compact ? 76 : 118;
  const markerId = `arrow-${pattern}-${formation?.id ?? 'mini'}`;

  const renderNode = (node: DiagramNode, cx: number, cy: number, nw: number, nh: number, highlight = false) => {
    const st = statusStyle(node.status, node.missing);
    const isSelected = Boolean(node.worktree && node.worktree === selectedWorktree);
    const clickable = Boolean(!compact && node.worktree && onSelectWorktree);
    return (
      <g
        key={node.id}
        transform={`translate(${cx - nw / 2}, ${cy - nh / 2})`}
        onClick={clickable ? () => onSelectWorktree?.(node.worktree!) : undefined}
        className={clickable ? 'cursor-pointer' : undefined}
        data-testid={compact ? undefined : `diagram-node-${node.role}`}
      >
        <rect
          width={nw}
          height={nh}
          rx={6}
          fill={highlight ? '#0c4a6e' : st.fill}
          stroke={isSelected ? '#0284c7' : highlight ? '#0c4a6e' : st.stroke}
          strokeWidth={isSelected ? 2.2 : 1.2}
        />
        {!compact && (
          <circle cx={10} cy={nh / 2} r={3.2} fill={highlight ? '#38bdf8' : st.dot} />
        )}
        <text
          x={compact ? nw / 2 : 18}
          y={compact ? nh / 2 + 3.5 : node.assignee ? nh / 2 - 2 : nh / 2 + 4}
          textAnchor={compact ? 'middle' : 'start'}
          fontSize={compact ? 9.5 : 11}
          fontWeight={600}
          fill={highlight ? '#ffffff' : '#0f172a'}
          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
        >
          {trunc(node.role, compact ? 9 : 13)}
        </text>
        {!compact && node.assignee && (
          <text
            x={18}
            y={nh / 2 + 10}
            textAnchor="start"
            fontSize={9}
            fill={highlight ? '#bae6fd' : '#475569'}
          >
            {trunc(node.assignee, 14)}
          </text>
        )}
      </g>
    );
  };

  const nw = compact ? 54 : 108;
  const nh = compact ? 22 : 34;

  const spreadX = (count: number, pad = nw / 2 + 8): number[] => {
    if (count <= 1) return [w / 2];
    const span = Math.max(10, w - pad * 2);
    return Array.from({ length: count }, (_, i) => pad + (span * i) / (count - 1));
  };

  const renderPattern = () => {
    switch (pattern) {
      case 'orchestrator': {
        const lead = list.find((n) => n.role.toLowerCase().includes('lead') || n.role.toLowerCase().includes('boss')) ?? list[0]!;
        const workers = list.filter((n) => n.id !== lead.id);
        const topY = compact ? 16 : 24;
        const botY = compact ? 58 : 92;
        const xs = spreadX(workers.length);
        return (
          <>
            {workers.map((wk, i) => (
              <line
                key={`e-${wk.id}`}
                x1={w / 2}
                y1={topY + nh / 2}
                x2={xs[i]}
                y2={botY - nh / 2}
                stroke="#0284c7"
                strokeWidth={1.3}
                markerEnd={`url(#${markerId})`}
              />
            ))}
            {renderNode(lead, w / 2, topY, nw, nh, true)}
            {workers.map((wk, i) => renderNode(wk, xs[i]!, botY, nw, nh))}
          </>
        );
      }

      case 'maker-checker': {
        const maker = list[0]!;
        const checker = list[1] ?? { id: 'checker', role: 'checker' };
        const y = h / 2;
        const x1 = w * 0.25;
        const x2 = w * 0.75;
        const curve = compact ? 18 : 26;
        return (
          <>
            <path
              d={`M ${x1 + nw / 2} ${y - 4} Q ${w / 2} ${y - curve} ${x2 - nw / 2} ${y - 4}`}
              fill="none"
              stroke="#0284c7"
              strokeWidth={1.4}
              markerEnd={`url(#${markerId})`}
            />
            <path
              d={`M ${x2 - nw / 2} ${y + 4} Q ${w / 2} ${y + curve} ${x1 + nw / 2} ${y + 4}`}
              fill="none"
              stroke="#0891b2"
              strokeWidth={1.4}
              strokeDasharray="3 2"
              markerEnd={`url(#${markerId})`}
            />
            <text x={w / 2} y={y - curve + (compact ? 7 : 9)} textAnchor="middle" fontSize={compact ? 8 : 9.5} fill="#0c4a6e" fontWeight={600}>
              MAKE
            </text>
            <text x={w / 2} y={y + curve + (compact ? 2 : 3)} textAnchor="middle" fontSize={compact ? 8 : 9.5} fill="#0e7490" fontWeight={600}>
              CHECK / REDO
            </text>
            {renderNode(maker, x1, y, nw, nh)}
            {renderNode(checker, x2, y, nw, nh, true)}
          </>
        );
      }

      case 'map-reduce': {
        const reducer = list.find((n) => n.role.toLowerCase().includes('reduc') || n.role.toLowerCase().includes('combin')) ?? list[list.length - 1]!;
        const shards = list.filter((n) => n.id !== reducer.id);
        const topY = compact ? 16 : 24;
        const botY = compact ? 58 : 92;
        const xs = spreadX(shards.length);
        return (
          <>
            {shards.map((sh, i) => (
              <line
                key={`e-${sh.id}`}
                x1={xs[i]}
                y1={topY + nh / 2}
                x2={w / 2}
                y2={botY - nh / 2}
                stroke="#0284c7"
                strokeWidth={1.3}
                markerEnd={`url(#${markerId})`}
              />
            ))}
            {shards.map((sh, i) => renderNode(sh, xs[i]!, topY, nw, nh))}
            {renderNode(reducer, w / 2, botY, nw, nh, true)}
          </>
        );
      }

      case 'handoff': {
        const y = compact ? h / 2 - 4 : h / 2 - 6;
        const stepNw = compact ? Math.min(54, Math.floor((w - 28) / Math.max(1, list.length))) : Math.min(112, Math.floor((w - 48) / Math.max(1, list.length)));
        const xs = spreadX(list.length, stepNw / 2 + 8);
        const hops = formation?.config.maxHops ?? 5;
        return (
          <>
            {list.slice(0, -1).map((node, i) => (
              <line
                key={`e-${node.id}`}
                x1={xs[i]! + stepNw / 2}
                y1={y}
                x2={xs[i + 1]! - stepNw / 2 - 2}
                y2={y}
                stroke="#0891b2"
                strokeWidth={1.4}
                markerEnd={`url(#${markerId})`}
              />
            ))}
            {list.map((node, i) => renderNode(node, xs[i]!, y, stepNw, nh))}
            <text x={w / 2} y={h - (compact ? 5 : 10)} textAnchor="middle" fontSize={compact ? 8.5 : 10} fill="#0e7490" fontWeight={600}>
              同時稼働 1 エージェント ・ max {hops} hops
            </text>
          </>
        );
      }

      case 'shared-board': {
        const boardX = w / 2;
        const boardY = h / 2;
        const boardW = compact ? 52 : 96;
        const boardH = compact ? 22 : 30;
        const half = Math.ceil(list.length / 2);
        const left = list.slice(0, half);
        const right = list.slice(half);
        const leftX = compact ? 34 : 74;
        const rightX = w - (compact ? 34 : 74);
        const placeY = (count: number) =>
          count <= 1 ? [h / 2] : Array.from({ length: count }, (_, i) => (compact ? 18 : 26) + ((h - (compact ? 36 : 52)) * i) / (count - 1));
        const leftYs = placeY(left.length);
        const rightYs = placeY(right.length);
        return (
          <>
            {left.map((n, i) => (
              <line
                key={`l-${n.id}`}
                x1={leftX + nw / 2}
                y1={leftYs[i]}
                x2={boardX - boardW / 2}
                y2={boardY}
                stroke="#06b6d4"
                strokeWidth={1.3}
                strokeDasharray="3 2"
              />
            ))}
            {right.map((n, i) => (
              <line
                key={`r-${n.id}`}
                x1={rightX - nw / 2}
                y1={rightYs[i]}
                x2={boardX + boardW / 2}
                y2={boardY}
                stroke="#06b6d4"
                strokeWidth={1.3}
                strokeDasharray="3 2"
              />
            ))}
            <g transform={`translate(${boardX - boardW / 2}, ${boardY - boardH / 2})`}>
              <rect width={boardW} height={boardH} rx={6} fill="#0e7490" stroke="#0891b2" strokeWidth={1.4} />
              <text x={boardW / 2} y={boardH / 2 + 3.5} textAnchor="middle" fontSize={compact ? 9 : 11} fontWeight={700} fill="#ffffff">
                BOARD
              </text>
            </g>
            {left.map((n, i) => renderNode(n, leftX, leftYs[i]!, nw, nh))}
            {right.map((n, i) => renderNode(n, rightX, rightYs[i]!, nw, nh))}
          </>
        );
      }

      case 'debate': {
        const judge = list.find((n) => n.role.toLowerCase().includes('judge')) ?? list[list.length - 1]!;
        const debaters = list.filter((n) => n.id !== judge.id);
        const topY = compact ? 16 : 24;
        const botY = compact ? 58 : 92;
        const xs = spreadX(debaters.length, compact ? 42 : 96);
        return (
          <>
            {debaters.length >= 2 && (
              <line
                x1={xs[0]! + nw / 2}
                y1={topY}
                x2={xs[xs.length - 1]! - nw / 2}
                y2={topY}
                stroke="#d97706"
                strokeWidth={1.2}
                strokeDasharray="3 2"
              />
            )}
            {debaters.map((d, i) => (
              <line
                key={`e-${d.id}`}
                x1={xs[i]}
                y1={topY + nh / 2}
                x2={w / 2}
                y2={botY - nh / 2}
                stroke="#0284c7"
                strokeWidth={1.3}
                markerEnd={`url(#${markerId})`}
              />
            ))}
            {debaters.map((d, i) => renderNode(d, xs[i]!, topY, nw, nh))}
            {renderNode(judge, w / 2, botY, nw, nh, true)}
          </>
        );
      }
    }
  };

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      className={compact ? 'h-[64px] w-full' : 'h-[118px] w-full max-w-[560px]'}
      role="img"
      aria-label={`${pattern} パターン関係図`}
      data-testid={compact ? `mini-diagram-${pattern}` : `formation-diagram-${formation?.id ?? pattern}`}
    >
      <defs>
        <marker id={markerId} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
          <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="#0284c7" />
        </marker>
      </defs>
      {renderPattern()}
    </svg>
  );
}
