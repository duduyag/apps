import { useCallback, useEffect, useRef, useState } from 'react';
import Konva from 'konva';
import { Stage, Layer, Group, Image as KImage, Line, Arrow, Circle, Rect, Label, Tag, Text } from 'react-konva';
import type { CaseFile } from '../types';
import { fetchFileBlob, isPdf } from '../lib/files';

type Tool = 'line' | 'arrow' | 'circle' | 'text' | 'crop' | 'select';
type Shape =
  | { id: string; type: 'line' | 'arrow'; x: number; y: number; points: number[]; color: string; width: number }
  | { id: string; type: 'circle'; x: number; y: number; r: number; color: string; width: number }
  | { id: string; type: 'text'; x: number; y: number; text: string; color: string; size: number };
interface Box { x: number; y: number; w: number; h: number }
interface Snapshot { shapes: Shape[]; crop: Box | null }

const COLORS = [
  { c: '#ef4444', n: 'אדום – שתל מתוכנן' },
  { c: '#facc15', n: 'צהוב – חלופה' },
  { c: '#22c55e', n: 'ירוק' },
  { c: '#3b82f6', n: 'כחול – עצב/סינוס' },
  { c: '#ffffff', n: 'לבן' }
];
const WIDTHS = [4, 8, 12, 18];
const uid = () => Math.random().toString(36).slice(2, 10);

async function pdfPageToImage(blob: Blob, pageNo: number): Promise<{ img: HTMLImageElement; pages: number }> {
  const pdfjs = await import('pdfjs-dist');
  const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = worker;
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
  const page = await pdf.getPage(Math.min(pageNo, pdf.numPages));
  const viewport = page.getViewport({ scale: 2.5 });
  const canvas = document.createElement('canvas');
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  await page.render({ canvas, canvasContext: canvas.getContext('2d')!, viewport }).promise;
  const img = new window.Image();
  img.src = canvas.toDataURL('image/png');
  await img.decode();
  return { img, pages: pdf.numPages };
}

