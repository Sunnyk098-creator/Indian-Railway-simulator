import React from 'react';
import { Clock, X } from 'lucide-react';
import { STATIONS } from '../sim/route';
import { TimetableRow } from '../sim/types';

interface TimetableModalProps {
  open: boolean;
  onClose: () => void;
  inGameTimeStr: string;
  currentDelayMin: number;
  rows: TimetableRow[];
}

export const TimetableModal: React.FC<TimetableModalProps> = ({
  open,
  onClose,
  inGameTimeStr,
  currentDelayMin,
  rows,
}) => {
  if (!open) return null;

  const delayStatus =
    currentDelayMin > 0
      ? `+${currentDelayMin} min Late`
      : currentDelayMin < 0
      ? `${Math.abs(currentDelayMin)} min Early`
      : 'Running On Time';

  return (
    <div className="absolute inset-0 z-50 flex items-center justify-center bg-[#0b1016]/80 p-3 sm:p-6">
      <div className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-xl bg-[#141b22] border border-white/15 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-white/10 bg-[#0f1419]">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2 text-xs font-medium text-amber-400">
              <span>Train 12002 · Agra Central – Jhansi Jn</span>
            </div>
            <h2 className="font-display text-base sm:text-lg font-bold text-white">
              Route Timetable & Delay Log
            </h2>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden sm:flex items-center gap-2 text-xs font-mono-tabular text-slate-200">
              <Clock className="w-3.5 h-3.5 text-amber-400" />
              <span>{inGameTimeStr}</span>
              <span className="text-slate-500">·</span>
              <span
                className={
                  currentDelayMin > 0
                    ? 'text-red-400 font-semibold'
                    : currentDelayMin < 0
                    ? 'text-emerald-400 font-semibold'
                    : 'text-emerald-300 font-semibold'
                }
              >
                {delayStatus}
              </span>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close Timetable"
              className="min-w-[40px] min-h-[40px] rounded-lg hover:bg-slate-800 flex items-center justify-center text-slate-300 hover:text-white cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Mobile Clock Sub-bar */}
        <div className="sm:hidden flex items-center justify-between px-4 py-2 bg-slate-900/70 border-b border-white/10 text-xs font-mono-tabular">
          <span className="text-slate-200">Clock: {inGameTimeStr}</span>
          <span
            className={
              currentDelayMin > 0
                ? 'text-red-400 font-semibold'
                : 'text-emerald-400 font-semibold'
            }
          >
            {delayStatus}
          </span>
        </div>

        {/* Schedule Table */}
        <div className="overflow-auto p-3 sm:p-4">
          <table className="w-full text-left border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-white/15 text-[11px] uppercase tracking-wider text-slate-400">
                <th className="py-2 pr-3 font-semibold">Station</th>
                <th className="py-2 px-2 font-semibold">Platform</th>
                <th className="py-2 px-2 font-semibold">Sched Arr</th>
                <th className="py-2 px-2 font-semibold">Sched Dep</th>
                <th className="py-2 px-2 font-semibold">Actual Arr</th>
                <th className="py-2 pl-2 font-semibold text-right">Punctuality</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10 font-mono-tabular">
              {rows.map((row) => {
                const stCfg = STATIONS[row.stationIndex];
                const doorSide = stCfg?.platformSide === 'left' ? 'Left' : 'Right';
                const isLate = row.delayLabel.includes('Late');
                const isEarly = row.delayLabel.includes('Early');
                const isOnTime = row.delayLabel === 'On Time';

                return (
                  <tr
                    key={row.stationIndex}
                    className={
                      row.status === 'arrived'
                        ? 'bg-amber-500/10'
                        : row.status === 'completed'
                        ? 'bg-emerald-500/10'
                        : ''
                    }
                  >
                    <td className="py-2.5 pr-3 font-sans">
                      <div className="font-semibold text-slate-100">
                        {row.nameEn}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {row.nameHi}
                      </div>
                    </td>
                    <td className="py-2.5 px-2 text-slate-200 whitespace-nowrap">
                      PF {row.platformNumber}{' '}
                      <span className="text-slate-400 text-[11px]">({doorSide})</span>
                    </td>
                    <td className="py-2.5 px-2 text-slate-300">
                      {row.scheduledArrival}
                    </td>
                    <td className="py-2.5 px-2 text-slate-300">
                      {row.scheduledDeparture}
                    </td>
                    <td className="py-2.5 px-2 text-white font-semibold">
                      {row.actualArrival}
                    </td>
                    <td className="py-2.5 pl-2 text-right whitespace-nowrap">
                      <span
                        className={
                          isLate
                            ? 'text-red-400 font-semibold'
                            : isEarly || isOnTime
                            ? 'text-emerald-400 font-semibold'
                            : 'text-slate-400'
                        }
                      >
                        {row.delayLabel}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          <p className="mt-3 text-[11px] text-slate-400 leading-relaxed">
            Stop aligned with the platform STOP board and open passenger doors on the platform side to record station arrivals and clear departure signals.
          </p>
        </div>
      </div>
    </div>
  );
};
