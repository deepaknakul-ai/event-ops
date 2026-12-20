// A party account always shows what is billed AND what is still unbilled
// (the owner's rule): work delivered to a client but not yet invoiced, and a
// purchase order the vendor has not invoiced yet. Both are in the balance and
// both are carried over into the next year.
const round2 = (v) => Math.round((Number(v || 0) + Number.EPSILON) * 100) / 100;

/**
 * Split a party ledger row's balance into billed and unbilled.
 * `unbilledByParty` comes from buildAccountingSnapshot (keyed party_<id>, else
 * the account name). Amounts are Dr positive: a client who owes is positive, a
 * vendor we owe is negative.
 */
export const partyBalanceSplit = (row, unbilledByParty) => {
  const map = unbilledByParty || {};
  const balance = round2(row && row.balance);
  const raw = row ? (row.accountId != null && map[row.accountId] != null ? map[row.accountId] : map[row.account]) : 0;
  const unbilled = round2(raw);
  return { balance, billed: round2(balance - unbilled), unbilled };
};
