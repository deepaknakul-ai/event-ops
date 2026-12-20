import React from 'react';
import { CheckCircle } from 'lucide-react';
import { formatCurrency, fmtDate } from '../../utils/helpers';
import { localDateKey } from '../../utils/expenseReview/attendance';

// Built once: toLocaleDateString with options makes a new formatter on every call.
const DAY = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' });
const DAY_YEAR = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

// '2026-12-13' → '13 Dec' (or '13 Dec 2026'), built from the local calendar date.
const dayLabel = (ymd, withYear = false) => {
  const [y, m, d] = String(ymd).split('-').map(Number);
  if (!y || !m || !d) return String(ymd);
  return (withYear ? DAY_YEAR : DAY).format(new Date(y, m - 1, d));
};

const segmentEnd = (s) => s.out || (s.noCheckout ? 'no check-out' : 'still in');

const placeOf = (s) => {
  if (s.location === 'Site') return s.projectName ? `Site: ${s.projectName}` : 'Site';
  return s.location || '';
};

// "Ravi 08:55–21:10" (with the place when the roster isn't for one project).
const rosterText = (segments, nameOf, withPlace) => segments
  .map((s) => `${nameOf(s.employeeId)} ${s.in}–${segmentEnd(s)}${withPlace && placeOf(s) ? ` (${placeOf(s)})` : ''}`)
  .join(' · ');

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// Date line inside a project group: who had a Site log at this project that day.
// `segments` is null when the company doesn't use attendance.
export function ApprovalDateLine({ ymd, segments, nameOf, variant, colSpan }) {
  let text = dayLabel(ymd);
  if (segments) text += segments.length ? ` — on site: ${rosterText(segments, nameOf, false)}` : ' — no one checked in on site';
  if (variant === 'row') {
    return (
      <tr className="bg-slate-50/60">
        <td colSpan={colSpan} className="px-3 py-1.5 text-xs font-medium text-slate-500">{text}</td>
      </tr>
    );
  }
  return <div className="px-4 py-1.5 bg-slate-50/60 text-xs font-medium text-slate-500">{text}</div>;
}

function ProjectDetails({ info }) {
  const { project, ownerName, money, canSeeMoney, value } = info;
  const setup = localDateKey(project.setup_date);
  const start = localDateKey(project.start_date);
  const end = localDateKey(project.end_date);
  const facts = [
    project.venue,
    setup && setup !== start ? `setup ${fmtDate(setup)}` : '',
    start || end ? `${fmtDate(start)} – ${fmtDate(end || start)}` : '',
    project.status,
    ownerName ? `Owner: ${ownerName}` : '',
  ].filter(Boolean);
  return (
    <div className="mt-1 space-y-1.5 text-xs text-slate-600">
      {facts.length > 0 && <div>{facts.join(' · ')}</div>}
      {canSeeMoney && <div>Value <span className="font-semibold text-slate-800">{formatCurrency(value)}</span></div>}
      <div>Claims so far on this job: approved {formatCurrency(money.approved)} + pending {formatCurrency(money.pending)}</div>
      {canSeeMoney && money.isPackage && (
        <div>Claims so far {formatCurrency(money.approved + money.pending)} = {money.packagePct}% of the package price</div>
      )}
      {canSeeMoney && !money.isPackage && money.heads.length > 0 && (
        <div className="pt-1">
          <div className="font-medium text-slate-500 mb-0.5">Billed to client vs claimed (before GST)</div>
          <table className="text-xs">
            <tbody>
              {money.heads.map((h) => {
                const claimed = h.approved + h.pending;
                return (
                  <tr key={h.key}>
                    <td className="pr-3 py-0.5 text-slate-700">{h.label}</td>
                    <td className="pr-3 py-0.5 whitespace-nowrap">
                      {h.billed == null ? '—' : (h.notInQuote ? 'not in quote' : `billed ${formatCurrency(h.billed)}`)}
                    </td>
                    <td className="pr-3 py-0.5 whitespace-nowrap">
                      approved {formatCurrency(h.approved)} + pending {formatCurrency(h.pending)} = <span className="font-semibold">{formatCurrency(claimed)}</span>
                    </td>
                    <td className="py-0.5 whitespace-nowrap text-amber-700">
                      {h.notInQuote ? '⚠' : (h.over > 0 ? `⚠ ${formatCurrency(h.over)} over` : '')}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function KindDetails({ group, info, nameOf }) {
  if (group.kind === 'project') return <ProjectDetails info={info} />;
  if (group.kind === 'general') {
    const b = info.baseline;
    return (
      <div className="mt-1 text-xs text-slate-600">
        This month: approved {formatCurrency(b.monthApproved)} + pending {formatCurrency(b.monthPending)} · average of last 3 months {formatCurrency(b.avg3)} a month
      </div>
    );
  }
  if (group.kind === 'employee') {
    const jobs = plural(group.projectCount, 'job');
    const bal = info.balance;
    return (
      <div className="mt-1 text-xs text-slate-600">
        {jobs}
        {bal > 0 && <span className="ml-2 text-green-700">Holds {formatCurrency(bal)} unspent advance</span>}
        {bal < 0 && <span className="ml-2 text-red-600">Owed {formatCurrency(-bal)}</span>}
      </div>
    );
  }
  if (group.kind === 'date' && info.roster) {
    return (
      <div className="mt-1 text-xs text-slate-600">
        {info.roster.length ? `Who was where: ${rosterText(info.roster, nameOf, true)}` : 'No one checked in that day'}
      </div>
    );
  }
  return null;
}

export default function ApprovalGroupHeader({ group, info, nameOf, clean, onApproveClean, busy }) {
  const title = group.kind === 'date' ? dayLabel(group.key, true) : group.title;
  return (
    <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 p-4 border-b border-slate-200 bg-slate-50">
      <div className="min-w-0">
        <div className="font-semibold text-slate-800">
          {title}
          <span className="ml-2 text-xs font-normal text-slate-500">{plural(group.claims.length, 'claim')} · {formatCurrency(group.total)}</span>
        </div>
        <KindDetails group={group} info={info} nameOf={nameOf} />
      </div>
      {clean && clean.ids.length > 0 && (
        <button
          onClick={() => onApproveClean(clean.ids)}
          disabled={busy}
          className="shrink-0 inline-flex items-center gap-1 rounded bg-green-600 px-3 py-1.5 text-sm text-white hover:bg-green-700 disabled:opacity-50"
        >
          <CheckCircle size={15} /> Approve {clean.ids.length} without warnings · {formatCurrency(clean.total)}
        </button>
      )}
    </div>
  );
}
