/**
 * Books figures for the Reports page, over all years or a range of financial years.
 * Pure and testable.
 *
 * What a party owes is a POSITION: everything up to the end of the range. It is
 * taken from one all-years run of the books, cut off at the end of the last year in
 * the range, so the entries keep their real dates (the ageing report needs them)
 * and nothing is counted once per year. Profit is a MOVEMENT: the sum of the years.
 */
import { buildAccountingSnapshot } from './accounting';

const round2 = (n) => Math.round(((Number(n) || 0) + Number.EPSILON) * 100) / 100;
const fyEnd = (fy) => `${parseInt(String(fy).slice(0, 4), 10) + 1}-03-31`;

/**
 * @param {object} input  the collections buildAccountingSnapshot takes, plus
 * @param {string[]} input.fyList  financial years in the range; empty = all years
 */
export const buildMergedSnapshot = ({ fyList, ...inputs }) => {
  const fys = (fyList || []).filter((fy) => fy && fy !== 'ALL');
  const all = buildAccountingSnapshot({ ...inputs, fyFilter: 'all' });
  const cutoff = fys.length ? fyEnd([...fys].sort().pop()) : null;
  const inRange = (date) => !cutoff || String(date || '').slice(0, 10) <= cutoff;

  const partyMap = {};
  (all.ledger || []).forEach((row) => {
    if (!row.account.startsWith('Party:')) return;
    const entries = (row.entries || []).filter((e) => inRange(e.date));
    const debit = round2(entries.filter((e) => e.side === 'Dr').reduce((s, e) => s + (Number(e.amount) || 0), 0));
    const credit = round2(entries.filter((e) => e.side === 'Cr').reduce((s, e) => s + (Number(e.amount) || 0), 0));
    const balance = round2(debit - credit);
    // Keyed by the stable id when the party has one (immune to a rename), else by name.
    partyMap[row.accountId || row.account] = { account: row.account, accountId: row.accountId || null, debit, credit, entries, balance, balanceType: balance >= 0 ? 'Dr' : 'Cr' };
  });

  const profitAndLoss = { revenue: 0, costOfGoodsSold: 0, grossProfit: 0, operatingExpenses: 0, netProfit: 0 };
  (fys.length ? fys.map((fy) => buildAccountingSnapshot({ ...inputs, fyFilter: fy })) : [all]).forEach((snap) => {
    Object.keys(profitAndLoss).forEach((k) => { profitAndLoss[k] = round2(profitAndLoss[k] + (snap.profitAndLoss?.[k] || 0)); });
  });

  return { journal: (all.journal || []).filter((r) => inRange(r.date)), partyMap, profitAndLoss };
};

/** A party's row: by id first, then by name (journal entries carry only the name). */
export const findPartyRow = (snapshot, party) =>
  snapshot.partyMap[`party_${party?.id}`] || snapshot.partyMap[`Party: ${party?.name || 'Unknown Party'}`] || null;
