import { DRIVER_FULL_NAMES, DRIVER_NUMBERS, DRIVER_TEAM, TEAM_COLORS } from '../constants';

/**
 * Parse a gap string or number safely.
 * Returns:
 *   null   -> leader ("LAP 13"), missing, negative, or unparseable
 *   999.0  -> lapped car ("+1L", "2L")
 *   number -> gap in seconds (>= 0)
 */
export function parseGapSeconds(val) {
  if (val === null || val === undefined || val === '') return null;
  const raw = String(val).trim().toUpperCase();
  if (raw.startsWith('LAP')) return null;
  const cleaned = raw.replace(/\+/g, '').replace(/S$/i, '').trim();
  if (cleaned.includes('L')) return 999.0;
  const num = parseFloat(cleaned);
  if (!Number.isFinite(num) || num < 0) return null;
  return num;
}

/**
 * Resolve timing status and effective gap to car ahead for a driver.
 * Prevents P1 leader and retired/no-timing cars (e.g. P22 with gap_seconds=0.0)
 * from falsely showing bumper-to-bumper overtake signals.
 */
export function resolveDriverGap(dc, data) {
  const posRaw = data?.positions?.[dc];
  const pos = parseInt(posRaw, 10) || 99;
  const leaderStr = String(data?.gaps_to_leader?.[dc] ?? '').trim().toUpperCase();
  const aheadStr = String(data?.gaps_to_ahead?.[dc] ?? '').trim();
  const tel = data?.telemetry?.[dc] || {};

  if (pos === 1 || leaderStr.startsWith('LAP')) {
    return { status: 'LEADER', gapSeconds: null, display: 'LEADER' };
  }

  const parsedAhead = parseGapSeconds(aheadStr);
  if (parsedAhead !== null) {
    if (parsedAhead >= 999) {
      return { status: 'LAPPED', gapSeconds: 999, display: aheadStr || '+1L' };
    }
    return { status: 'RACING', gapSeconds: parsedAhead, display: `+${parsedAhead.toFixed(3)}s` };
  }

  // Backend-enriched effective gap takes precedence if present
  if (tel.timing_status === 'NO_TIMING') {
    return { status: 'NO_TIMING', gapSeconds: null, display: 'NO TIMING' };
  }

  const parsedTelGap = parseGapSeconds(tel.gap_seconds);
  if (aheadStr === '' && (parsedTelGap === null || parsedTelGap === 0)) {
    return { status: 'NO_TIMING', gapSeconds: null, display: 'NO TIMING' };
  }

  if (parsedTelGap !== null && parsedTelGap < 999) {
    return { status: 'RACING', gapSeconds: parsedTelGap, display: `+${parsedTelGap.toFixed(3)}s` };
  }

  return { status: 'NO_TIMING', gapSeconds: null, display: '—' };
}

/**
 * Matches src/common/soc_calculator.py calculate_available_mguk_power().
 */
export function getAvailableMgukKw(soc, isOvertakeZone = true) {
  const clamped = Math.max(0, Math.min(100, Number(soc) || 0));
  const maxPower = isOvertakeZone ? 350.0 : 250.0;
  if (clamped >= 50.0) return maxPower;
  if (clamped >= 15.0) {
    const ratio = (clamped - 15.0) / (50.0 - 15.0);
    return 120.0 + ratio * (maxPower - 120.0);
  }
  return Math.max(0, (clamped / 15.0) * 120.0);
}

/**
 * Shared overtake heuristic matching backend /api/predict _compute_hybrid_score().
 * Uses consistent SoC fallback (50%) across both Battle Comparison and Drivers Table.
 */
