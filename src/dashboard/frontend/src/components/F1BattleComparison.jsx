import React, { useMemo } from 'react';
import { ArrowLeftRight, Crosshair, Zap } from 'lucide-react';
import {
  computeOvertakeProbability,
  computePairGap,
  findClosestBattle,
  getAvailableMgukKw,
  getDriverMeta,
  getTireStyle,
  sanitizePct,
} from '../utils/telemetry';

function ringGradientForTier(tier, pct) {
  const safe = Math.max(0, Math.min(100, pct));
  if (tier === 'push') return `conic-gradient(from 0deg, #ff6b6b 0%, #e10600 ${safe}%, rgba(255,255,255,0.06) ${safe}%)`;
  if (tier === 'attack') return `conic-gradient(from 0deg, #fde047 0%, #f97316 ${safe}%, rgba(255,255,255,0.06) ${safe}%)`;
  if (tier === 'battle') return `conic-gradient(from 0deg, #38bdf8 0%, #facc15 ${safe}%, rgba(255,255,255,0.06) ${safe}%)`;
  if (tier === 'leader') return `conic-gradient(from 0deg, #38bdf8 0%, #0284c7 100%)`;
  return `conic-gradient(from 0deg, #64748b 0%, #475569 ${safe}%, rgba(255,255,255,0.06) ${safe}%)`;
}

function DriverBattleColumn({
  side,
  selectedDc,
  onSelect,
  driverOptions,
  driver,
  roleLabel,
  deltaSpeed,
  deltaSoc,
  alignRight,
}) {
  if (!driver) return null;
  const thr = sanitizePct(driver.tel.throttle);
  const brk = sanitizePct(driver.tel.brake);
  const soc = Math.max(0, Math.min(100, Number(driver.tel.soc ?? 50)));
  const mgukKw = driver.tel.mguk_kw ?? getAvailableMgukKw(soc, true);

  return (
    <div className={`flex-1 min-w-0 flex flex-col gap-3 ${alignRight ? 'items-end text-right' : 'items-start text-left'}`}>
      {/* Selector + Role */}
      <div className={`flex items-center gap-2 flex-wrap ${alignRight ? 'justify-end' : 'justify-start'}`}>
        <select
          className="bg-[#161c28] border border-white/10 text-white text-[11px] font-mono uppercase tracking-wider rounded-md px-2.5 py-1 outline-none focus:border-[#e10600] cursor-pointer hover:border-white/25 transition-colors"
          value={selectedDc}
          onChange={(e) => onSelect && onSelect(e.target.value)}
          aria-label={`Select Driver ${side}`}
        >
          {driverOptions.map(({ dc, pos }) => (
            <option key={dc} value={dc}>
              P{pos} — {dc}
            </option>
          ))}
        </select>
        {roleLabel && (
          <span
            className={`px-2 py-0.5 rounded text-[9px] font-bold uppercase tracking-[0.14em] border ${
              roleLabel === 'ATTACKER'
                ? 'bg-[#e10600]/15 text-[#ff6b6b] border-[#e10600]/40'
                : roleLabel === 'DEFENDER'
                  ? 'bg-sky-500/15 text-sky-300 border-sky-500/40'
                  : 'bg-white/5 text-slate-400 border-white/10'
            }`}
          >
            {roleLabel}
          </span>
        )}
      </div>

      {/* Name & Team bar */}
      <div className={`flex items-center gap-3 ${alignRight ? 'flex-row-reverse' : 'flex-row'}`}>
        <div
          className="w-1.5 h-11 rounded-full shrink-0"
          style={{ backgroundColor: driver.meta.color }}
        />
        <div className="min-w-0">
          <div className="flex items-baseline gap-2 flex-wrap">
            <span className="font-mono text-xs text-slate-400">P{driver.pos}</span>
            <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white truncate">
              {driver.meta.surname}
            </h2>
          </div>
          <div className="text-[11px] text-slate-400 font-medium truncate">
            #{driver.meta.number} · {driver.meta.team}
          </div>
        </div>
      </div>

      {/* Key Metrics */}
      <div className={`grid grid-cols-3 gap-x-5 gap-y-2 w-full max-w-md pt-1 ${alignRight ? 'justify-items-end' : 'justify-items-start'}`}>
        <div>
          <div className="text-[9px] uppercase tracking-widest text-slate-500">Speed</div>
          <div className="font-mono text-sm font-semibold text-white">
            {Number(driver.tel.speed || 0).toFixed(0)} <span className="text-[10px] text-slate-400">km/h</span>
          </div>
          {deltaSpeed !== null && (
            <div className={`font-mono text-[10px] ${deltaSpeed > 0 ? 'text-emerald-400' : deltaSpeed < 0 ? 'text-red-400' : 'text-slate-500'}`}>
              {deltaSpeed > 0 ? '+' : ''}{deltaSpeed.toFixed(1)} Δ
            </div>
          )}
        </div>

        <div>
          <div className="text-[9px] uppercase tracking-widest text-slate-500 flex items-center gap-1">
            <Zap className="w-2.5 h-2.5 text-sky-400" /> SoC / kW
          </div>
          <div className="font-mono text-sm font-semibold text-sky-300">
            {soc.toFixed(0)}% <span className="text-[10px] text-slate-400">{Math.round(mgukKw)}kW</span>
          </div>
          {deltaSoc !== null && (
            <div className={`font-mono text-[10px] ${deltaSoc > 0 ? 'text-emerald-400' : deltaSoc < 0 ? 'text-amber-400' : 'text-slate-500'}`}>
              {deltaSoc > 0 ? '+' : ''}{deltaSoc.toFixed(0)}% Δ
            </div>
          )}
        </div>

        <div>
          <div className="text-[9px] uppercase tracking-widest text-slate-500">Tyre / Gear</div>
          <div className={`flex items-center gap-1.5 mt-0.5 ${alignRight ? 'justify-end' : 'justify-start'}`}>
            <span className={`w-4 h-4 rounded-full flex items-center justify-center text-[9px] font-black ${getTireStyle(driver.tire.compound)}`}>
              {driver.tire.compound ? driver.tire.compound.charAt(0) : '?'}
            </span>
            <span className="font-mono text-xs text-slate-200">
              L{driver.tire.laps ?? '-'}
            </span>
            <span className="font-mono text-[10px] text-slate-500">
              G{driver.tel.gear ?? '-'}
            </span>
          </div>
          <div className="font-mono text-[10px] text-slate-500">
            {Number(driver.tel.rpm || 0).toLocaleString()} rpm
          </div>
        </div>
      </div>

      {/* Pedal + SoC mini bars */}
      <div className="w-full max-w-md space-y-1.5 pt-1">
        <div className="flex items-center gap-2 text-[10px] font-mono">
          <span className="w-7 text-slate-500">THR</span>
          <div className="flex-1 h-1.5 progress-bar-bg">
            <div className="progress-bar-fill bg-gradient-throttle" style={{ width: `${thr}%` }} />
          </div>
          <span className="w-8 text-right text-emerald-400">{thr}%</span>
        </div>
        <div className="flex items-center gap-2 text-[10px] font-mono">
          <span className="w-7 text-slate-500">BRK</span>
          <div className="flex-1 h-1.5 progress-bar-bg">
            <div className="progress-bar-fill bg-gradient-brake" style={{ width: `${brk}%` }} />
          </div>
          <span className="w-8 text-right text-red-400">{brk}%</span>
        </div>
        <div className="flex items-center gap-2 text-[10px] font-mono">
          <span className="w-7 text-slate-500">SOC</span>
          <div className="flex-1 h-1.5 progress-bar-bg">
            <div className={`progress-bar-fill ${soc < 20 ? 'bg-gradient-soc-low' : 'bg-gradient-soc'}`} style={{ width: `${soc}%` }} />
          </div>
          <span className={`w-8 text-right ${soc < 20 ? 'text-amber-400' : 'text-sky-400'}`}>{soc.toFixed(0)}%</span>
        </div>
      </div>
    </div>
  );
}

