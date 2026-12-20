import React, { memo } from 'react';
import { CheckCircle, AlertCircle, X, FileText, Image as ImageIcon } from 'lucide-react';
import { formatCurrency, fmtDate } from '../../utils/helpers';

// Partner-rule blocks (spec §6.3) disable Approve on the line. Other block
// reasons (closed year, own claim) are reported by the approve handler itself.
const PARTNER_CODES = new Set(['partner-pending', 'partner-rejected', 'partner-not-sent']);

const placeText = (s) => {
  if (s.location === 'HQ') return 'HQ';
  if (s.location === 'Remote') return 'Remote';
  if (s.location === 'Site') {
    if (s.projectName) return `Site: ${s.projectName}`;
    return s.projectId ? 'Site: unnamed job' : 'Site (no project recorded)';
  }
  return '';
};

// One time-log segment, e.g. "In 08:55 – Out 21:10 · Site: Sharma Wedding (corrected)".
const segmentText = (s) => {
  const end = s.out ? `Out ${s.out}` : (s.noCheckout ? 'no check-out' : 'still in');
  const place = placeText(s);
  let text = `In ${s.in} – ${end}${place ? ` · ${place}` : ''}`;
  if (s.autoClosed) text += ' (auto-closed)';
  if (s.corrected) text += ' (corrected)';
  return text;
};

function AttendanceChip({ attendance, claim }) {
  const state = attendance?.state;
  if (state === 'present') {
    return (
      <div className="flex flex-col items-start gap-0.5">
        {attendance.segments.map((s, i) => {
          const onJob = !claim.is_general && !!claim.project_id && s.location === 'Site' && s.projectId === claim.project_id;
          return (
            <span key={i} className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded px-1.5 py-0.5">
              {segmentText(s)}{onJob && <span className="ml-1 font-bold text-green-600">✓</span>}
            </span>
          );
        })}
      </div>
    );
  }
  if (state === 'none') return <span className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded px-1.5 py-0.5">No check-in that day</span>;
  if (state === 'not-used') return <span className="text-xs text-slate-400">Doesn't use attendance</span>;
  if (state === 'unlinked') return <span className="text-xs text-slate-400">Can't match attendance: submitter isn't linked to an employee</span>;
  return null; // 'company-off': no chip
}

function ProofLink({ url, compact }) {
  if (!url) return <span className="text-xs text-slate-400">no bill</span>;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-lg hover:bg-indigo-100 transition" title="View attached proof">
      {url.toLowerCase().includes('.pdf') ? <FileText size={12} /> : <ImageIcon size={12} />} {compact ? 'Bill' : 'View bill'}
    </a>
  );
}

function ClaimNotes({ claim }) {
  return (
    <>
      {claim.clarification_request && <div className="text-xs text-amber-700 mt-1">Clarification asked: {claim.clarification_request}</div>}
      {claim.clarification_response && <div className="text-xs text-amber-700">Clarification submitted: {claim.clarification_response}</div>}
      {claim.disapproved_reason && <div className="text-xs text-red-600 mt-1">Disapproved: {claim.disapproved_reason}</div>}
    </>
  );
}

function WarningList({ warnings, partnerBlock }) {
  if (!partnerBlock && warnings.length === 0) return null;
  return (
    <div className="flex flex-col gap-0.5">
      {partnerBlock && <span className="self-start text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded px-1.5 py-0.5">{partnerBlock.text}</span>}
      {warnings.map((w) => (
        <div key={w.code} className="text-xs text-amber-700">⚠ {w.text}</div>
      ))}
    </div>
  );
}

