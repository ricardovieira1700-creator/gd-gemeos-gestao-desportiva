import { useMemo, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";

export type BoardMarker = { id: string; kind: "home" | "away" | "ball" | "cone"; x: number; y: number; label?: string };
export type BoardStroke = { id: string; points: [number, number][]; color: string; dashed?: boolean };
export type TacticalBoardData = { markers: BoardMarker[]; strokes: BoardStroke[] };

const emptyBoard: TacticalBoardData = { markers: [], strokes: [] };
function parseBoard(value: string): TacticalBoardData {
  try {
    const parsed = JSON.parse(value) as Partial<TacticalBoardData>;
    return { markers: Array.isArray(parsed.markers) ? parsed.markers : [], strokes: Array.isArray(parsed.strokes) ? parsed.strokes : [] };
  } catch { return emptyBoard; }
}
function pointAt(event: ReactPointerEvent<SVGSVGElement>) {
  const rect = event.currentTarget.getBoundingClientRect();
  return [Math.max(0, Math.min(1000, ((event.clientX - rect.left) / rect.width) * 1000)), Math.max(0, Math.min(600, ((event.clientY - rect.top) / rect.height) * 600))] as [number, number];
}

export default function TacticalBoard({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const board = useMemo(() => parseBoard(value), [value]);
  const [tool, setTool] = useState<"move" | "draw" | "home" | "away" | "ball" | "cone" | "erase">("draw");
  const [color, setColor] = useState("#111111");
  const activeStroke = useRef<[number, number][] | null>(null);
  const movingMarker = useRef<string | null>(null);
  const [preview, setPreview] = useState<[number, number][] | null>(null);

  function commit(next: TacticalBoardData) { onChange(JSON.stringify(next)); }
  function pointerDown(event: React.PointerEvent<SVGSVGElement>) {
    const target = event.target as SVGElement;
    const markerId = target.closest("[data-marker-id]")?.getAttribute("data-marker-id") ?? null;
    if (markerId && tool === "erase") {
      commit({ ...board, markers: board.markers.filter((marker) => marker.id !== markerId) });
      return;
    }
    if (markerId && tool === "move") {
      movingMarker.current = markerId;
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }
    const point = pointAt(event);
    if (tool === "draw") {
      activeStroke.current = [point]; setPreview([point]); event.currentTarget.setPointerCapture(event.pointerId);
    } else if (["home", "away", "ball", "cone"].includes(tool)) {
      const kind = tool as BoardMarker["kind"];
      const n = board.markers.filter((marker) => marker.kind === kind).length + 1;
      commit({ ...board, markers: [...board.markers, { id: crypto.randomUUID(), kind, x: point[0], y: point[1], label: kind === "home" || kind === "away" ? String(n) : undefined }] });
    } else if (tool === "erase" && target.closest("[data-stroke-id]")) {
      const strokeId = target.closest("[data-stroke-id]")?.getAttribute("data-stroke-id");
      commit({ ...board, strokes: board.strokes.filter((stroke) => stroke.id !== strokeId) });
    }
  }
  function pointerMove(event: React.PointerEvent<SVGSVGElement>) {
    if (movingMarker.current) {
      const point = pointAt(event);
      commit({ ...board, markers: board.markers.map((marker) => marker.id === movingMarker.current ? { ...marker, x: point[0], y: point[1] } : marker) });
    } else if (activeStroke.current) {
      const point = pointAt(event);
      const points = [...activeStroke.current, point]; activeStroke.current = points; setPreview(points);
    }
  }
  function pointerUp() {
    if (activeStroke.current) {
      if (activeStroke.current.length > 1) commit({ ...board, strokes: [...board.strokes, { id: crypto.randomUUID(), points: activeStroke.current, color }] });
      activeStroke.current = null; setPreview(null);
    }
    movingMarker.current = null;
  }

  const tools: { id: typeof tool; label: string; icon: string }[] = [
    { id: "draw", label: "Seta e movimento", icon: "↗" }, { id: "home", label: "Jogador da equipa", icon: "1" },
    { id: "away", label: "Adversário", icon: "×" }, { id: "ball", label: "Bola", icon: "●" },
    { id: "cone", label: "Cone", icon: "△" }, { id: "move", label: "Mover peça", icon: "✥" }, { id: "erase", label: "Apagar peça ou seta", icon: "⌫" },
  ];
  return <div className="tactical-board-editor">
    <div className="tactical-board-tools" role="toolbar" aria-label="Ferramentas do quadro tático">
      {tools.map((item) => <button key={item.id} type="button" title={item.label} aria-label={item.label} aria-pressed={tool === item.id} className={tool === item.id ? "selected" : ""} onClick={() => setTool(item.id)}><span>{item.icon}</span><small>{item.label}</small></button>)}
      <div className="board-color"><small>Traço</small><button type="button" className={color === "#111111" ? "selected" : ""} aria-label="Traço preto" onClick={() => setColor("#111111")}>●</button><button type="button" className={color === "#ffffff" ? "selected" : ""} aria-label="Traço branco" onClick={() => setColor("#ffffff")}>○</button></div>
      <button type="button" className="board-undo" onClick={() => commit(board.strokes.length ? { ...board, strokes: board.strokes.slice(0, -1) } : { ...board, markers: board.markers.slice(0, -1) })} disabled={!board.strokes.length && !board.markers.length}>Desfazer</button>
      <button type="button" className="board-undo" onClick={() => commit(emptyBoard)} disabled={!board.strokes.length && !board.markers.length}>Limpar</button>
    </div>
    <div className="tactical-board-canvas-wrap">
      <svg className="tactical-board-canvas" viewBox="0 0 1000 600" role="img" aria-label="Campo tático interativo" onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp} onPointerCancel={pointerUp}>
        <defs><marker id="board-arrow" markerWidth="10" markerHeight="10" refX="8" refY="5" orient="auto"><path d="M0 0L10 5L0 10Z" fill="context-stroke" /></marker></defs>
        <rect x="12" y="12" width="976" height="576" rx="8" fill="#777777" stroke="white" strokeWidth="4" />
        <rect x="28" y="28" width="944" height="544" fill="none" stroke="white" strokeWidth="3" />
        <line x1="500" y1="28" x2="500" y2="572" stroke="white" strokeWidth="3" />
        <circle cx="500" cy="300" r="78" fill="none" stroke="white" strokeWidth="3" />
        <circle cx="500" cy="300" r="4" fill="white" />
        <rect x="28" y="168" width="145" height="264" fill="none" stroke="white" strokeWidth="3" />
        <rect x="28" y="226" width="58" height="148" fill="none" stroke="white" strokeWidth="3" />
        <rect x="827" y="168" width="145" height="264" fill="none" stroke="white" strokeWidth="3" />
        <rect x="914" y="226" width="58" height="148" fill="none" stroke="white" strokeWidth="3" />
        {board.strokes.map((stroke) => <polyline key={stroke.id} data-stroke-id={stroke.id} points={stroke.points.map(([x, y]) => `${x},${y}`).join(" ")} fill="none" stroke={stroke.color} strokeWidth="5" strokeDasharray={stroke.dashed ? "12 10" : undefined} strokeLinecap="round" strokeLinejoin="round" markerEnd="url(#board-arrow)" />)}
        {preview && <polyline points={preview.map(([x, y]) => `${x},${y}`).join(" ")} fill="none" stroke={color} strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />}
        {board.markers.map((marker) => <g key={marker.id} data-marker-id={marker.id} className="board-marker">
          {marker.kind === "home" && <><circle cx={marker.x} cy={marker.y} r="22" fill="#f5f5f5" stroke="#111" strokeWidth="3" /><text x={marker.x} y={marker.y + 6} textAnchor="middle" fill="#111" fontSize="18" fontWeight="800">{marker.label}</text></>}
          {marker.kind === "away" && <><circle cx={marker.x} cy={marker.y} r="22" fill="#222" stroke="white" strokeWidth="3" /><text x={marker.x} y={marker.y + 8} textAnchor="middle" fill="white" fontSize="26" fontWeight="800">×</text></>}
          {marker.kind === "ball" && <circle cx={marker.x} cy={marker.y} r="11" fill="white" stroke="#111" strokeWidth="4" />}
          {marker.kind === "cone" && <path d={`M${marker.x} ${marker.y - 17} l17 30 h-34 z`} fill="white" stroke="#111" strokeWidth="3" />}
        </g>)}
      </svg>
    </div>
    <small className="tactical-board-hint">Seleciona uma peça e toca no campo para a colocar. Desenha setas com o dedo ou rato; usa “Mover peça” para ajustar posições.</small>
  </div>;
}

export function TacticalBoardPreview({ value }: { value?: string }) {
  const board = parseBoard(value ?? "");
  if (!board.markers.length && !board.strokes.length) return null;
  return <svg className="tactical-board-preview" viewBox="0 0 1000 600" role="img" aria-label="Esquema tático do exercício">
    <defs><marker id="board-preview-arrow" markerWidth="10" markerHeight="10" refX="8" refY="5" orient="auto"><path d="M0 0L10 5L0 10Z" fill="context-stroke" /></marker></defs>
    <rect x="12" y="12" width="976" height="576" rx="8" fill="#777" stroke="white" strokeWidth="4" />
    <rect x="28" y="28" width="944" height="544" fill="none" stroke="white" strokeWidth="3" />
    <line x1="500" y1="28" x2="500" y2="572" stroke="white" strokeWidth="3" />
    <circle cx="500" cy="300" r="78" fill="none" stroke="white" strokeWidth="3" />
    <circle cx="500" cy="300" r="4" fill="white" />
    <rect x="28" y="168" width="145" height="264" fill="none" stroke="white" strokeWidth="3" />
    <rect x="28" y="226" width="58" height="148" fill="none" stroke="white" strokeWidth="3" />
    <rect x="827" y="168" width="145" height="264" fill="none" stroke="white" strokeWidth="3" />
    <rect x="914" y="226" width="58" height="148" fill="none" stroke="white" strokeWidth="3" />
    {board.strokes.map((stroke) => <polyline key={stroke.id} points={stroke.points.map(([x, y]) => `${x},${y}`).join(" ")} fill="none" stroke={stroke.color} strokeWidth="5" strokeDasharray={stroke.dashed ? "12 10" : undefined} strokeLinecap="round" strokeLinejoin="round" markerEnd="url(#board-preview-arrow)" />)}
    {board.markers.map((marker) => <g key={marker.id}>
      {marker.kind === "home" && <><circle cx={marker.x} cy={marker.y} r="22" fill="#fff" stroke="#111" strokeWidth="3" /><text x={marker.x} y={marker.y + 6} textAnchor="middle" fill="#111" fontSize="18" fontWeight="800">{marker.label}</text></>}
      {marker.kind === "away" && <><circle cx={marker.x} cy={marker.y} r="22" fill="#222" stroke="white" strokeWidth="3" /><text x={marker.x} y={marker.y + 8} textAnchor="middle" fill="white" fontSize="26" fontWeight="800">×</text></>}
      {marker.kind === "ball" && <circle cx={marker.x} cy={marker.y} r="11" fill="white" stroke="#111" strokeWidth="4" />}
      {marker.kind === "cone" && <path d={`M${marker.x} ${marker.y - 17} l17 30 h-34 z`} fill="white" stroke="#111" strokeWidth="3" />}
    </g>)}
  </svg>;
}
