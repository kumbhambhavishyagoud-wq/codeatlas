import type { ArchEdge, ArchNode } from '../lib/types';

const LANE: Record<string, number> = { entry: 0, client: 1, server: 2, data: 3, external: 4 };
const CARD_W = 208;
const CARD_H = 112;
const GAP_X = 56;
const GAP_Y = 26;
const PAD_X = 24;
const TOP = 82;

const KIND: Record<string, { color: string; icon: string; name: string }> = {
  entry: { color: '#fbbf24', icon: '▶', name: 'Entry' },
  client: { color: '#38bdf8', icon: '▤', name: 'Client' },
  server: { color: '#a78bfa', icon: '⚙', name: 'Server' },
  data: { color: '#34d399', icon: '▦', name: 'Data' },
  external: { color: '#fb7185', icon: '◈', name: 'Service' },
};

const LANE_NAMES = ['Entry', 'Client', 'Server', 'Data', 'Services'];

interface Props {
  nodes: ArchNode[];
  edges: ArchEdge[];
  selected: string | null;
  onSelect: (id: string) => void;
}

export default function Flowchart({ nodes, edges, selected, onSelect }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [hover, setHover] = useState<string | null>(null);

  const W = PAD_X * 2 + 5 * CARD_W + 4 * GAP_X;

  const { pos, H, groups, maxRows } = useMemo(() => {
    const groups: ArchNode[][] = [[], [], [], [], []];
    for (const n of nodes) groups[LANE[n.kind] ?? 0].push(n);
    const maxRows = Math.max(1, ...groups.map((g) => g.length));
    const width = PAD_X * 2 + 5 * CARD_W + 4 * GAP_X;
    const height = TOP + maxRows * (CARD_H + GAP_Y) - GAP_Y + 34;
    const pos = new Map<string, { x: number; y: number }>();
    const contentH = maxRows * (CARD_H + GAP_Y) - GAP_Y;
    groups.forEach((g, li) => {
      const totalH = g.length * (CARD_H + GAP_Y) - GAP_Y;
      const startY = TOP + Math.max(0, (contentH - totalH) / 2);
      g.forEach((n, i) => {
        pos.set(n.id, { x: PAD_X + li * (CARD_W + GAP_X), y: startY + i * (CARD_H + GAP_Y) });
      });
    });
    return { pos, H: height, groups, maxRows };
  }, [nodes]);

  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const update = () => setScale(Math.min(1, Math.max(0.4, el.clientWidth / W)));
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [W]);

  if (!nodes.length) {
    return <div className="graph-empty">Upload code and the architecture map appears here.</div>;
  }

  const active = hover;

  const path = (e: ArchEdge) => {
    const a = pos.get(e.from);
    const b = pos.get(e.to);
    if (!a || !b) return '';
    const x1 = a.x + CARD_W;
    const y1 = a.y + CARD_H / 2;
    const x2 = b.x;
    const y2 = b.y + CARD_H / 2;
    const dx = Math.max(30, (x2 - x1) / 2);
    return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
  };

  return (
    <div className="graph-wrap" ref={wrap} style={{ height: Math.round(H * scale) }}>
      <div
        className="graph-scale"
        style={{ width: W, height: H, transform: `scale(${scale})` }}
      >
        <svg className="graph-edges" width={W} height={H} aria-hidden="true">
          <defs>
            <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M 0 0 L 10 5 L 0 10 z" fill="#64748b" />
            </marker>
            <marker id="arrow-hot" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M 0 0 L 10 5 L 0 10 z" fill="#38bdf8" />
            </marker>
          </defs>
          {LANE_NAMES.map((label, i) => (
            <g key={label}>
              <text x={PAD_X + i * (CARD_W + GAP_X)} y={44} className={`lane-label lane-${i}`}>
                {String(i + 1).padStart(2, '0')} · {label.toUpperCase()}
              </text>
              <line
                x1={PAD_X + i * (CARD_W + GAP_X)}
                y1={54}
                x2={PAD_X + i * (CARD_W + GAP_X) + CARD_W}
                y2={54}
                className="lane-rule"
              />
            </g>
          ))}
          {edges.map((e) => {
            const on = !active || active === e.from || active === e.to;
            return (
              <g key={e.from + e.to} className={on ? 'edge on' : 'edge'}>
                <path d={path(e)} markerEnd={on && active ? 'url(#arrow-hot)' : 'url(#arrow)'} />
                <text className="edge-label">
                  <textPath href={`#${e.from}-${e.to}`} startOffset="50%" textAnchor="middle">
                    {e.label}
                  </textPath>
                </text>
                <path id={`${e.from}-${e.to}`} d={path(e)} className="edge-guide" />
              </g>
            );
          })}
        </svg>

        {nodes.map((n) => {
          const p = pos.get(n.id);
          if (!p) return null;
          const kind = KIND[n.kind] ?? KIND.entry;
          const on = !active || active === n.id;
          return (
            <button
              key={n.id}
              type="button"
              className={`arch-node kind-${n.kind}${selected === n.id ? ' selected' : ''}${on ? '' : ' dim'}`}
              style={{
                left: p.x,
                top: p.y,
                width: CARD_W,
                height: CARD_H,
                borderTopColor: kind.color,
                boxShadow: selected === n.id ? `0 0 0 1px ${kind.color}, 0 14px 40px -18px ${kind.color}` : undefined,
              }}
              onClick={() => onSelect(n.id)}
              onMouseEnter={() => setHover(n.id)}
              onMouseLeave={() => setHover(null)}
            >
              <span className="arch-top">
                <span className="arch-icon" style={{ color: kind.color, borderColor: `${kind.color}55`, background: `${kind.color}18` }}>
                  {kind.icon}
                </span>
                <span className="arch-kind">{kind.name}</span>
                <span className="arch-count">{n.files.length || (n.kind === 'external' ? 'SDK' : '')}</span>
              </span>
              <span className="arch-title">{n.label}</span>
              <span className="arch-detail">{n.detail}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
