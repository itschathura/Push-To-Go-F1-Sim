import React, { useEffect, useState } from 'react';
import { CheckCircle2, AlertCircle, Cpu, Database, Layers, BarChart3 } from 'lucide-react';

export function ModelResearchView() {
  const [info, setInfo] = useState(null);
  const [error, setError] = useState(null);
  const [roundFilter, setRoundFilter] = useState('all');

  useEffect(() => {
    let active = true;
    fetch('/api/model-info')
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((json) => {
        if (active) setInfo(json);
      })
      .catch((err) => {
        if (active) setError(err.message);
      });
    return () => { active = false; };
  }, []);

  if (error) {
    return (
      <div className="flex-1 flex items-center justify-center p-8 text-red-400 font-mono text-sm">
        Failed to load model metadata: {error}
      </div>
    );
  }

  if (!info) {
    return (
      <div className="flex-1 flex items-center justify-center p-8 text-slate-400 font-mono text-sm">
        Loading 2026 model &amp; dataset summary...
      </div>
    );
  }

  const { model, dataset } = info;
  const tr = model.training || {};
  const cm = tr.confusion_matrix || {};
  const m = tr.metrics || {};
  const hp = tr.hyperparameters || {};
  const importances = model.feature_importances || [];
  const maxImp = Math.max(...importances.map((i) => i.importance_pct), 1);

  const rounds = (dataset.rounds || []).filter((r) => {
    if (roundFilter === 'real') return r.source.startsWith('FastF1');
    if (roundFilter === 'synth') return !r.source.startsWith('FastF1');
    if (roundFilter === 'sprint') return r.sprint;
    return true;
  });

  return (
    <main className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-4">
      <div className="max-w-[1440px] mx-auto space-y-4">
        {/* KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          {[
            { label: 'Training Rows', value: (tr.total_rows || 0).toLocaleString(), sub: `${dataset.processed_csv_mb} MB CSV`, icon: Database, color: 'text-white' },
            { label: '2026 Rounds', value: `${dataset.configured_rounds} / 23`, sub: `${dataset.real_telemetry_rounds} real · ${dataset.synthetic_telemetry_rounds} synth`, icon: Layers, color: 'text-sky-300' },
            { label: 'Overtake Recall', value: `${((m.class_1?.recall || 0) * 100).toFixed(1)}%`, sub: `${(cm.tp || 0).toLocaleString()} / ${(m.class_1?.support || 0).toLocaleString()} caught`, icon: CheckCircle2, color: 'text-emerald-400' },
            { label: 'Overtake Precision', value: `${((m.class_1?.precision || 0) * 100).toFixed(2)}%`, sub: `SPW ${hp.scale_pos_weight ?? '—'}x`, icon: AlertCircle, color: 'text-amber-300' },
            { label: 'Model Artifact', value: `${model.model_size_kb} KB`, sub: `${hp.n_estimators ?? 100} trees · d=${hp.max_depth ?? 6}`, icon: Cpu, color: 'text-[#ff6b6b]' },
          ].map(({ label, value, sub, icon: Icon, color }) => (
            <div key={label} className="bg-[#0e121a] border border-white/[0.08] rounded-xl p-4">
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-[10px] uppercase tracking-widest text-slate-500 font-semibold">{label}</span>
                <Icon className={`w-3.5 h-3.5 ${color}`} />
              </div>
              <div className={`text-xl font-extrabold font-mono ${color}`}>{value}</div>
              <div className="text-[10px] font-mono text-slate-500 mt-1">{sub}</div>
            </div>
          ))}
        </div>

        {/* Feature Importances + Confusion Matrix */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Feature Importance */}
          <div className="bg-[#0e121a] border border-white/[0.08] rounded-2xl p-5">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-xs font-bold uppercase tracking-[0.15em] text-slate-200 flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-[#e10600]" /> Feature Importance (XGBoost)
              </h3>
              <span className="text-[10px] font-mono text-slate-500">10 live features</span>
            </div>

            <div className="space-y-2.5">
              {importances.map((item) => (
                <div key={item.feature} className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] font-mono">
                    <span className={item.importance_pct === 0 ? 'text-slate-500' : 'text-slate-200'}>
                      {item.feature}
                    </span>
                    <span className={item.importance_pct > 20 ? 'text-[#ff6b6b] font-bold' : item.importance_pct === 0 ? 'text-amber-400/80' : 'text-sky-300'}>
                      {item.importance_pct.toFixed(2)}%
                    </span>
                  </div>
                  <div className="h-2 progress-bar-bg">
                    <div
                      className={`h-full rounded-full ${item.importance_pct > 20 ? 'bg-gradient-to-r from-[#e10600] to-[#ff6b6b]' : 'bg-gradient-to-r from-sky-600 to-sky-400'}`}
                      style={{ width: `${Math.max(item.importance_pct > 0 ? 1 : 0, (item.importance_pct / maxImp) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-4 pt-3 border-t border-white/[0.06] space-y-1.5">
              {(tr.data_notes || []).map((note, idx) => (
                <p key={idx} className="text-[11px] text-slate-400 leading-relaxed">
                  • {note}
                </p>
              ))}
            </div>
          </div>

          {/* Confusion Matrix & Report */}
          <div className="bg-[#0e121a] border border-white/[0.08] rounded-2xl p-5 flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-[0.15em] text-slate-200">
                Test Evaluation (20% Stratified Split)
              </h3>
              <span className="text-[10px] font-mono text-slate-500">
                {(tr.train_test_split?.test_rows || 0).toLocaleString()} test rows
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              {[
                { title: 'True Negative (TN)', value: cm.tn, desc: 'Predicted No · Actual No', style: 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300' },
                { title: 'False Positive (FP)', value: cm.fp, desc: 'Predicted Yes · Actual No', style: 'bg-amber-500/10 border-amber-500/30 text-amber-300' },
                { title: 'False Negative (FN)', value: cm.fn, desc: 'Predicted No · Actual Yes', style: 'bg-red-500/10 border-red-500/30 text-red-300' },
                { title: 'True Positive (TP)', value: cm.tp, desc: 'Predicted Yes · Actual Yes', style: 'bg-sky-500/15 border-sky-500/40 text-sky-300' },
              ].map((cell) => (
                <div key={cell.title} className={`rounded-xl border p-4 ${cell.style}`}>
                  <div className="text-[10px] uppercase tracking-wider opacity-80 font-semibold">{cell.title}</div>
                  <div className="text-2xl font-extrabold font-mono mt-1">{(cell.value || 0).toLocaleString()}</div>
                  <div className="text-[10px] opacity-70 mt-0.5">{cell.desc}</div>
                </div>
              ))}
            </div>

            <table className="w-full text-[11px] font-mono border-collapse mt-1">
              <thead>
                <tr className="border-b border-white/[0.08] text-slate-500 uppercase text-[10px]">
                  <th className="py-2 text-left">Class</th>
                  <th className="py-2 text-right">Precision</th>
                  <th className="py-2 text-right">Recall</th>
                  <th className="py-2 text-right">F1</th>
                  <th className="py-2 text-right">Support</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.04] text-slate-200">
                {[
                  ['No Overtake (0)', m.class_0],
                  ['Overtake (1)', m.class_1],
                  ['Macro Avg', m.macro_avg],
                  ['Weighted Avg', m.weighted_avg],
                ].map(([label, stats]) => stats && (
                  <tr key={label}>
                    <td className="py-1.5 text-slate-300">{label}</td>
                    <td className="py-1.5 text-right">{stats.precision.toFixed(4)}</td>
                    <td className="py-1.5 text-right">{stats.recall.toFixed(4)}</td>
                    <td className="py-1.5 text-right">{stats.f1.toFixed(4)}</td>
                    <td className="py-1.5 text-right text-slate-400">{stats.support.toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="text-[11px] font-mono text-slate-400 bg-black/25 rounded-lg p-3 border border-white/[0.06] flex flex-wrap gap-x-5 gap-y-1">
              <span>Accuracy: <strong className="text-white">{((m.accuracy || 0) * 100).toFixed(2)}%</strong></span>
              <span>Positive Rate: <strong className="text-amber-300">{tr.positive_rate_pct}%</strong></span>
              <span>Trained: <strong className="text-white">{tr.trained_on || '—'}</strong></span>
            </div>
          </div>
        </div>

        {/* 2026 Season Dataset Provenance */}
        <div className="bg-[#0e121a] border border-white/[0.08] rounded-2xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-white/[0.06] flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-xs font-bold uppercase tracking-[0.15em] text-slate-200">
                2026 Season Data Coverage (Rounds 1–23)
              </h3>
              <p className="text-[11px] font-mono text-slate-500 mt-0.5">
                Total raw telemetry on disk: {dataset.total_raw_telemetry_mb} MB · {dataset.sprint_rounds} sprint weekends
              </p>
            </div>

            <div className="flex items-center gap-1.5">
              {[
                ['all', 'All (23)'],
                ['real', 'FastF1 Real (15)'],
                ['synth', 'Synthetic (8)'],
                ['sprint', 'Sprint (6)'],
              ].map(([id, label]) => (
                <button
                  key={id}
                  onClick={() => setRoundFilter(id)}
                  className={`px-2.5 py-1 rounded-md text-[10px] font-semibold uppercase tracking-wider border cursor-pointer ${
                    roundFilter === id
                      ? 'bg-white/12 text-white border-white/25'
                      : 'bg-white/[0.02] text-slate-400 border-white/[0.06] hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[780px]">
              <thead className="bg-black/30 border-b border-white/[0.06] text-[10px] uppercase tracking-widest text-slate-500">
                <tr>
                  <th className="py-2.5 px-4 w-16">Rd</th>
                  <th className="py-2.5 px-4">Grand Prix</th>
                  <th className="py-2.5 px-4">Date</th>
                  <th className="py-2.5 px-4">Format</th>
                  <th className="py-2.5 px-4">Source</th>
                  <th className="py-2.5 px-4 text-right">Laps CSV</th>
                  <th className="py-2.5 px-4 text-right">Telemetry CSV</th>
                  <th className="py-2.5 px-4 text-center">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.035] text-[11px] font-mono">
                {rounds.map((r) => {
                  const isReal = r.source.startsWith('FastF1');
                  const ok = r.laps_saved && r.telemetry_saved;
                  return (
                    <tr key={r.round} className="hover:bg-white/[0.025]">
                      <td className="py-2 px-4 text-slate-400 font-bold">R{String(r.round).padStart(2, '0')}</td>
                      <td className="py-2 px-4 font-sans font-medium text-white">
                        {r.event}
                        <span className="text-slate-500 text-[10px] ml-2 font-mono">{r.location}</span>
                      </td>
                      <td className="py-2 px-4 text-slate-400">{r.date}</td>
                      <td className="py-2 px-4">
                        {r.sprint ? (
                          <span className="px-2 py-0.5 rounded bg-purple-500/15 border border-purple-500/30 text-purple-300 text-[9px] font-bold">
                            SPRINT {r.sprint_saved ? '✓' : '—'}
                          </span>
                        ) : (
                          <span className="text-slate-500">Conv</span>
                        )}
                      </td>
                      <td className="py-2 px-4">
                        <span className={`px-2 py-0.5 rounded border text-[9px] font-bold ${
                          isReal
                            ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                            : 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                        }`}>
                          {r.source}
                        </span>
                      </td>
                      <td className="py-2 px-4 text-right text-slate-300">{r.laps_kb.toFixed(1)} KB</td>
                      <td className="py-2 px-4 text-right text-slate-300">{r.telemetry_mb.toFixed(1)} MB</td>
                      <td className="py-2 px-4 text-center">
                        <span className={ok ? 'text-emerald-400 font-bold' : 'text-red-400 font-bold'}>
                          {ok ? 'SAVED' : 'MISSING'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </main>
  );
}
