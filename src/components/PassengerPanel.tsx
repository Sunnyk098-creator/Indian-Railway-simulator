import React from 'react';
import { Users, X } from 'lucide-react';
import { PassengerActivityStats } from '../sim/types';

interface PassengerPanelProps {
  stats: PassengerActivityStats;
  stationStopPhase: 'none' | 'boarding' | 'ready';
  boardingSecondsLeft: number;
  activeCoachIndex: number | null;
  onClose: () => void;
}

export const PassengerPanel: React.FC<PassengerPanelProps> = ({
  stats,
  stationStopPhase,
  boardingSecondsLeft,
  activeCoachIndex,
  onClose,
}) => {
  const totalExchangeTarget = stats.boardingTarget + stats.alightingTarget;
  const totalExchangeDone = Math.min(
    totalExchangeTarget,
    stats.boardingDone + stats.alightingDone
  );
  const progressPct =
    totalExchangeTarget > 0
      ? Math.round((totalExchangeDone / totalExchangeTarget) * 100)
      : 100;

  return (
    <div className="w-64 sm:w-72 rounded-xl bg-[#0d1218]/92 border border-white/15 p-3 shadow-2xl text-xs text-slate-200 space-y-2.5 pointer-events-auto">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-display font-bold tracking-wide text-amber-400 uppercase text-[11px]">
          <Users className="w-3.5 h-3.5" />
          <span>Passenger Movement</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Hide Passenger Panel"
          className="w-6 h-6 rounded hover:bg-slate-800 flex items-center justify-center text-slate-400 hover:text-white cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 font-mono-tabular text-[11px]">
        <div className="flex items-center justify-between">
          <span className="text-slate-400">Waiting</span>
          <span className="text-amber-300 font-semibold">
            {stats.waitingCount}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-slate-400">Boarded</span>
          <span className="text-emerald-300 font-semibold">
            {stats.boardingDone}/{stats.boardingTarget}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-slate-400">Alighted</span>
          <span className="text-sky-300 font-semibold">
            {stats.alightingDone}/{stats.alightingTarget}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-slate-400">Remaining</span>
          <span className="text-white font-bold">
            {stats.remainingOnTrain}/{stats.trainCapacity}
          </span>
        </div>
      </div>

      {stationStopPhase === 'boarding' && (
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[10px] font-mono-tabular text-slate-400">
            <span>Station Exchange</span>
            <span className="text-amber-300">
              {progressPct}% · {boardingSecondsLeft}s
            </span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-emerald-400 transition-all duration-200"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      )}

      <div className="space-y-1 pt-0.5">
        <div className="text-[10px] text-slate-400 uppercase tracking-wider">
          Coach Occupancy (Max {stats.coachCapacity})
        </div>
        <div className="grid grid-cols-7 gap-1 font-mono-tabular text-[10px]">
          {stats.coachOccupancies.map((occ, idx) => {
            const isCurrent = activeCoachIndex === idx;
            return (
              <div
                key={idx}
                className={`rounded px-1 py-1 text-center border ${
                  isCurrent
                    ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                    : 'bg-slate-900/80 border-white/10 text-slate-300'
                }`}
              >
                <div className="text-[9px] text-slate-400">B{idx + 1}</div>
                <div className="font-bold">{occ}</div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