export function computeOvertakeProbability(
  tel,
  gapAhead,
  aheadTel = null,
  timingStatus = 'RACING'
) {
  if (timingStatus === 'LEADER') {
    return { pct: 0, label: 'LEADER', className: 'badge-leader', tier: 'leader' };
  }
  if (timingStatus === 'NO_TIMING' || timingStatus === 'LAPPED' || !tel) {
    return { pct: 0, label: timingStatus === 'LAPPED' ? 'LAPPED' : 'NO TIMING', className: 'badge-none', tier: 'none' };
  }

  if (gapAhead === null || gapAhead === undefined || !Number.isFinite(gapAhead) || gapAhead < 0 || gapAhead >= 999) {
    return { pct: 0, label: 'NO TIMING', className: 'badge-none', tier: 'none' };
  }

  const throttle = Math.min(100, Math.max(0, Number(tel.throttle) || 0));
  if (gapAhead > 5.0) {
    return {
      pct: Math.min(10, Math.max(0, Math.round(throttle * 0.1))),
      label: 'CRUISING',
      className: 'badge-hold',
      tier: 'hold',
    };
  }

  const pred = Number(tel.ml_pred ?? tel.prediction ?? 0);
  let score = 15;

  if (gapAhead < 0.4) score += 35;
  else if (gapAhead < 0.8) score += 25;
  else if (gapAhead < 1.5) score += 15;
  else if (gapAhead < 3.0) score += 6;

  if (pred === 1) score += 20;

  if (aheadTel) {
    const relSpeed = (Number(tel.speed) || 0) - (Number(aheadTel.speed) || 0);
    if (relSpeed > 10) score += 12;
    else if (relSpeed > 4) score += 6;
    else if (relSpeed < -5) score -= 8;
  }

  const attackerSoc = tel.soc !== undefined && tel.soc !== null ? Number(tel.soc) : 50;
  const defenderSoc = aheadTel?.soc !== undefined && aheadTel?.soc !== null ? Number(aheadTel.soc) : 50;
  const socDelta = attackerSoc - defenderSoc;

  if (socDelta > 25) score += 10;
  else if (socDelta > 10) score += 5;
  else if (socDelta < -20) score -= 10;
  if (attackerSoc < 20) score -= 14;

  const pct = Math.min(98, Math.max(3, Math.round(score)));

  if (pct >= 75) return { pct, label: 'PUSH TO GO', className: 'badge-push-to-go glow-red', tier: 'push' };
  if (pct >= 55) return { pct, label: 'ATTACKING', className: 'badge-attacking', tier: 'attack' };
  if (pct >= 40) return { pct, label: 'IN BATTLE', className: 'badge-in-battle', tier: 'battle' };
  return { pct, label: 'CRUISING', className: 'badge-hold', tier: 'hold' };
}

export function getDriverMeta(dc, data) {
  const meta = data?.driver_meta?.[dc] || {};
  const team = meta.team || DRIVER_TEAM[dc] || 'Unknown';
  const color = meta.team_color || TEAM_COLORS[team] || '#64748b';
  const fullName = meta.full_name || DRIVER_FULL_NAMES[dc] || dc;
  const parts = fullName.trim().split(/\s+/);
  const surname = parts[parts.length - 1].toUpperCase();
  const number = meta.number || DRIVER_NUMBERS[dc] || '—';
  return { team, color, fullName, surname, number };
}

/**
 * Compute real time gap between two drivers from gaps_to_leader (handles "LAP X" leader string cleanly!).
 */
export function computePairGap(dcA, dcB, data) {
  if (!dcA || !dcB || dcA === dcB) return null;

  const posA = parseInt(data?.positions?.[dcA], 10) || 99;
  const posB = parseInt(data?.positions?.[dcB], 10) || 99;

  const getLeaderOffset = (dc, pos) => {
    if (pos === 1) return 0.0;
    const raw = String(data?.gaps_to_leader?.[dc] ?? '').trim().toUpperCase();
    if (raw.startsWith('LAP')) return 0.0;
    const parsed = parseGapSeconds(raw);
    if (parsed === null || parsed >= 999) return null;
    return parsed;
  };

  const offA = getLeaderOffset(dcA, posA);
  const offB = getLeaderOffset(dcB, posB);

  if (offA !== null && offB !== null) {
    return Math.abs(offA - offB);
  }

  // Fallback only for adjacent cars if direct IntervalToPositionAhead is valid
  if (Math.abs(posA - posB) === 1) {
    const chaser = posA > posB ? dcA : dcB;
    const resolved = resolveDriverGap(chaser, data);
    if (resolved.status === 'RACING' && resolved.gapSeconds !== null) {
      return resolved.gapSeconds;
    }
  }

  return null;
}

/**
 * Find the closest active racing battle pair in the field.
 */
export function findClosestBattle(data) {
  if (!data?.positions) return null;
  const sorted = Object.entries(data.positions)
    .map(([dc, posStr]) => ({ dc, pos: parseInt(posStr, 10) || 99 }))
    .sort((a, b) => a.pos - b.pos);

  let best = null;
  for (let i = 1; i < sorted.length; i++) {
    const chaser = sorted[i].dc;
    const ahead = sorted[i - 1].dc;
    const resolved = resolveDriverGap(chaser, data);
    if (resolved.status === 'RACING' && resolved.gapSeconds !== null && resolved.gapSeconds > 0) {
      if (!best || resolved.gapSeconds < best.gap) {
        best = { attacker: chaser, defender: ahead, gap: resolved.gapSeconds };
      }
    }
  }
  return best;
}

export function getTireStyle(compound) {
  switch (String(compound || '').toUpperCase()) {
    case 'SOFT': return 'bg-[#e10600] text-white';
    case 'MEDIUM': return 'bg-[#facc15] text-black';
    case 'HARD': return 'bg-slate-100 text-black';
    case 'INTERMEDIATE': return 'bg-[#10b981] text-white';
    case 'WET': return 'bg-[#0284c7] text-white';
    default: return 'bg-white/10 text-white/70 border border-white/20';
  }
}

export function sanitizePct(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  if (n > 100) return 0; // F1 104 end-of-session sentinel
  return Math.max(0, Math.min(100, Math.round(n)));
}
