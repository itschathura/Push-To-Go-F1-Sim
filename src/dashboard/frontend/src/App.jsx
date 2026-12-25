import React, { useState, useMemo } from 'react';
import { useTelemetry } from './hooks/useTelemetry';
import { findClosestBattle } from './utils/telemetry';
import { F1Header } from './components/F1Header';
import { WeatherRaceControl } from './components/WeatherRaceControl';
import { F1BattleComparison } from './components/F1BattleComparison';
import { F1DriversTable } from './components/F1DriversTable';
import { ModelResearchView } from './components/ModelResearchView';
import { ConditionSimulator } from './components/ConditionSimulator';

export default function App() {
  const { data, error, paused, togglePaused, isStale } = useTelemetry(250);
  const [activeTab, setActiveTab] = useState('live');

  // Null means "auto-select the closest active battle on track"
  const [selectedA, setSelectedA] = useState(null);
  const [selectedB, setSelectedB] = useState(null);

  const { driverA, driverB } = useMemo(() => {
    if (!data?.positions) return { driverA: selectedA || '', driverB: selectedB || '' };
    const sorted = Object.entries(data.positions)
      .sort((a, b) => (parseInt(a[1], 10) || 99) - (parseInt(b[1], 10) || 99))
      .map(([dc]) => dc);

    const closest = findClosestBattle(data);
    const defaultA = closest?.attacker ?? sorted[1] ?? sorted[0] ?? '';
    const defaultB = closest?.defender ?? sorted[0] ?? '';

    const resolvedA = selectedA && data.positions[selectedA] ? selectedA : defaultA;
    const resolvedB = selectedB && data.positions[selectedB] ? selectedB : defaultB;
    return { driverA: resolvedA, driverB: resolvedB };
  }, [data, selectedA, selectedB]);

  const handleSelectBattleDriver = (dc, slot) => {
    if (slot === 'A') setSelectedA(dc);
    else if (slot === 'B') setSelectedB(dc);
  };

  const handleSelectPair = (attackerDc, defenderDc) => {
    setSelectedA(attackerDc);
    setSelectedB(defenderDc);
  };

  const isWaiting = activeTab === 'live' && (!data || !!data.error || !!error);

  return (
    <div className="w-screen h-screen flex flex-col overflow-hidden text-[#f1f5f9]">
      <F1Header
        data={data}
        activeTab={activeTab}
        onChangeTab={setActiveTab}
        paused={paused}
        onTogglePaused={togglePaused}
        isStale={isStale}
      />

      {activeTab === 'live' && isWaiting && (
        <div className="flex-1 flex flex-col items-center justify-center gap-5 px-6 text-center">
          <div
            className="w-14 h-14 rounded-full border-2 border-white/10"
            style={{
              background: 'conic-gradient(from 0deg, #e10600 0%, transparent 70%)',
              WebkitMask: 'radial-gradient(transparent 58%, black 60%)',
              mask: 'radial-gradient(transparent 58%, black 60%)',
              animation: 'spin 1.1s linear infinite',
            }}
          />
          <div className="space-y-1.5">
            <div className="text-white font-semibold text-sm tracking-widest uppercase">
              {error ? 'Connection Error' : 'Waiting for telemetry stream...'}
            </div>
            <div className="text-slate-400 text-xs font-mono max-w-md">
              {error
                ? `${error} — you can still switch to Model & Data or Simulator tabs.`
                : 'Start tail_streamer.py or run src/run_offline.py to populate live_state.json.'}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'live' && !isWaiting && (
        <main className="flex-1 min-h-0 flex flex-col overflow-hidden">
          <WeatherRaceControl data={data} />
          <F1BattleComparison
            data={data}
            driverA={driverA}
            driverB={driverB}
            onSelectDriverA={setSelectedA}
            onSelectDriverB={setSelectedB}
          />
          <F1DriversTable
            data={data}
            onSelectBattleDriver={handleSelectBattleDriver}
            onSelectPair={handleSelectPair}
            selectedA={driverA}
            selectedB={driverB}
          />
        </main>
      )}

      {activeTab === 'model' && <ModelResearchView />}
      {activeTab === 'simulator' && <ConditionSimulator />}
    </div>
  );
}
