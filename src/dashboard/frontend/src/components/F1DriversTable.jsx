import React, { useMemo, useState } from 'react';
import { Search, ArrowUpDown } from 'lucide-react';
import {
  computeOvertakeProbability,
  getAvailableMgukKw,
  getDriverMeta,
  getTireStyle,
  resolveDriverGap,
  sanitizePct,
} from '../utils/telemetry';

const FILTER_OPTIONS = [
  { id: 'all', label: 'All Drivers' },
  { id: 'battle', label: 'Gap ≤ 1.5s' },
  { id: 'push', label: 'Push / Attack' },
  { id: 'ml', label: 'ML Flagged' },
];

const SORT_OPTIONS = [
  { id: 'pos', label: 'Pos' },
  { id: 'gap', label: 'Gap' },
  { id: 'prob', label: 'Hybrid %' },
  { id: 'ml', label: 'ML %' },
  { id: 'speed', label: 'Speed' },
  { id: 'soc', label: 'SoC' },
];

export function F1DriversTable({ data, onSelectBattleDriver, onSelectPair, selectedA, selectedB }) {
  const [filter, setFilter] = useState('all');
  const [sortBy, setSortBy] = useState('pos');
  const [query, setQuery] = useState('');

  const rows = useMemo(() => {
    if (!data?.positions) return [];
    const list = Object.entries(data.positions).map(([dc, posStr]) => {
      const pos = parseInt(posStr, 10) || 99;
      const tel = data?.telemetry?.[dc] || {};
      const tire = data?.tires?.[dc] || {};
      const meta = getDriverMeta(dc, data);
      const gapInfo = resolveDriverGap(dc, data);
      const soc = Math.max(0, Math.min(100, Number(tel.soc ?? 50)));
      const mgukKw = tel.mguk_kw ?? getAvailableMgukKw(soc, true);

      return {
        dc,
        pos,
        tel,
        tire,
        meta,
        gapInfo,
        soc,
        mgukKw,
        mlProb: typeof tel.ml_prob === 'number' ? tel.ml_prob : null,
        mlPred: Number(tel.ml_pred ?? tel.prediction ?? 0),
        aheadDc: null,
        overtake: null,
      };
    });

    list.sort((a, b) => a.pos - b.pos);
    for (let i = 0; i < list.length; i++) {
      const ahead = i > 0 ? list[i - 1] : null;
      list[i].aheadDc = ahead?.dc ?? null;
      list[i].overtake = computeOvertakeProbability(
        list[i].tel,
        list[i].gapInfo.gapSeconds,
        ahead?.tel ?? null,
        list[i].gapInfo.status
      );
    }

    const q = query.trim().toLowerCase();
    const filtered = list.filter((r) => {
      if (q) {
        const hay = `${r.dc} ${r.meta.fullName} ${r.meta.team}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (filter === 'battle') {
        return r.gapInfo.status === 'RACING' && r.gapInfo.gapSeconds !== null && r.gapInfo.gapSeconds <= 1.5;
      }
      if (filter === 'push') {
        return r.overtake.tier === 'push' || r.overtake.tier === 'attack';
      }
      if (filter === 'ml') {
        return r.mlPred === 1 || (r.mlProb !== null && r.mlProb >= 0.15);
      }
      return true;
    });

    filtered.sort((a, b) => {
      if (sortBy === 'gap') {
        const ga = a.gapInfo.status === 'RACING' && a.gapInfo.gapSeconds !== null ? a.gapInfo.gapSeconds : 9999;
        const gb = b.gapInfo.status === 'RACING' && b.gapInfo.gapSeconds !== null ? b.gapInfo.gapSeconds : 9999;
        return ga - gb;
      }
      if (sortBy === 'prob') return b.overtake.pct - a.overtake.pct;
      if (sortBy === 'ml') return (b.mlProb ?? -1) - (a.mlProb ?? -1);
      if (sortBy === 'speed') return (Number(b.tel.speed) || 0) - (Number(a.tel.speed) || 0);
      if (sortBy === 'soc') return b.soc - a.soc;
      return a.pos - b.pos;
    });

    return filtered;
  }, [data, filter, sortBy, query]);

  if (!data?.positions) return null;

  return (
    <section className="flex-1 min-h-0 flex flex-col px-4 sm:px-6 pt-3 pb-4">
      <div className="max-w-[1440px] mx-auto w-full flex-1 min-h-0 flex flex-col bg-[#0e121a]/90 border border-white/[0.08] rounded-2xl overflow-hidden">
        {/* Toolbar */}
        <div className="shrink-0 px-4 py-3 border-b border-white/[0.06] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 flex-wrap">
            {FILTER_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                onClick={() => setFilter(opt.id)}
                className={`px-2.5 py-1 rounded-md text-[10px] font-semibold uppercase tracking-wider border transition-colors cursor-pointer ${
                  filter === opt.id
                    ? 'bg-white/12 text-white border-white/25'
                    : 'bg-white/[0.02] text-slate-400 border-white/[0.06] hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
            <span className="ml-2 text-[10px] font-mono text-slate-500">
              {rows.length} shown
            </span>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search driver or team..."
                className="pl-8 pr-3 py-1 rounded-md bg-black/30 border border-white/[0.08] text-[11px] font-mono text-white placeholder:text-slate-600 outline-none focus:border-white/25 w-44"
              />
            </div>

            <div className="flex items-center gap-1.5 bg-black/30 border border-white/[0.08] rounded-md px-2 py-1 text-[10px] font-mono text-slate-400">
              <ArrowUpDown className="w-3 h-3" />
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
                className="bg-transparent text-slate-200 outline-none cursor-pointer"
                aria-label="Sort drivers"
              >
                {SORT_OPTIONS.map((o) => (
                  <option key={o.id} value={o.id} className="bg-[#121722]">{o.label}</option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Scrollable table */}
        <div className="flex-1 min-h-0 overflow-auto">
          <table className="w-full border-collapse text-left min-w-[980px]">
            <thead className="sticky top-0 z-10 bg-[#0c1018]/95 backdrop-blur-md border-b border-white/[0.06]">
              <tr className="text-[10px] font-semibold uppercase tracking-widest text-slate-500">
                <th className="py-2.5 px-3 w-12">Pos</th>
                <th className="py-2.5 px-3 w-48">Driver</th>
                <th className="py-2.5 px-3 w-36 text-center">Signal</th>
                <th className="py-2.5 px-3 w-20 text-right">ML P(1)</th>
                <th className="py-2.5 px-3 w-24 text-right">Gap</th>
                <th className="py-2.5 px-3 w-24 text-right">Speed</th>
                <th className="py-2.5 px-3 w-24 text-right">Gear/RPM</th>
                <th className="py-2.5 px-3 w-28">SoC / kW</th>
                <th className="py-2.5 px-3 w-20">Tyre</th>
                <th className="py-2.5 px-3 w-36">Thr / Brk</th>
                <th className="py-2.5 px-3 w-28 text-right">Battle</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.035]">
              {rows.map((r) => {
                const spd = Number(r.tel.speed || 0);
                const rpm = Number(r.tel.rpm || 0);
                const thr = sanitizePct(r.tel.throttle);
                const brk = sanitizePct(r.tel.brake);
                const isSelA = r.dc === selectedA;
                const isSelB = r.dc === selectedB;

                return (
                  <tr
                    key={r.dc}
                    className={`transition-colors hover:bg-white/[0.035] ${
                      isSelA ? 'bg-[#e10600]/[0.06]' : isSelB ? 'bg-sky-500/[0.06]' : ''
                    }`}
                  >
                    <td className="py-2 px-3 font-mono text-xs text-slate-400 font-semibold">
                      {r.pos}
                    </td>

                    <td className="py-2 px-3">
                      <div className="flex items-center gap-2.5">
                        <span className="w-1 h-7 rounded-full shrink-0" style={{ backgroundColor: r.meta.color }} />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-semibold text-[13px] text-white tracking-wide">{r.meta.surname}</span>
                            <span className="font-mono text-[10px] text-slate-500">#{r.meta.number}</span>
                          </div>
                          <div className="text-[10px] text-slate-500 truncate">{r.meta.team}</div>
                        </div>
                      </div>
                    </td>

                    <td className="py-2 px-3 text-center">
                      <div className="flex items-center justify-center gap-1.5">
                        <span className={`px-2.5 py-0.5 rounded-full text-[9px] font-bold tracking-[0.08em] uppercase ${r.overtake.className}`}>
                          {r.overtake.label}
                        </span>
                        {r.overtake.tier !== 'leader' && r.overtake.tier !== 'none' && (
                          <span className="font-mono text-[10px] text-slate-400 w-7 text-right">
                            {r.overtake.pct}%
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="py-2 px-3 text-right font-mono text-[11px]">
                      {r.mlProb !== null ? (
                        <span className={r.mlPred === 1 ? 'text-[#ff6b6b] font-bold' : r.mlProb >= 0.1 ? 'text-amber-300' : 'text-slate-400'}>
                          {(r.mlProb * 100).toFixed(1)}%
                        </span>
                      ) : (
                        <span className="text-slate-600">—</span>
                      )}
                    </td>

                    <td className="py-2 px-3 text-right font-mono text-[11px]">
                      <span className={
                        r.gapInfo.status === 'LEADER'
                          ? 'text-sky-300 font-semibold'
                          : r.gapInfo.status === 'NO_TIMING'
                            ? 'text-slate-600'
                            : r.gapInfo.gapSeconds !== null && r.gapInfo.gapSeconds < 1.0
                              ? 'text-amber-300 font-semibold'
                              : 'text-slate-300'
                      }>
                        {r.gapInfo.display}
                      </span>
                    </td>

                    <td className="py-2 px-3 text-right font-mono text-[12px] text-white">
                      {spd.toFixed(0)} <span className="text-[9px] text-slate-500">km/h</span>
                    </td>

                    <td className="py-2 px-3 text-right font-mono text-[11px] text-slate-300">
                      <span className="text-slate-400 mr-1">G{r.tel.gear ?? '-'}</span>
                      <span>{rpm.toLocaleString()}</span>
                    </td>

                    <td className="py-2 px-3">
                      <div className="flex flex-col gap-0.5">
                        <div className="flex justify-between font-mono text-[10px]">
                          <span className={r.soc < 20 ? 'text-amber-400' : 'text-sky-300'}>{r.soc.toFixed(0)}%</span>
                          <span className="text-slate-500">{Math.round(r.mgukKw)}kW</span>
                        </div>
                        <div className="h-1 progress-bar-bg">
                          <div
                            className={`progress-bar-fill ${r.soc < 20 ? 'bg-gradient-soc-low' : 'bg-gradient-soc'}`}
                            style={{ width: `${r.soc}%` }}
                          />
                        </div>
                      </div>
                    </td>

                    <td className="py-2 px-3">
                      <div className="flex items-center gap-1.5">
                        <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[9px] font-black ${getTireStyle(r.tire.compound)}`}>
                          {r.tire.compound ? r.tire.compound.charAt(0) : '?'}
                        </span>
                        <span className="font-mono text-[11px] text-slate-400">
                          {r.tire.laps !== undefined ? `L${r.tire.laps}` : '-'}
                        </span>
                      </div>
                    </td>

                    <td className="py-2 px-3">
                      <div className="space-y-1">
                        <div className="flex items-center gap-1.5">
                          <div className="flex-1 h-1 progress-bar-bg">
                            <div className="progress-bar-fill bg-gradient-throttle" style={{ width: `${thr}%` }} />
                          </div>
                          <span className="w-7 text-right font-mono text-[9px] text-emerald-400">{thr}%</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <div className="flex-1 h-1 progress-bar-bg">
                            <div className="progress-bar-fill bg-gradient-brake" style={{ width: `${brk}%` }} />
                          </div>
                          <span className="w-7 text-right font-mono text-[9px] text-red-400">{brk}%</span>
                        </div>
                      </div>
                    </td>

                    <td className="py-2 px-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          onClick={() => onSelectBattleDriver(r.dc, 'A')}
                          className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold border cursor-pointer transition-colors ${
                            isSelA ? 'bg-[#e10600] text-white border-[#e10600]' : 'border-white/10 text-slate-400 hover:text-white hover:border-white/25'
                          }`}
                          title="Set as Driver A"
                        >
                          A
                        </button>
                        <button
                          onClick={() => onSelectBattleDriver(r.dc, 'B')}
                          className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold border cursor-pointer transition-colors ${
                            isSelB ? 'bg-sky-500 text-white border-sky-500' : 'border-white/10 text-slate-400 hover:text-white hover:border-white/25'
                          }`}
                          title="Set as Driver B"
                        >
                          B
                        </button>
                        {r.aheadDc && (
                          <button
                            onClick={() => onSelectPair(r.dc, r.aheadDc)}
                            className="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold border border-white/10 text-amber-300 hover:bg-amber-500/15 hover:border-amber-500/40 cursor-pointer transition-colors"
                            title={`Compare ${r.dc} vs ${r.aheadDc}`}
                          >
                            vs↑
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}

              {rows.length === 0 && (
                <tr>
                  <td colSpan={11} className="py-10 text-center text-xs font-mono text-slate-500">
                    No drivers match the current filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
