import React, { useState, useEffect, useCallback } from 'react';
import { Play, ShieldCheck, AlertTriangle, Info, Zap } from 'lucide-react';

const PRESETS = [
  {
    name: 'DRS/Overtake Straight (High SoC)',
    payload: { Speed: 325, Throttle: 100, Brake: 0, RPM: 11800, DRS: 0, Acceleration: 2.0, Estimated_SoC: 85, Gap_to_Ahead: 0.35, TyreLife: 8, Compound: 'SOFT', Defender_Speed: 308, Defender_SoC: 40 },
    expect: (res) => res.hybrid.pct >= 70 && res.power_unit.mguk_overtake_zone_kw === 350,
    note: 'Close gap, high SoC, strong closing speed',
  },
  {
    name: 'Low SoC Defense (<20%)',
    payload: { Speed: 305, Throttle: 100, Brake: 0, RPM: 11400, DRS: 0, Acceleration: 1.1, Estimated_SoC: 10, Gap_to_Ahead: 0.45, TyreLife: 18, Compound: 'HARD', Defender_Speed: 304, Defender_SoC: 65 },
    expect: (res) => res.power_unit.mguk_overtake_zone_kw < 120 && res.condition_flags.some((f) => f.code === 'LOW_SOC'),
    note: 'MGU-K de-escalation below 15% SoC',
  },
  {
    name: 'Heavy Braking Zone (100% -> 1.0)',
    payload: { Speed: 180, Throttle: 0, Brake: 100, RPM: 9500, DRS: 0, Acceleration: -4.0, Estimated_SoC: 60, Gap_to_Ahead: 0.40, TyreLife: 12, Compound: 'MEDIUM', Defender_Speed: 185, Defender_SoC: 55 },
    expect: (res) => res.ml.features_used.Brake === 1.0 && res.power_unit.soc_after_1s_pct > 60,
    note: 'Brake % normalized to 1.0 & harvests SoC',
  },
  {
    name: 'Far Gap Cruising (5.0s)',
    payload: { Speed: 320, Throttle: 100, Brake: 0, RPM: 11800, DRS: 0, Acceleration: 1.8, Estimated_SoC: 80, Gap_to_Ahead: 5.0, TyreLife: 10, Compound: 'SOFT', Defender_Speed: 315, Defender_SoC: 80 },
    expect: (res) => res.ml.prediction === 0 && res.hybrid.label === 'CRUISING',
    note: 'Outside battle window',
  },
  {
    name: 'P1 Leader (9999s)',
    payload: { Speed: 320, Throttle: 100, Brake: 0, RPM: 11800, DRS: 0, Acceleration: 1.8, Estimated_SoC: 80, Gap_to_Ahead: 9999, TyreLife: 10, Compound: 'MEDIUM', Defender_Speed: 0, Defender_SoC: 0 },
    expect: (res) => res.ml.prediction === 0 && res.hybrid.label === 'NO TIMING' && res.condition_flags.some((f) => f.code === 'LEADER_OR_NO_AHEAD'),
    note: 'Leader must never trigger overtake',
  },
  {
    name: 'Negative Gap Guard (-0.5s)',
    payload: { Speed: 310, Throttle: 100, Brake: 0, RPM: 11500, DRS: 0, Acceleration: 1.5, Estimated_SoC: 70, Gap_to_Ahead: -0.5, TyreLife: 6, Compound: 'SOFT', Defender_Speed: 300, Defender_SoC: 50 },
    expect: (res) => res.ml.features_used.Gap_to_Ahead === 9999.0 && res.ml.prediction === 0,
    note: 'Negative gap coerced to 9999s',
  },
  {
    name: 'Park Sentinel Throttle (104%)',
    payload: { Speed: 0, Throttle: 104, Brake: 104, RPM: 0, DRS: 0, Acceleration: 0, Estimated_SoC: 50, Gap_to_Ahead: 9999, TyreLife: 0, Compound: 'UNKNOWN', Defender_Speed: 0, Defender_SoC: 0 },
    expect: (res) => res.ml.features_used.Throttle === 0 && res.ml.features_used.Brake === 0 && res.ml.prediction === 0,
    note: 'F1 104 sentinel sanitized safely',
  },
  {
    name: 'Super-Clipping (V-max Straight)',
    payload: { Speed: 342, Throttle: 100, Brake: 0, RPM: 12100, DRS: 0, Acceleration: 0.2, Estimated_SoC: 45, Gap_to_Ahead: 1.4, TyreLife: 14, Compound: 'HARD', Defender_Speed: 338, Defender_SoC: 40 },
    expect: (res) => res.condition_flags.some((f) => f.code === 'SUPER_CLIPPING') && res.power_unit.soc_after_1s_pct > 45,
    note: 'Full throttle & low accel recharges SoC',
  },
];