export function F1BattleComparison({ data, driverA, driverB, onSelectDriverA, onSelectDriverB }) {
  const driverOptions = useMemo(() => {
    if (!data?.positions) return [];
    return Object.entries(data.positions)
      .sort((a, b) => (parseInt(a[1], 10) || 99) - (parseInt(b[1], 10) || 99))
      .map(([dc, pos]) => ({ dc, pos }));
  }, [data]);

  const buildDriver = (dc) => {
    if (!dc || !data) return null;
    return {
      dc,
      pos: parseInt(data?.positions?.[dc], 10) || 99,
      tel: data?.telemetry?.[dc] || {},
      tire: data?.tires?.[dc] || {},
      meta: getDriverMeta(dc, data),
    };
  };

  const dA = buildDriver(driverA);
  const dB = buildDriver(driverB);

  const battle = useMemo(() => {
    if (!dA || !dB) return null;
    const isSame = dA.dc === dB.dc;
    const aIsBehind = dA.pos > dB.pos;
    const attacker = isSame ? null : (aIsBehind ? dA : dB);
    const defender = isSame ? null : (aIsBehind ? dB : dA);

    const gap = isSame ? null : computePairGap(dA.dc, dB.dc, data);
    const speedDeltaA = isSame ? null : (Number(dA.tel.speed || 0) - Number(dB.tel.speed || 0));
    const speedDeltaB = isSame ? null : -speedDeltaA;
    const socA = Number(dA.tel.soc ?? 50);
    const socB = Number(dB.tel.soc ?? 50);
    const socDeltaA = isSame ? null : (socA - socB);
    const socDeltaB = isSame ? null : -socDeltaA;

    const timingStatus = isSame || gap === null ? 'NO_TIMING' : (gap >= 999 ? 'LAPPED' : 'RACING');
    const ov = attacker
      ? computeOvertakeProbability(attacker.tel, gap, defender?.tel, timingStatus)
      : { pct: 0, label: 'SAME DRIVER', className: 'badge-none', tier: 'none' };

    const attackerMlProb = attacker?.tel?.ml_prob;
    const attackerMlPred = attacker?.tel?.ml_pred ?? attacker?.tel?.prediction;

    return {
      isSame,
      roleA: isSame ? 'SAME' : (aIsBehind ? 'ATTACKER' : 'DEFENDER'),
      roleB: isSame ? 'SAME' : (aIsBehind ? 'DEFENDER' : 'ATTACKER'),
      gap,
      speedDeltaA,
      speedDeltaB,
      socDeltaA,
      socDeltaB,
      ov,
      attackerDc: attacker?.dc,
      attackerMlProb,
      attackerMlPred,
    };
  }, [dA, dB, data]);

  const handleSwap = () => {
    onSelectDriverA(driverB);
    onSelectDriverB(driverA);
  };

  const handleTopBattle = () => {
    const closest = findClosestBattle(data);
    if (closest) {
      onSelectDriverA(closest.attacker);
      onSelectDriverB(closest.defender);
    }
  };

  return (
    <section className="shrink-0 px-4 sm:px-6 pt-3">
      <div className="max-w-[1440px] mx-auto bg-[#0e121a]/95 border border-white/[0.08] rounded-2xl p-5 sm:p-6 relative overflow-hidden">
        {/* Top subtle accent line */}
        <div className="absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/15 to-transparent" />

        {/* Small utility header */}
        <div className="flex items-center justify-between gap-2 mb-4 pb-3 border-b border-white/[0.06]">
          <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">
            Head-to-Head Battle Analysis
          </span>
          <div className="flex items-center gap-2">
            <button
              onClick={handleSwap}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[10px] font-mono uppercase tracking-wider text-slate-300 bg-white/[0.04] border border-white/[0.08] hover:border-white/25 hover:text-white transition-colors cursor-pointer"
              title="Swap Driver A and B"
            >
              <ArrowLeftRight className="w-3 h-3" /> Swap
            </button>
            <button
              onClick={handleTopBattle}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[10px] font-mono uppercase tracking-wider text-amber-300 bg-amber-500/10 border border-amber-500/30 hover:bg-amber-500/20 transition-colors cursor-pointer"
              title="Select closest active gap on track"
            >
              <Crosshair className="w-3 h-3" /> Closest Battle
            </button>
          </div>
        </div>

        {/* Main 3-column comparison */}
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-6">
          <DriverBattleColumn
            side="A"
            selectedDc={driverA}
            onSelect={onSelectDriverA}
            driverOptions={driverOptions}
            driver={dA}
            roleLabel={battle?.roleA}
            deltaSpeed={battle?.speedDeltaA ?? null}
            deltaSoc={battle?.socDeltaA ?? null}
            alignRight={false}
          />

          {/* Center Ring & Transparency Panel */}
          {battle && (
            <div className="shrink-0 flex flex-col items-center justify-center px-4 lg:px-8 border-y lg:border-y-0 lg:border-x border-white/[0.06] py-4 lg:py-0">
              <div className="w-28 h-28 rounded-full flex items-center justify-center relative bg-black/40 border border-white/[0.06]">
                <div
                  className="absolute inset-0 rounded-full"
                  style={{
                    background: ringGradientForTier(battle.ov.tier, battle.ov.pct),
                    WebkitMask: 'radial-gradient(transparent 59%, black 61%)',
                    mask: 'radial-gradient(transparent 59%, black 61%)',
                  }}
                />
                <div className="flex flex-col items-center justify-center relative z-10">
                  <span className="text-3xl font-extrabold font-mono text-white leading-none">
                    {battle.ov.pct}<span className="text-base text-slate-400">%</span>
                  </span>
                  <span className="text-[8px] uppercase tracking-[0.2em] text-slate-400 mt-1">
                    HYBRID PROB
                  </span>
                </div>
              </div>

              <span className={`mt-2.5 px-3 py-0.5 rounded-full text-[9px] font-bold tracking-[0.12em] uppercase ${battle.ov.className}`}>
                {battle.ov.label}
              </span>

              <div className="mt-2.5 flex items-center gap-3 text-[10px] font-mono text-slate-400">
                <span>
                  GAP{' '}
                  <strong className="text-white">
                    {battle.gap === null ? 'N/A' : battle.gap >= 999 ? 'LAPPED' : `${battle.gap.toFixed(3)}s`}
                  </strong>
                </span>
                {battle.attackerDc && battle.attackerMlProb !== undefined && (
                  <span className="border-l border-white/10 pl-3">
                    ML{' '}
                    <strong className={battle.attackerMlPred === 1 ? 'text-[#ff6b6b]' : 'text-sky-300'}>
                      {(battle.attackerMlProb * 100).toFixed(1)}%
                    </strong>
                  </span>
                )}
              </div>
            </div>
          )}

          <DriverBattleColumn
            side="B"
            selectedDc={driverB}
            onSelect={onSelectDriverB}
            driverOptions={driverOptions}
            driver={dB}
            roleLabel={battle?.roleB}
            deltaSpeed={battle?.speedDeltaB ?? null}
            deltaSoc={battle?.socDeltaB ?? null}
            alignRight={true}
          />
        </div>
      </div>
    </section>
  );
}
