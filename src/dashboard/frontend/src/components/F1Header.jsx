import React from 'react';
import { Activity, Database, SlidersHorizontal, Pause, Play, Thermometer } from 'lucide-react';

const NAV_ITEMS = [
  { id: 'live', label: 'Live Telemetry', icon: Activity },
  { id: 'model', label: 'Model & Data', icon: Database },
  { id: 'simulator', label: 'Simulator', icon: SlidersHorizontal },
];

export function F1Header({ data, activeTab, onChangeTab, paused, onTogglePaused, isStale }) {
  const isCarDataReal = data?.car_data_received === true;
  const sessionStatus = data?.session_status || 'Waiting';

  const currentLap = data?.current_lap
    ?? (data?.num_laps && Object.keys(data.num_laps).length > 0
      ? Math.max(...Object.values(data.num_laps).map((n) => parseInt(n, 10) || 0))
      : null);
  const totalLaps = data?.total_laps ?? null;

  const trackTemp = data?.weather?.track_temp;
  const rain = String(data?.weather?.rain ?? '0') === '1';
  const driverCount = data?.positions ? Object.keys(data.positions).length : 0;

  return (
    <header className="w-full shrink-0 flex flex-col select-none relative z-20 bg-[#0b0e15]/90 backdrop-blur-xl border-b border-white/[0.08]">
      <div className="h-[2px] w-full bg-gradient-to-r from-[#e10600] via-[#ff5555] to-transparent" />

      <div className="h-14 px-4 sm:px-6 flex items-center justify-between gap-3">
        {/* Left: Brand */}
        <div className="flex items-center gap-3 min-w-0">
          <span className="px-2 py-0.5 rounded text-[10px] font-black tracking-[0.16em] uppercase bg-[#e10600] text-white shrink-0">
            F1 2026
          </span>
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-white font-bold tracking-[0.06em] text-sm uppercase whitespace-nowrap text-glow-red">
              PUSH TO GO
            </span>
            <span className="text-white/35 text-xs hidden xl:inline truncate">
              Research Telemetry &amp; Overtake Console
            </span>
          </div>
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              !data
                ? 'bg-slate-500'
                : isCarDataReal
                  ? isStale
                    ? 'bg-amber-400'
                    : 'bg-emerald-400 dot-blink'
                  : 'bg-orange-400 dot-blink'
            }`}
            title={
              !data
                ? 'No stream data'
                : isCarDataReal
                  ? isStale
                    ? 'Snapshot telemetry (recorded session)'
                    : 'Live real CarData.z stream'
                  : 'Simulated / timing-only telemetry'
            }
          />
        </div>

        {/* Center: View Tabs */}
        <nav className="flex items-center bg-white/[0.04] border border-white/[0.08] rounded-lg p-0.5 gap-0.5">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                onClick={() => onChangeTab(id)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[11px] font-semibold tracking-wide transition-all cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#e10600] text-white shadow-sm shadow-[#e10600]/40'
                    : 'text-slate-400 hover:text-white hover:bg-white/[0.06]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span className="hidden md:inline">{label}</span>
              </button>
            );
          })}
        </nav>

        {/* Right: Session Status */}
        <div className="flex items-center gap-2 shrink-0">
          {trackTemp && (
            <div className="hidden lg:flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-white/[0.08] bg-white/[0.03] text-[11px] font-mono text-slate-300">
              <Thermometer className="w-3 h-3 text-slate-400" />
              <span>{trackTemp}°C</span>
              {rain && <span className="text-sky-400 font-bold">WET</span>}
            </div>
          )}

          {currentLap !== null && (
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-white/[0.08] bg-white/[0.03] text-[11px] font-mono text-slate-200">
              <span className="text-slate-500">LAP</span>
              <span className="font-semibold">
                {currentLap}{totalLaps ? `/${totalLaps}` : ''}
              </span>
            </div>
          )}

          <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-white/[0.08] bg-white/[0.03] text-[10px] font-mono uppercase tracking-wider text-slate-300">
            <span className={isStale ? 'text-amber-400' : 'text-emerald-400'}>
              {isStale ? 'SNAPSHOT' : sessionStatus}
            </span>
            {driverCount > 0 && <span className="text-slate-500">· {driverCount} CARS</span>}
          </div>

          <button
            onClick={onTogglePaused}
            title={paused ? 'Resume polling' : 'Pause polling'}
            className="p-1.5 rounded-md border border-white/[0.08] bg-white/[0.03] text-slate-300 hover:text-white hover:border-white/20 transition-colors cursor-pointer"
          >
            {paused ? <Play className="w-3.5 h-3.5 text-emerald-400" /> : <Pause className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>
    </header>
  );
}
