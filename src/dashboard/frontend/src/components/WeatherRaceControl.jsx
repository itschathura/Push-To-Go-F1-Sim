import React, { useState } from 'react';
import { CloudRain, Wind, Droplets, Gauge, ChevronDown, ChevronUp, Radio } from 'lucide-react';

function flagBadgeStyle(flag, message) {
  const f = String(flag || '').toUpperCase();
  const m = String(message || '').toUpperCase();
  if (f === 'RED') return 'text-red-400 border-red-500/40 bg-red-500/10';
  if (f === 'YELLOW' || m.includes('SAFETY CAR')) return 'text-amber-300 border-amber-500/40 bg-amber-500/10';
  if (f === 'CLEAR' || f === 'GREEN' || m.includes('OVERTAKE ENABLED')) return 'text-emerald-300 border-emerald-500/40 bg-emerald-500/10';
  return 'text-slate-300 border-white/10 bg-white/[0.04]';
}

export function WeatherRaceControl({ data }) {
  const [expanded, setExpanded] = useState(false);

  const w = data?.weather || {};
  const flags = Array.isArray(data?.flags) ? [...data.flags].reverse() : [];
  const latest = flags[0];
  const isWet = String(w.rain ?? '0') === '1';

  return (
    <div className="shrink-0 px-4 sm:px-6 pt-3">
      <div className="max-w-[1440px] mx-auto bg-[#0e121a]/90 border border-white/[0.07] rounded-xl overflow-hidden">
        <div className="px-4 py-2 flex flex-wrap items-center justify-between gap-3">
          {/* Weather chips */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono text-slate-300">
            <span className="text-[10px] uppercase tracking-widest text-slate-500 font-semibold">Track</span>
            {w.track_temp && (
              <span className="text-white font-semibold">TRK {w.track_temp}°C</span>
            )}
            {w.air_temp && <span>AIR {w.air_temp}°C</span>}
            {w.humidity && (
              <span className="flex items-center gap-1 text-slate-400">
                <Droplets className="w-3 h-3" /> {w.humidity}%
              </span>
            )}
            {w.wind_speed && (
              <span className="flex items-center gap-1 text-slate-400">
                <Wind className="w-3 h-3" /> {w.wind_speed} m/s
              </span>
            )}
            {w.pressure && (
              <span className="hidden md:flex items-center gap-1 text-slate-400">
                <Gauge className="w-3 h-3" /> {w.pressure} hPa
              </span>
            )}
            <span className={`flex items-center gap-1 font-semibold ${isWet ? 'text-sky-400' : 'text-emerald-400/90'}`}>
              <CloudRain className="w-3 h-3" /> {isWet ? 'RAIN' : 'DRY'}
            </span>
          </div>

          {/* Race control latest + expand */}
          <button
            onClick={() => setExpanded((e) => !e)}
            className="flex items-center gap-2 text-[11px] font-mono text-slate-300 hover:text-white transition-colors cursor-pointer min-w-0 max-w-full"
          >
            <Radio className="w-3 h-3 text-amber-400 shrink-0" />
            {latest ? (
              <span className={`px-2 py-0.5 rounded border text-[10px] truncate max-w-[340px] ${flagBadgeStyle(latest.flag, latest.message)}`}>
                {latest.message}
              </span>
            ) : (
              <span className="text-slate-500 text-[10px]">No race control messages</span>
            )}
            <span className="text-[10px] text-slate-500 shrink-0">({flags.length})</span>
            {expanded ? <ChevronUp className="w-3.5 h-3.5 shrink-0" /> : <ChevronDown className="w-3.5 h-3.5 shrink-0" />}
          </button>
        </div>

        {expanded && flags.length > 0 && (
          <div className="border-t border-white/[0.06] max-h-40 overflow-y-auto px-4 py-2 space-y-1 bg-black/25">
            {flags.slice(0, 15).map((item, idx) => (
              <div key={`${item.time}-${idx}`} className="flex items-start gap-2.5 text-[11px] font-mono py-0.5">
                <span className="text-slate-500 shrink-0">
                  {item.time ? item.time.slice(11, 19) : '--:--:--'}
                </span>
                {item.flag && (
                  <span className={`px-1.5 rounded text-[9px] font-bold uppercase border shrink-0 ${flagBadgeStyle(item.flag, item.message)}`}>
                    {item.flag}
                  </span>
                )}
                <span className="text-slate-300">{item.message}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