function ApprovalClaimRow({
  variant, claim, tab, submitterName, projectLabel, attendance, warnings, block,
  ticked, onToggle, onApprove, onClarify, onReject,
}) {
  const showTick = tab === 'Pending';
  const partnerBlock = block && PARTNER_CODES.has(block.code) ? block : null;
  const note = claim.remarks || claim.notes || '';
  const approveProps = {
    onClick: () => onApprove(claim.id),
    disabled: !!partnerBlock,
    title: partnerBlock ? partnerBlock.text : 'Approve',
  };
  const showClarify = tab === 'Pending';
  const showReject = tab === 'Pending' || tab === 'Clarification';

  if (variant === 'card') {
    return (
      <div className="p-4">
        <div className="flex items-start justify-between gap-2 mb-2">
          <div className="flex items-center gap-2">
            {showTick && <input type="checkbox" checked={ticked} onChange={() => onToggle(claim.id)} className="mt-0.5" />}
            <div>
              <div className="font-semibold text-slate-800">{submitterName}</div>
              <div className="text-xs text-slate-500">{fmtDate(claim.date)}</div>
            </div>
          </div>
          <div className="text-lg font-bold text-slate-900">{formatCurrency(claim.amount)}</div>
        </div>
        <div className="flex flex-wrap items-center gap-2 mb-2">
          <span className="text-xs bg-slate-100 text-slate-700 px-2 py-0.5 rounded font-medium">{claim.category}</span>
          {projectLabel && (claim.is_general || !claim.project_id
            ? <span className="text-orange-600 bg-orange-50 px-2 py-0.5 rounded text-xs">{projectLabel}</span>
            : <span className="text-xs text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded">{projectLabel}</span>)}
          <ProofLink url={claim.proof_url} compact />
        </div>
        {note && <div className="text-xs text-slate-500 mb-2">{note}</div>}
        <div className="mb-2"><AttendanceChip attendance={attendance} claim={claim} /></div>
        <ClaimNotes claim={claim} />
        <div className="mt-1"><WarningList warnings={warnings} partnerBlock={partnerBlock} /></div>
        <div className="flex items-center gap-2 pt-2 mt-2 border-t border-slate-100">
          <button {...approveProps} className="flex-1 flex items-center justify-center gap-1 py-1.5 text-sm text-green-700 bg-green-50 hover:bg-green-100 rounded font-medium disabled:opacity-50 disabled:cursor-not-allowed"><CheckCircle size={15} /> Approve</button>
          {showClarify && <button onClick={() => onClarify(claim.id)} className="flex-1 flex items-center justify-center gap-1 py-1.5 text-sm text-amber-700 bg-amber-50 hover:bg-amber-100 rounded font-medium"><AlertCircle size={15} /> Clarify</button>}
          {showReject && <button onClick={() => onReject(claim.id)} className="flex-1 flex items-center justify-center gap-1 py-1.5 text-sm text-red-700 bg-red-50 hover:bg-red-100 rounded font-medium"><X size={15} /> Reject</button>}
        </div>
      </div>
    );
  }

  return (
    <tr className="text-slate-800 align-top">
      <td className="p-3 w-10 text-center">
        {showTick && <input type="checkbox" checked={ticked} onChange={() => onToggle(claim.id)} />}
      </td>
      <td className="p-3 whitespace-nowrap">{fmtDate(claim.date)}</td>
      <td className="p-3 font-medium">{submitterName}</td>
      {projectLabel != null && (
        <td className="p-3 text-black">
          {claim.is_general || !claim.project_id
            ? <span className="text-orange-600 bg-orange-50 px-2 py-0.5 rounded text-xs">{projectLabel}</span>
            : projectLabel}
        </td>
      )}
      <td className="p-3">
        <div>{claim.category}</div>
        {note && <div className="text-xs text-slate-400">{note}</div>}
        <ClaimNotes claim={claim} />
        <div className="mt-1"><WarningList warnings={warnings} partnerBlock={partnerBlock} /></div>
      </td>
      <td className="p-3"><AttendanceChip attendance={attendance} claim={claim} /></td>
      <td className="p-3 text-center"><ProofLink url={claim.proof_url} compact /></td>
      <td className="p-3 text-right font-bold whitespace-nowrap">{formatCurrency(claim.amount)}</td>
      <td className="p-3 text-center">
        <div className="flex items-center justify-center gap-2">
          <button {...approveProps} className="p-1 text-green-600 hover:bg-green-50 rounded disabled:opacity-40 disabled:cursor-not-allowed"><CheckCircle size={18} /></button>
          {showClarify && <button onClick={() => onClarify(claim.id)} className="p-1 text-amber-600 hover:bg-amber-50 rounded" title="Request Clarification"><AlertCircle size={18} /></button>}
          {showReject && <button onClick={() => onReject(claim.id)} className="p-1 text-red-600 hover:bg-red-50 rounded" title="Disapprove"><X size={18} /></button>}
        </div>
      </td>
    </tr>
  );
}

export default memo(ApprovalClaimRow);