const INITIAL_INPUT = { ...PRESETS[0].payload };

export function ConditionSimulator() {
  const [form, setForm] = useState(INITIAL_INPUT);
  const [result, setResult] = useState(null);
  const [audit, setAudit] = useState([]);
  const [runningAudit, setRunningAudit] = useState(false);
  const [error, setError] = useState(null);

  const predictNow = useCallback(async (payload) => {
    try {
      const res = await fetch('/api/predict', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok || json.error) throw new Error(json.error || `HTTP ${res.status}`);
      setResult(json);
      setError(null);
    } catch (e) {
      setError(e.message);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => { predictNow(form); }, 150);
    return () => clearTimeout(timer);
  }, [form, predictNow]);

  const runAllChecks = async () => {
    setRunningAudit(true);
    const out = [];
    for (const preset of PRESETS) {
      try {
        const res = await fetch('/api/predict', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(preset.payload),
        });
        const json = await res.json();
        const passed = preset.expect(json);
        out.push({
          name: preset.name,
          note: preset.note,
          passed,
          mlPred: json.ml?.prediction,
          mlProb: json.ml?.probability,
          hybrid: json.hybrid?.label,
          mguk: json.power_unit?.mguk_overtake_zone_kw,
        });
      } catch (e) {
        out.push({ name: preset.name, note: e.message, passed: false });
      }
    }
    setAudit(out);
    setRunningAudit(false);
  };

  const setField = (k, v) => setForm((prev) => ({ ...prev, [k]: v }));

  return (
    <main className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-4">
      <div className="max-w-[1440px] mx-auto space-y-4">
        {/* Preset Buttons */}
        <div className="bg-[#0e121a] border border-white/[0.08] rounded-2xl p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <span className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">
              Edge-Case Presets (Click to Load)
            </span>
            <button
              onClick={runAllChecks}
              disabled={runningAudit}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[11px] font-semibold bg-[#e10600] hover:bg-[#c80500] text-white transition-colors cursor-pointer disabled:opacity-50"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              {runningAudit ? 'Checking...' : 'Run All Condition Checks'}
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {PRESETS.map((p) => (
              <button
                key={p.name}
                onClick={() => setForm({ ...p.payload })}
                className="px-2.5 py-1 rounded-md text-[10px] font-mono bg-white/[0.04] border border-white/[0.08] text-slate-300 hover:text-white hover:border-white/25 transition-colors cursor-pointer"
              >
                {p.name}
              </button>
            ))}
          </div>
        </div>

        {/* Simulator Inputs + Live Output */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Sliders */}
          <div className="lg:col-span-7 bg-[#0e121a] border border-white/[0.08] rounded-2xl p-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {[
              { key: 'Speed', label: 'Speed (km/h)', min: 0, max: 380, step: 1 },
              { key: 'Gap_to_Ahead', label: 'Gap to Ahead (s)', min: -1, max: 10, step: 0.05 },
              { key: 'Throttle', label: 'Throttle (%)', min: 0, max: 104, step: 1 },
              { key: 'Brake', label: 'Brake (%)', min: 0, max: 104, step: 1 },
              { key: 'Estimated_SoC', label: 'Battery SoC (%)', min: 0, max: 100, step: 1 },
              { key: 'Acceleration', label: 'Acceleration (m/s²)', min: -10, max: 8, step: 0.1 },
              { key: 'RPM', label: 'Engine RPM', min: 0, max: 13500, step: 100 },
              { key: 'TyreLife', label: 'Tyre Age (Laps)', min: 0, max: 50, step: 1 },
              { key: 'Defender_Speed', label: 'Defender Speed (km/h)', min: 0, max: 380, step: 1 },
              { key: 'Defender_SoC', label: 'Defender SoC (%)', min: 0, max: 100, step: 1 },
            ].map(({ key, label, min, max, step }) => (
              <div key={key} className="space-y-1.5">
                <div className="flex justify-between text-[11px] font-mono">
                  <span className="text-slate-400">{label}</span>
                  <span className="text-white font-semibold">{form[key]}</span>
                </div>
                <input
                  type="range"
                  className="f1-slider"
                  min={min}
                  max={max}
                  step={step}
                  value={Math.max(min, Math.min(max, Number(form[key]) || 0))}
                  onChange={(e) => setField(key, parseFloat(e.target.value))}
                />
              </div>
            ))}

            <div className="space-y-1.5">
              <label className="text-[11px] font-mono text-slate-400 block">Compound</label>
              <select
                value={form.Compound}
                onChange={(e) => setField('Compound', e.target.value)}
                className="w-full bg-[#161c28] border border-white/10 rounded-md px-2.5 py-1.5 text-xs font-mono text-white outline-none focus:border-[#e10600]"
              >
                {['SOFT', 'MEDIUM', 'HARD', 'INTERMEDIATE', 'WET', 'UNKNOWN'].map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] font-mono text-slate-400 block">DRS / Aero Flag (0-14)</label>
              <input
                type="number"
                value={form.DRS}
                onChange={(e) => setField('DRS', parseFloat(e.target.value) || 0)}
                className="w-full bg-[#161c28] border border-white/10 rounded-md px-2.5 py-1.5 text-xs font-mono text-white outline-none focus:border-[#e10600]"
              />
            </div>
          </div>

          {/* Output Panel */}
          <div className="lg:col-span-5 bg-[#0e121a] border border-white/[0.08] rounded-2xl p-5 flex flex-col gap-4">
            <h3 className="text-xs font-bold uppercase tracking-[0.15em] text-slate-200 flex items-center gap-2">
              <Play className="w-3.5 h-3.5 text-[#e10600]" /> Live Inference Result
            </h3>

            {error && <div className="text-xs font-mono text-red-400">{error}</div>}

            {result && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div className="bg-black/30 border border-white/[0.08] rounded-xl p-4">
                    <div className="text-[10px] uppercase tracking-widest text-slate-500">XGBoost Raw</div>
                    <div className={`text-2xl font-extrabold font-mono mt-1 ${result.ml.prediction === 1 ? 'text-[#ff6b6b]' : 'text-sky-300'}`}>
                      {result.ml.prediction === 1 ? 'OVERTAKE (1)' : 'HOLD (0)'}
                    </div>
                    <div className="text-[11px] font-mono text-slate-400 mt-1">
                      P(1) = {(result.ml.probability * 100).toFixed(2)}%
                    </div>
                  </div>

                  <div className="bg-black/30 border border-white/[0.08] rounded-xl p-4">
                    <div className="text-[10px] uppercase tracking-widest text-slate-500">Hybrid UI Score</div>
                    <div className="text-2xl font-extrabold font-mono text-white mt-1">
                      {result.hybrid.pct}%
                    </div>
                    <div className="text-[11px] font-mono text-amber-300 mt-1">
                      {result.hybrid.label}
                    </div>
                  </div>
                </div>

                {/* 2026 Power Unit Readout */}
                <div className="bg-black/25 border border-white/[0.06] rounded-xl p-3.5 space-y-2 text-[11px] font-mono">
                  <div className="text-[10px] uppercase tracking-widest text-slate-400 flex items-center gap-1.5 font-semibold">
                    <Zap className="w-3.5 h-3.5 text-sky-400" /> 2026 Power Unit (350 kW MGU-K / 4 MJ)
                  </div>
                  <div className="grid grid-cols-3 gap-2 pt-1">
                    <div>
                      <div className="text-slate-500 text-[9px]">Overtake Zone</div>
                      <div className="text-sky-300 font-bold">{result.power_unit.mguk_overtake_zone_kw} kW</div>
                    </div>
                    <div>
                      <div className="text-slate-500 text-[9px]">Baseline Zone</div>
                      <div className="text-slate-200 font-bold">{result.power_unit.mguk_baseline_zone_kw} kW</div>
                    </div>
                    <div>
                      <div className="text-slate-500 text-[9px]">SoC After +1s</div>
                      <div className={result.power_unit.soc_after_1s_pct >= form.Estimated_SoC ? 'text-emerald-400 font-bold' : 'text-amber-300 font-bold'}>
                        {result.power_unit.soc_after_1s_pct}%
                      </div>
                    </div>
                  </div>
                </div>

                {/* Condition Flags & Warnings */}
                <div className="space-y-1.5">
                  {result.condition_flags.map((flag, i) => (
                    <div
                      key={`${flag.code}-${i}`}
                      className={`flex items-start gap-2 text-[11px] font-mono px-3 py-2 rounded-lg border ${
                        flag.severity === 'warn'
                          ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                          : flag.severity === 'active'
                            ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                            : 'bg-sky-500/10 border-sky-500/25 text-sky-200'
                      }`}
                    >
                      {flag.severity === 'warn' ? <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" /> : <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />}
                      <span>{flag.message}</span>
                    </div>
                  ))}
                  {result.ml.warnings.map((w, i) => (
                    <div key={`w-${i}`} className="text-[10px] font-mono text-amber-300/90 px-3 py-1 bg-amber-500/5 border border-amber-500/20 rounded">
                      Sanitized: {w}
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>

        {/* Automated Condition Audit Table */}
        {audit.length > 0 && (
          <div className="bg-[#0e121a] border border-white/[0.08] rounded-2xl overflow-hidden">
            <div className="px-5 py-3 border-b border-white/[0.06] flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-[0.15em] text-slate-200">
                Automated Condition Audit Results
              </h3>
              <span className="text-[11px] font-mono text-emerald-400 font-bold">
                {audit.filter((a) => a.passed).length} / {audit.length} PASSED
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[11px] font-mono border-collapse min-w-[680px]">
                <thead className="bg-black/30 text-slate-500 text-[10px] uppercase">
                  <tr>
                    <th className="py-2 px-4">Condition</th>
                    <th className="py-2 px-4">Note</th>
                    <th className="py-2 px-4 text-right">ML</th>
                    <th className="py-2 px-4 text-right">Hybrid</th>
                    <th className="py-2 px-4 text-right">MGU-K</th>
                    <th className="py-2 px-4 text-center">Result</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.04]">
                  {audit.map((row) => (
                    <tr key={row.name}>
                      <td className="py-2 px-4 text-white font-semibold font-sans">{row.name}</td>
                      <td className="py-2 px-4 text-slate-400 font-sans">{row.note}</td>
                      <td className="py-2 px-4 text-right text-slate-200">
                        {row.mlPred} ({((row.mlProb || 0) * 100).toFixed(1)}%)
                      </td>
                      <td className="py-2 px-4 text-right text-slate-300">{row.hybrid}</td>
                      <td className="py-2 px-4 text-right text-sky-300">{row.mguk} kW</td>
                      <td className="py-2 px-4 text-center">
                        <span className={`px-2 py-0.5 rounded text-[9px] font-bold ${
                          row.passed ? 'bg-emerald-500/15 text-emerald-300' : 'bg-red-500/15 text-red-300'
                        }`}>
                          {row.passed ? 'PASS' : 'FAIL'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
