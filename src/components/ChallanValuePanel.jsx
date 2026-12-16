// Challan value, GST by rate, entered total and e-way bill check. Used by the
// challan form on a project and by the Challan Manager. Only render it for people
// who may see challan amounts.
import React from 'react';
import { formatCurrency } from '../utils/helpers';
import { EWAY_LIMIT, getEwayStatus } from '../utils/challan';

const LIMIT = `₹${EWAY_LIMIT.toLocaleString('en-IN')}`;

const ewayMessage = (status, value) => {
  const total = formatCurrency(value.totals.total);
  switch (status) {
    case 'required':
      return { tone: 'bg-amber-50 border-amber-300 text-amber-900', title: 'E-way bill needed', text: `The challan value is ${total} including GST, above the ${LIMIT} limit.` };
    case 'check':
      return { tone: 'bg-red-50 border-red-300 text-red-900', title: 'Check before sending without an e-way bill', text: `The item prices add up to ${formatCurrency(value.itemsTotal)} including GST, above the ${LIMIT} limit. Use ${total} only if it is the real agreed value of these goods. A value set low to avoid an e-way bill can lead to a penalty and the goods being held.` };
    case 'unknown':
      return { tone: 'bg-slate-50 border-slate-300 text-slate-700', title: 'E-way bill: cannot tell yet', text: 'Some items have no price. Add their price on the project, or enter the real total above.' };
    default:
      return { tone: 'bg-green-50 border-green-300 text-green-900', title: 'E-way bill not needed for this value', text: `The challan value is ${total} including GST, within the ${LIMIT} limit.` };
  }
};

const ChallanValuePanel = ({ value, form, onChange, showPackageCost = false, packageCostBlocked = '' }) => {
  if (value.lines.length === 0) return null;
  const status = getEwayStatus(value);
  const eway = ewayMessage(status, value);
  const taxHeads = value.isIntra ? [['cgst', 'CGST'], ['sgst', 'SGST']] : [['igst', 'IGST']];
  return (
    <div className="border-t pt-4 space-y-3">
      <h4 className="text-sm font-bold text-slate-700">Challan Value and GST</h4>
      <div className="border rounded overflow-x-auto">
        <table className="w-full text-xs text-right text-slate-600">
          <thead className="bg-slate-50 text-slate-500">
            <tr>
              <th className="p-2 text-left">GST Rate</th><th className="p-2">Taxable</th>
              {taxHeads.map(([key, label]) => <th key={key} className="p-2">{label}</th>)}
              <th className="p-2">Total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {value.byRate.map(r => (
              <tr key={r.rate}>
                <td className="p-2 text-left">{r.rate}%</td><td className="p-2">{formatCurrency(r.taxable)}</td>
                {taxHeads.map(([key]) => <td key={key} className="p-2">{formatCurrency(r[key])}</td>)}
                <td className="p-2">{formatCurrency(r.total)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="bg-slate-50 font-bold text-slate-800">
            <tr>
              <td className="p-2 text-left">Total</td><td className="p-2">{formatCurrency(value.totals.taxable)}</td>
              {taxHeads.map(([key]) => <td key={key} className="p-2">{formatCurrency(value.totals[key])}</td>)}
              <td className="p-2">{formatCurrency(value.totals.total)}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label htmlFor="challan-total" className="text-xs font-bold text-slate-500">Challan Total before GST (optional)</label>
          <input id="challan-total" type="number" min="0" step="0.01" className="w-full rounded border p-2 text-slate-800" value={form.override} onChange={e => onChange({ ...form, override: e.target.value })} placeholder={`Item prices: ${value.itemsTaxable}`} />
          <p className="text-[11px] text-slate-400 mt-1">Replaces the item prices on this challan. Leave empty to use them.</p>
        </div>
        {value.overridden && (
          <div>
            <label htmlFor="challan-total-reason" className="text-xs font-bold text-slate-500">Reason for this total {status === 'check' ? '(required)' : '(optional)'}</label>
            <input id="challan-total-reason" className="w-full rounded border p-2 text-slate-800" value={form.reason} onChange={e => onChange({ ...form, reason: e.target.value })} placeholder="e.g. package price agreed with client" />
          </div>
        )}
      </div>

      {showPackageCost && value.overridden && (
        <label className={`flex items-start gap-2 text-sm ${packageCostBlocked ? 'text-slate-400' : 'text-slate-700'}`}>
          <input type="checkbox" className="mt-1" checked={form.asPackage && !packageCostBlocked} disabled={!!packageCostBlocked} onChange={e => onChange({ ...form, asPackage: e.target.checked })} />
          <span>
            Also make this the project&apos;s Package Cost
            <span className="block text-[11px] text-slate-400">{packageCostBlocked || 'This replaces all item and service prices in the project’s revenue and tax invoice, not only the items on this challan.'}</span>
          </span>
        </label>
      )}

      <div role="status" className={`rounded border p-3 text-xs ${eway.tone}`}>
        <div className="font-bold">{eway.title}</div>
        <div>{eway.text}</div>
      </div>
    </div>
  );
};

export default ChallanValuePanel;
