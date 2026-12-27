import type { Jaw } from '../types';

const UPPER = [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28];
const LOWER = [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38];

/** FDI tooth chart – tap the planned implant sites. Patient's right is on the viewer's left. */
export default function ToothChart({ value, onChange, jaw, readOnly }: { value: number[]; onChange?: (v: number[]) => void; jaw: Jaw; readOnly?: boolean }) {
  const toggle = (t: number) => {
    if (readOnly || !onChange) return;
    onChange(value.includes(t) ? value.filter((x) => x !== t) : [...value, t].sort((a, b) => a - b));
  };
  const row = (teeth: number[], enabled: boolean) => (
    <div className="flex justify-center gap-[2px] sm:gap-1">
      {teeth.map((t, i) => (
        <button
          key={t}
          type="button"
          disabled={!enabled || readOnly}
          onClick={() => toggle(t)}
          className={`w-[5.6vw] max-w-9 h-9 text-[11px] sm:text-xs rounded-md border transition ${
            i === 8 ? 'ms-1 sm:ms-2' : ''
          } ${
            value.includes(t)
              ? 'bg-red-600 border-red-700 text-white font-bold'
              : enabled
                ? 'bg-white border-slate-300 hover:border-brand-500'
                : 'bg-slate-100 border-slate-200 text-slate-300'
          }`}
        >
          {t}
        </button>
      ))}
    </div>
  );
  return (
    <div dir="ltr" className="space-y-1 select-none">
      <div className="flex justify-between text-[10px] text-slate-400 px-1"><span>ימין המטופל</span><span>שמאל המטופל</span></div>
      {row(UPPER, jaw !== 'lower')}
      <div className="border-t border-dashed border-slate-300 mx-4" />
      {row(LOWER, jaw !== 'upper')}
    </div>
  );
}