export default function Planner({ caseId, file, onExport, onClose }: { caseId: string; file: CaseFile; onExport: (png: File) => Promise<void>; onClose: () => void }) {
  const [blob, setBlob] = useState<Blob | null>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [error, setError] = useState('');
  const [tool, setTool] = useState<Tool>('line');
  const [color, setColor] = useState(COLORS[0].c);
  const [width, setWidth] = useState(8);
  const [autoLabel, setAutoLabel] = useState(true);
  const [shapes, setShapes] = useState<Shape[]>([]);
  const [crop, setCrop] = useState<Box | null>(null);
  const [draft, setDraft] = useState<Shape | null>(null);
  const [cropDraft, setCropDraft] = useState<Box | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [brightness, setBrightness] = useState(0);
  const [contrast, setContrast] = useState(0);
  const [past, setPast] = useState<Snapshot[]>([]);
  const [future, setFuture] = useState<Snapshot[]>([]);
  const [textPrompt, setTextPrompt] = useState<{ x: number; y: number; value: string; editId?: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedCount, setSavedCount] = useState(0);
  const [boxW, setBoxW] = useState(800);
  const wrap = useRef<HTMLDivElement>(null);
  const stageRef = useRef<Konva.Stage>(null);
  const imageRef = useRef<Konva.Image>(null);
  const start = useRef<{ x: number; y: number } | null>(null);

  // Load file
  useEffect(() => {
    fetchFileBlob(caseId, file).then(setBlob).catch((e) => setError('טעינת הקובץ נכשלה: ' + (e?.code || e?.message)));
  }, [caseId, file]);

  useEffect(() => {
    if (!blob) return;
    setImg(null);
    (async () => {
      try {
        if (isPdf(file)) {
          const r = await pdfPageToImage(blob, page);
          setPages(r.pages);
          setImg(r.img);
        } else {
          const i = new window.Image();
          i.src = URL.createObjectURL(blob);
          await i.decode();
          setImg(i);
        }
        setShapes([]); setCrop(null); setPast([]); setFuture([]);
      } catch (e: any) {
        setError('לא ניתן להציג את הקובץ: ' + (e?.message || ''));
      }
    })();
  }, [blob, page, file]);

  // Fit to width
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBoxW(el.clientWidth));
    ro.observe(el);
    setBoxW(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  // Brightness / contrast filters need a cached image
  useEffect(() => {
    const node = imageRef.current;
    if (!node || !img) return;
    if (brightness === 0 && contrast === 0) {
      node.clearCache();
      node.filters([]);
    } else {
      node.cache();
      node.filters([Konva.Filters.Brighten, Konva.Filters.Contrast]);
    }
    node.getLayer()?.batchDraw();
  }, [img, brightness, contrast]);

  const view: Box = crop || { x: 0, y: 0, w: img?.naturalWidth || 1, h: img?.naturalHeight || 1 };
  const maxH = Math.max(320, window.innerHeight * 0.62);
  const scale = Math.min(boxW / view.w, maxH / view.h);

  const commit = useCallback(
    (next: Snapshot) => {
      setPast((p) => [...p.slice(-50), { shapes, crop }]);
      setFuture([]);
      setShapes(next.shapes);
      setCrop(next.crop);
    },
    [shapes, crop]
  );

  const undo = () => {
    const prev = past.at(-1);
    if (!prev) return;
    setFuture((f) => [{ shapes, crop }, ...f]);
    setPast((p) => p.slice(0, -1));
    setShapes(prev.shapes);
    setCrop(prev.crop);
  };
  const redo = () => {
    const nxt = future[0];
    if (!nxt) return;
    setPast((p) => [...p, { shapes, crop }]);
    setFuture((f) => f.slice(1));
    setShapes(nxt.shapes);
    setCrop(nxt.crop);
  };
  const deleteSelected = () => {
    if (!selected) return;
    commit({ shapes: shapes.filter((s) => s.id !== selected), crop });
    setSelected(null);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (textPrompt) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && selected) { e.preventDefault(); deleteSelected(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const pos = () => {
    const p = stageRef.current?.getPointerPosition();
    if (!p) return null;
    return { x: p.x / scale + view.x, y: p.y / scale + view.y };
  };

  const down = (e: Konva.KonvaEventObject<MouseEvent | TouchEvent>) => {
    if (tool === 'select') {
      if (e.target === e.target.getStage() || e.target === imageRef.current) setSelected(null);
      return;
    }
    const p = pos();
    if (!p) return;
    start.current = p;
    if (tool === 'text') {
      setTextPrompt({ x: p.x, y: p.y, value: '' });
      start.current = null;
    } else if (tool === 'crop') setCropDraft({ x: p.x, y: p.y, w: 0, h: 0 });
    else if (tool === 'circle') setDraft({ id: uid(), type: 'circle', x: p.x, y: p.y, r: 1, color, width: Math.max(2, width / 2) });
    else setDraft({ id: uid(), type: tool, x: 0, y: 0, points: [p.x, p.y, p.x, p.y], color, width });
  };

  const move = () => {
    if (!start.current) return;
    const p = pos();
    if (!p) return;
    const s = start.current;
    if (tool === 'crop') setCropDraft({ x: Math.min(s.x, p.x), y: Math.min(s.y, p.y), w: Math.abs(p.x - s.x), h: Math.abs(p.y - s.y) });
    else if (draft?.type === 'circle') setDraft({ ...draft, r: Math.hypot(p.x - s.x, p.y - s.y) });
    else if (draft && (draft.type === 'line' || draft.type === 'arrow')) setDraft({ ...draft, points: [s.x, s.y, p.x, p.y] });
  };

  const up = () => {
    if (!start.current) return;
    start.current = null;
    if (tool === 'crop' && cropDraft) {
      if (cropDraft.w > 20 && cropDraft.h > 20) {
        const c = clampBox(cropDraft, img!);
        commit({ shapes, crop: c });
      }
      setCropDraft(null);
      setTool('line');
      return;
    }
    if (!draft) return;
    const tooSmall =
      (draft.type === 'circle' && draft.r < 4) ||
      ((draft.type === 'line' || draft.type === 'arrow') && Math.hypot(draft.points[2] - draft.points[0], draft.points[3] - draft.points[1]) < 6);
    if (!tooSmall) {
      commit({ shapes: [...shapes, draft], crop });
      if (draft.type === 'line' && autoLabel) {
        // Put the label above the higher end of the implant line
        const [x1, y1, x2, y2] = draft.points;
        const topX = y1 < y2 ? x1 : x2;
        const topY = Math.min(y1, y2);
        setTextPrompt({ x: topX + 10, y: topY - 40 / scale, value: '' });
      }
    }
    setDraft(null);
  };

  const saveText = () => {
    if (!textPrompt) return;
    const t = textPrompt.value.trim();
    if (textPrompt.editId) {
      commit({ shapes: t ? shapes.map((s) => (s.id === textPrompt.editId && s.type === 'text' ? { ...s, text: t } : s)) : shapes.filter((s) => s.id !== textPrompt.editId), crop });
    } else if (t) {
      const size = Math.max(16, Math.round(26 / scale));
      commit({ shapes: [...shapes, { id: uid(), type: 'text', x: textPrompt.x, y: textPrompt.y, text: t, color, size }], crop });
    }
    setTextPrompt(null);
  };

  const dragEnd = (id: string, e: Konva.KonvaEventObject<DragEvent>) => {
    const n = e.target;
    commit({ shapes: shapes.map((s) => (s.id === id ? { ...s, x: n.x(), y: n.y() } : s)), crop });
  };

  const exportPng = async () => {
    const stage = stageRef.current;
    if (!stage || !img) return;
    setSelected(null);
    setSaving(true);
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    try {
      const url = stage.toDataURL({ mimeType: 'image/png', pixelRatio: 1 / scale });
      const b = await (await fetch(url)).blob();
      const base = file.name.replace(/\.[^.]+$/, '');
      const n = savedCount + 1;
      await onExport(new File([b], `תכנון-${base}${isPdf(file) ? '-עמ' + page : ''}-${n}.png`, { type: 'image/png' }));
      setSavedCount(n);
    } catch (e: any) {
      alert('השמירה נכשלה: ' + (e?.message || ''));
    } finally {
      setSaving(false);
    }
  };

  const tools: [Tool, string, string][] = [
    ['line', '／', 'קו שתל'],
    ['arrow', '➜', 'חץ'],
    ['circle', '◯', 'עיגול'],
    ['text', 'T', 'טקסט'],
    ['crop', '✂', 'חיתוך'],
    ['select', '✋', 'הזזה / בחירה']
  ];

  if (error) return <p className="text-red-600">{error}</p>;

  return (
    <div className="space-y-3">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex gap-1 bg-slate-100 rounded-xl p-1">
          {tools.map(([t, icon, label]) => (
            <button key={t} title={label} onClick={() => setTool(t)} className={`px-2.5 py-1.5 rounded-lg text-sm ${tool === t ? 'bg-white shadow font-bold' : ''}`}>
              <span className="me-1">{icon}</span><span className="hidden md:inline">{label}</span>
            </button>
          ))}
        </div>
        <div className="flex gap-1">
          {COLORS.map(({ c, n }) => (
            <button key={c} title={n} onClick={() => setColor(c)} className={`w-7 h-7 rounded-full border-2 ${color === c ? 'border-slate-900 scale-110' : 'border-slate-300'}`} style={{ background: c }} />
          ))}
        </div>
        <div className="flex gap-1 bg-slate-100 rounded-xl p-1">
          {WIDTHS.map((w) => (
            <button key={w} title={`עובי ${w}`} onClick={() => setWidth(w)} className={`w-8 h-8 rounded-lg flex items-center justify-center ${width === w ? 'bg-white shadow' : ''}`}>
              <span className="block bg-slate-800 rounded" style={{ width: 18, height: Math.max(2, w / 3) }} />
            </button>
          ))}
        </div>
        <div className="flex gap-1">
          <button className="btn-secondary !px-2 !py-1" onClick={undo} disabled={!past.length} title="ביטול (Ctrl+Z)">↶</button>
          <button className="btn-secondary !px-2 !py-1" onClick={redo} disabled={!future.length} title="חזרה (Ctrl+Y)">↷</button>
          {selected && <button className="btn-secondary !px-2 !py-1 text-red-600" onClick={deleteSelected}>🗑 מחיקה</button>}
          {crop && <button className="btn-secondary !px-2 !py-1" onClick={() => commit({ shapes, crop: null })}>ביטול חיתוך</button>}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
        <label className="flex items-center gap-1"><input type="checkbox" checked={autoLabel} onChange={(e) => setAutoLabel(e.target.checked)} /> תווית אוטומטית אחרי קו שתל</label>
        <label className="flex items-center gap-1">בהירות <input type="range" min={-0.5} max={0.5} step={0.05} value={brightness} onChange={(e) => setBrightness(+e.target.value)} /></label>
        <label className="flex items-center gap-1">ניגודיות <input type="range" min={-50} max={80} step={5} value={contrast} onChange={(e) => setContrast(+e.target.value)} /></label>
        {(brightness !== 0 || contrast !== 0) && <button className="text-brand-600" onClick={() => { setBrightness(0); setContrast(0); }}>איפוס</button>}
        {isPdf(file) && pages > 1 && (
          <label className="flex items-center gap-1">
            עמוד
            <select className="input !w-auto !py-0.5" value={page} onChange={(e) => setPage(+e.target.value)}>
              {Array.from({ length: pages }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
            </select>
            מתוך {pages}
          </label>
        )}
      </div>
      {tool === 'crop' && <p className="text-xs text-amber-700">גררו מלבן סביב הלסת שברצונכם לתכנן.</p>}

      {/* Canvas */}
      <div ref={wrap} className="w-full bg-slate-900 rounded-xl overflow-hidden flex justify-center touch-none" dir="ltr">
        {!img ? (
          <div className="text-slate-300 p-12">טוען תמונה…</div>
        ) : (
          <Stage
            ref={stageRef}
            width={view.w * scale}
            height={view.h * scale}
            onMouseDown={down}
            onTouchStart={down}
            onMouseMove={move}
            onTouchMove={move}
            onMouseUp={up}
            onTouchEnd={up}
            style={{ cursor: tool === 'select' ? 'default' : 'crosshair' }}
          >
            <Layer>
              <Group x={-view.x * scale} y={-view.y * scale} scaleX={scale} scaleY={scale}>
                <KImage ref={imageRef} image={img} brightness={brightness} contrast={contrast} />
                {[...shapes, ...(draft ? [draft] : [])].map((s) => {
                  const common = {
                    key: s.id,
                    x: s.x,
                    y: s.y,
                    draggable: tool === 'select',
                    onClick: () => tool === 'select' && setSelected(s.id),
                    onTap: () => tool === 'select' && setSelected(s.id),
                    onDragEnd: (e: Konva.KonvaEventObject<DragEvent>) => dragEnd(s.id, e),
                    shadowColor: selected === s.id ? '#38bdf8' : undefined,
                    shadowBlur: selected === s.id ? 12 / scale : 0
                  };
                  if (s.type === 'line' || s.type === 'arrow') {
                    if (s.type === 'line') return <Line {...common} points={s.points} stroke={s.color} strokeWidth={s.width / scale} lineCap="round" hitStrokeWidth={20 / scale} />;
                    return <Arrow {...common} points={s.points} stroke={s.color} fill={s.color} strokeWidth={s.width / scale} pointerLength={(s.width * 2.5) / scale} pointerWidth={(s.width * 2.5) / scale} hitStrokeWidth={20 / scale} />;
                  }
                  if (s.type === 'circle') return <Circle {...common} radius={s.r} stroke={s.color} strokeWidth={s.width / scale} hitStrokeWidth={20 / scale} />;
                  const t = s as Extract<Shape, { type: 'text' }>;
                  return (
                    <Label {...common} onDblClick={() => setTextPrompt({ x: s.x, y: s.y, value: t.text, editId: s.id })} onDblTap={() => setTextPrompt({ x: s.x, y: s.y, value: t.text, editId: s.id })}>
                      <Tag fill="rgba(0,0,0,0.6)" cornerRadius={4 / scale} />
                      <Text text={t.text} fontSize={t.size} fontFamily="Heebo, Arial" fontStyle="bold" fill={t.color} padding={t.size * 0.3} />
                    </Label>
                  );
                })}
                {cropDraft && <Rect x={cropDraft.x} y={cropDraft.y} width={cropDraft.w} height={cropDraft.h} stroke="#facc15" strokeWidth={2 / scale} dash={[8 / scale, 6 / scale]} />}
              </Group>
            </Layer>
          </Stage>
        )}
      </div>

      {textPrompt && (
        <div className="flex gap-2 items-center bg-amber-50 border border-amber-200 rounded-xl p-2">
          <input
            autoFocus
            className="input flex-1"
            placeholder='תווית, לדוגמה: 36 – 4.1×10'
            value={textPrompt.value}
            onChange={(e) => setTextPrompt({ ...textPrompt, value: e.target.value })}
            onKeyDown={(e) => { if (e.key === 'Enter') saveText(); if (e.key === 'Escape') setTextPrompt(null); }}
          />
          <button className="btn-primary" onClick={saveText}>הוספה</button>
          <button className="btn-secondary" onClick={() => setTextPrompt(null)}>דילוג</button>
        </div>
      )}

      <div className="flex flex-wrap gap-2 items-center">
        <button className="btn-primary" disabled={!img || saving} onClick={exportPng}>
          {saving ? 'שומר…' : '💾 שמירה כתמונת תוכנית'}
        </button>
        {savedCount > 0 && <span className="text-sm text-emerald-700">✓ נשמרו {savedCount} תמונות – הן מחכות בטיוטת התשובה</span>}
        <button className="btn-secondary ms-auto" onClick={onClose}>סיום</button>
      </div>
      <p className="text-xs text-slate-400">טיפ: אחרי שמירה אפשר לבטל חיתוך, לחתוך את הלסת השנייה ולשמור שוב. הקובץ המקורי לא משתנה.</p>
    </div>
  );
}

function clampBox(b: Box, img: HTMLImageElement): Box {
  const x = Math.max(0, b.x);
  const y = Math.max(0, b.y);
  return { x, y, w: Math.min(b.w, img.naturalWidth - x), h: Math.min(b.h, img.naturalHeight - y) };
}
