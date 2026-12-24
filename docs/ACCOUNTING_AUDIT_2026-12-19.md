# RentalOps accounting audit

Date: 19 December 2026. Code checked: branch `feature/saas-platform` at commit `bc2755f`. This was a read-only review: no code and no live data were changed.

## What has been fixed since (as of 20 December 2026)

The findings below describe the code as it was at commit `bc2755f`. Since then the serious findings were fixed in these commits. All but the last row were live on the three sites when this note was written. The numbers are the serious-finding numbers used in this report.

| Commit | What it fixed | Serious findings |
|---|---|---|
| `4f10ced` | Figures that reach clients and GST returns | 5, 14, 15, 17, 18, 19 |
| `8de24e2` | Prices lost by editors who cannot see them | 31, 32, 34 |
| `59a1bce` | Year-end closing | 3, 4, 21, 23, 24, 28, 41; partly 10, 12, 22 |
| `a16c7e3` | Purchases and GST rates | 2, 11, 13, 37, 38; partly 16 |
| `db59784` | Screens that did not work | 20, 27 (and 3 checked in a browser) |
| `c6e80e9` | Entries saved twice | 26, 35, 39, 40 |
| `3c7ae95` | Issued and cancelled invoices, proforma, chat TDS | 6, 7, 8, 9, 25, 33 |
| `aa7725c` and the commit after it | The owner's rules below; year close locks the year; one set of check-out rules | 1, 12, 22, 29, 36; the input GST part of 16 and 30 |

**The owner's rules (decided 20 December 2026).** Clients take long credit, so:

1. An invoice is counted in the financial year in which it is raised (its invoice date). The same goes for a vendor's invoice.
2. A party's account always shows what is billed and what is still unbilled, and the whole balance is carried forward to the next year.
3. Unbilled work is due from the client, but it is income only when its invoice is raised.
4. A purchase order the vendor has not invoiced is owed to the vendor, but it is a cost, and its input GST a credit, only when the vendor's invoice is entered.

Rules 3 and 4 are how findings 1, 12 and 29 were settled: a year's profit can no longer change because old work was invoiced, or billed by a vendor, in a later year. Rule 4 also means no input GST is taken on a purchase order without a vendor invoice.

Still open among the serious findings:

- **30, and the rest of 16** are fixed (not yet committed when this line was written): the GST tab in Accounting and the three GST views on the Reports page (monthly, rate-wise, ITC register) now read one shared calculation (`src/utils/gstReturnData.js`), so their totals are the filed figures. Purchase-order GST and uninvoiced work are no longer counted in any of them, credit and debit notes are, and the ITC register no longer uses the "Take in Ledger" tick. The GST tab also leaves out draft and voided vendor invoices, as the books do.
- Left for the owner: a vendor invoice saved on a purchase order the old way (before purchase invoices existed) is in the books but not in the GST return. The GST tab and the Reports views now name each one and say to press "Convert to PI" on the Outsourcing page. The filed figures were not changed for these.
- **10** is closed: cancelling an invoice of a closed year is refused, and the message says to raise a credit note in the current year.

Medium finding **75** (what a vendor is owed, worked out four ways) is fixed for the three in-app screens (commit 14bd597): the Clients vendor dashboard, the Outsourcing "Vendor overall" line and the Finance "Outstanding Balance" now use one rule (`src/utils/vendorAccount.js`) that follows the books: every vendor invoice in force, plus purchase orders not yet invoiced on jobs that are running or finished, plus the opening balance, less payments. Purchase orders for jobs not started and allocations with no purchase order are shown as plans and are not in the balance. The vendor portal and the public ledger link were moved to the same rule afterwards (the commit that follows 14bd597), together with the two vendor ledgers on the Reports page and the assistant's "vendor dues" answer. The server uses a copy of the rule (`functions/vendor-account.cjs`) that a test keeps identical to the screen one. Two things change for a vendor who opens a link: a vendor invoice now shows whether or not "Take in Ledger" was ticked (that tick box is removed from the Purchase Invoice form, because it could hide a payable from the vendor while the books still counted it), and a purchase order for a job that has not started is listed under the ledger as "not payable yet" and is no longer in the balance.

Medium findings **135**, **137** and **138** (a job's profit worked out five ways; revenue shown with GST; Business Report counting quotes and repeating a job in every period) are fixed for the Reports page (Project Profit & Loss, P&L Timeline) and the Business Report (the commit that follows ef8b374). Both use one calculation (`src/utils/jobProfit.js`) built on the owner's decisions of 24 December 2026: the whole job is shown, with income and vendor cost each split into invoiced and not yet invoiced, so the invoiced part is what the books hold; transport charged to the client is income and is not also taken off as a cost; only approved expense claims are a cost, pending ones are shown apart; everything is without GST. Planned vendor work (an order for a job not started, an allocation with no order) is part of the job's cost on its own line. In the Business Report a job's money is counted once, in the period the job ends in, and only after the job has started; quotes and jobs ending in another period stay listed but greyed. Still on their own formulas: the project page and its PDF, the Analytics page, the assistant's profitability answer, the client PDF and the referral commission (left alone on purpose: it decides money paid out).

The fixes stop these problems from happening again. They do not repair records already saved wrongly (for example prices already wiped, payments already saved twice, or an invoice already edited to the wrong amount). The medium and minor findings have not been worked through.

## How this was done

- 22 reviewers each read one accounting area and reported problems with a worked example.
- A second, independent checker then tried to disprove each one.
- **Confirmed** means the checker saw the wrong result. **Reproduced** means it was shown by running the real code with sample data. **Not proven** means the code path exists but the checker could not show that it happens in practice.
- No finding was tested against your live data, so the report cannot say which of these have already affected your books.

## Totals

- 318 findings reported, 275 after merging the ones that describe the same problem.
- Serious: 41. Medium: 163. Minor: 71.
- Confirmed: 302. Not proven: 16. Rejected by the checker: 0.
- Reproduced by running code: 205.

Severity is the checker's rating. Serious = wrong amounts in normal use, in something a client, vendor or the GST department sees, or lost data. Medium = wrong in less common cases or in internal reports. Minor = rare cases.

## Serious (41)

### 1. Unbilled project accrued in a closed year is counted again when its tax invoice is raised next year

- **Where:** `src/utils/accounting.js` line 710
- **Area:** Books engine (also reported under: Dates and year boundaries)
- **Shows up in:** Accounting page for the new FY: client ledger, receivables, P&L, balance sheet, trial balance; next Year Close carries the excess forward again.
- **Example:** Project completed 20-Mar-2026, 1,00,000 + 18,000 GST, not invoiced. Close FY 2025-26: opening balances for 2026-27 get Party Dr 1,00,000 and Retained Earnings Cr 1,00,000. Invoice raised 05-Apr-2026 for 1,18,000. FY 2026-27 view then shows the client owing 2,18,000 (correct 1,18,000), revenue 1,00,000 again, equity 2,00,000 (correct 1,00,000). The All-years view shows 1,18,000. Re-opening FY 2025-26 now shows revenue 0, although the stored closing record says net profit 1,00,000.
- **Checked by:** running the code. Reproduced with buildAccountingSnapshot + computeFyRolloverRows (throwaway vitest, deleted). Completed unbilled project 1,00,000+18% ending 20-Mar-2026: FY 2025-26 snapshot = Party Dr 1,00,000 / Non-Invoiced Sales Revenue Cr 1,00,000; rollover rows = Party Dr 1,00,000 (account_id party_c1) + Retained Earnings Cr 1,00,000. After a tax invoice dated 05-Apr-2026 for 1,18,000: FY 2026-27 view shows Party 2,18,000, Sales Revenue 1,00,000, retainedEarnings 1,00,000 + currentYearProfit 1,00,000 (equity 2,00,000); All-years view shows Party 1,18,000; FY 2025-26 re-derived shows an empty ledger (revenue 0). No reversal exists anywhere: accounting.js 665-714 simply drops the accrual once the project is in invoicedProjectIds, and the comment at Accounting.jsx 2597-2604 shows the rolled unbilled receivable is deliberately merged into the same party row as the new invoice. TaxInvoices save only checks the invoice date against locked_fys, so nothing blocks the scenario. Requires Year Close to be used, but once it is, unbilled March jobs invoiced in April are routine.
- **Suggested fix:** When an invoice covers a project whose accrual was rolled from a closed year, post a reversal of the accrual in the invoice's year (Dr Non-Invoiced Sales Revenue / Cr Party for the rolled taxable amount), or keep the accrual in its original year and book only the GST plus any difference when invoiced. Do not let a later invoice change a closed year's derived figures.

### 2. Purchase invoices linked to a PO are silently dropped from the books in several common cases

- **Where:** `src/utils/accounting.js` line 536
- **Area:** Books engine
- **Shows up in:** Purchase book, Purchase Expense, Input GST, vendor payable, P&L and balance sheet on the Accounting page; the WhatsApp books digest (same code on the server).
- **Example:** (a) PO on a project still 'Confirmed'; vendor invoice 50,000 + 9,000 linked to it and paid 59,000. Books show no purchase, no input GST, and the vendor as a 59,000 debtor (AR 59,000). (b) Two invoices of 30,000+5,400 and 20,000+3,600 linked to one PO: only 23,600 is booked; 35,400 of purchase and payable is missing. (c) PO later cancelled while its invoice stays Verified: the invoice vanishes.
- **Checked by:** running the code. Reproduced all three cases. (a) Project status 'Confirmed' with a Verified linked PI 50,000+9,000 and a 59,000 vendor payment: ledger is only Bank -59,000 / Party: VendorCo +59,000 (shown as receivable), no purchase or input GST. (b) Two PIs on one PO (30,000+5,400 and 20,000+3,600): only 20,000 + 3,600 booked, payable 23,600 (piByLinkedPO keeps the last one). (c) PO Cancelled, PI Verified: ledger empty. Guards checked and absent: PurchaseInvoices.jsx 800-811 offers every non-cancelled PO of any project regardless of project status and has no one-PI-per-PO check; Outsourcing.jsx 975 raises POs on Confirmed projects; updatePOStatus (Outsourcing.jsx 825-861) cancels a PO without touching its linked PI (line 1100 even renders a '(cancelled)' PO badge on a PI). functions/books-digest.cjs 487/495/543 is identical. A PI linked to a PO on a Cancelled project is dropped permanently; on a Confirmed project it is dropped until the project turns Ongoing.
- **Checker's correction:** Case (a) is temporary for a project that later becomes Ongoing/Completed (the PI then posts at its invoice date); it is permanent for Cancelled projects/POs and for the second invoice on a PO.
- **Suggested fix:** Post every active purchase invoice from the purchase_invoices collection itself (linked or not). Use the PO link only to suppress the PO-level estimate. Sum all invoices linked to a PO instead of keeping the last one.

### 3. Reports page builds an empty books snapshot by default, and its ageing report can never find a client

- **Where:** `src/pages/Reports.jsx` line 28
- **Area:** Books engine (also reported under: Client and vendor balances, Dates and year boundaries, Reports that disagree)
- **Shows up in:** Reports: Client/Vendor Balance 'Net Balance' column, Ageing (Outstanding Receivables) report and its exports.
- **Example:** Open Reports with no date range, one invoice of 1,18,000 unpaid. Client/Vendor Balance shows Net Balance 0 for everyone (snapshot has 0 journal rows). Ageing report shows no rows, with or without dates, because the key is 'party_c1' not 'Party: ACME'. With a range spanning 2025-26 and 2026-27 after Year Close, the same 1,18,000 receivable merges to 2,36,000.
- **Checked by:** running the code. Read Reports.jsx 24-54, 111-143, 700-744, 1010-1063. With no date range fysInRange returns [] so fyFilter is passed as null; the default parameter 'all' only applies to undefined, so inFY() is `getFYFromDate(x) === null` = false for every record. Reproduced with a copy of buildMergedSnapshot: journal length 0, partyMap empty, so 'Net Balance' is 0 for every party. With a one-FY range the partyMap key is 'party_c1' (toLedger keys by accountId, with or without the party_accounts registry) while the ageing report looks up 'Party: ACME' -> undefined, so the client is never listed; only a party that exists solely through name-only manual journals could match. With FYs 2025-26 + 2026-27 and a rolled opening balance the merged party balance is 2,36,000 for one 1,18,000 invoice. No fallback path in the report code.
- **Checker's correction:** The ageing report can still show a party whose only postings are name-keyed manual journals not present in party_accounts; for every invoice/payment-driven client it is empty.
- **Suggested fix:** Pass fyFilter 'all' (not null) when no range is chosen; look up partyMap by `party_${c.id}` first; for a multi-year range build one snapshot with 'all' and filter journal rows by date instead of summing per-FY snapshots that each include opening balances.

### 4. A single-year balance sheet leaves out earlier years unless they were closed, and years can be closed out of order

- **Where:** `src/utils/accounting.js` line 1020
- **Area:** Books engine
- **Shows up in:** Accounting page default view: balance sheet, cash and bank balance, receivables, payables, party ledgers; Year Close rollover.
- **Example:** Invoice 1,18,000 on 20-Mar-2026, paid 15-Apr-2026, FY 2025-26 never closed. FY 2026-27 balance sheet shows the client as a creditor: Vendor Bills Pending 1,18,000 and receivables 0, with bank showing only this year's movement. All-years view shows 0 owed. If FY 2026-27 is then closed, that false 1,18,000 payable is rolled into 2027-28.
- **Checked by:** running the code. Reproduced: invoice 1,18,000 dated 20-Mar-2026, receipt 15-Apr-2026, no close. fyFilter '2026-27' gives Bank 1,18,000 and Party -1,18,000 (accountsPayable 1,18,000, receivable 0, no output GST, no revenue); 'all' gives Party 0. accounting.js 1020-1031 only brings in opening_balances whose fy equals the filter, and those exist only after a rollover. Accounting.jsx 148 defaults fyFilter to the current FY, so this is the default view for any organisation whose previous year is not yet closed. closeFinancialYear checks only 'already closed' and partner signatures (2474-2504), so an earlier open year does not block a close and the false balance would be rolled. No warning banner about an unclosed prior year exists in Accounting.jsx.
- **Suggested fix:** For a single-year view compute opening balances from all earlier activity when no rollover exists (or show a blocking warning that the previous year is not closed). Refuse to close a year while an earlier year with activity is open.

### 5. Tax invoice PDF prints GST that differs from the stored invoice (books, GSTR-1) whenever the final amount is overridden or reimbursables are included

- **Where:** `src/utils/pdf/taxInvoicePdf.js` line 153
- **Area:** Sales invoices
- **Shows up in:** Classic Tax Invoice PDF (download and Send menu) and the item-table foot of the GST-format PDF, against GSTR-1 register/JSON, GSTR-3B summary and the sales ledger.
- **Example:** One project, Rs 1,00,000 @18% intra-state (computed 1,18,000). User enters Final Invoice Amount 1,10,000. Stored and filed: taxable 93,220.34, CGST 8,389.83, SGST 8,389.83. The classic PDF sent to the client prints Taxable 1,00,000.00, CGST 9,000.00, SGST 9,000.00, Sub-Total 1,18,000.00, Adjustment -8,000.00, Grand Total 1,10,000.00. The client's document shows GST 18,000; GSTR-1 and Output GST Payable show 16,779.66. Correct: the invoice face must show the same taxable and tax that are reported.
- **Checked by:** running the code. Reproduced with the real generators (throwaway vitest, since deleted). Project 1,00,000 @18%, final amount 1,10,000: the stored figures from the handleSave maths (TaxInvoices.jsx:471-481) are taxable 93,220.34, CGST 8,389.83, SGST 8,389.83. generateClassicInvoicePDF printed Taxable 1,00,000.00, CGST 9,000.00, SGST 9,000.00, Sub-Total 1,18,000.00, Adjustment / Agreed Amount -8,000.00, GRAND TOTAL 1,10,000.00. taxInvoicePdf.js:153-165 rebuilds totals from live project lines and never reads invoice.taxable or the stored tax heads. The GST-format PDF printed 18,000.00 in the item-table foot and 8,389.83 + 8,389.83 (total 16,779.66) in its tax table. GSTR-1 (Reports.jsx:1108-1121, Accounting.jsx:774-782) and the sales ledger (accounting.js:489-495) read the stored figures. SendMenu uses the classic generator (TaxInvoices.jsx:690). No test pins the Adjustment row. The handleSave comment claims the PDF stays consistent; it does not.
- **Suggested fix:** Build the PDF tax summary from the stored invoice (taxable, cgst_amount, sgst_amount, igst_amount, gst_breakup) and show the discount as a pre-tax line, so taxable + tax = grand total on the face of the invoice.

### 6. Editing an invoice keeps the old final amount, so an added project is billed at zero and a ticked reimbursable is marked billed without being charged

- **Where:** `src/pages/TaxInvoices.jsx` line 340
- **Area:** Sales invoices
- **Shows up in:** Tax Invoices list amount, sales book and P&L revenue, client ledger / portal outstanding, Pending Invoices list.
- **Example:** (a) Invoice INV-1 covers Show A, 1,00,000 + 18,000 = 1,18,000. Edit it and tick Show B (50,000 + 9,000). Saved: final 1,18,000, taxable 1,00,000, CGST 9,000 (unchanged, so the rules accept it); Show B is stamped 'Invoiced' under INV-1. Books revenue stays 1,00,000 and Show B is in neither the invoiced nor the non-invoiced book: 59,000 of billing has vanished. Correct: 1,77,000. (b) Same invoice, project has a 10,000 reimbursable. Edit, tick 'Include Client Reimbursable Expense', save: final stays 1,18,000 but reimbursable_by_project = {A: 10000}, so the client ledger drops the reimbursable row and billed falls from 1,28,000 to 1,18,000. (c) Removing a project on edit leaves the invoice at its full amount while the project is released for re-invoicing.
- **Checked by:** running the code. Traced openEdit (line 340 always pre-fills final_amount) and handleSave (line 396 uses it whenever non-blank; nothing resets it when projects or the reimbursable box change). Reproduced the arithmetic with the real helpers. (a) INV-1 for Show A at 1,18,000, edit and add Show B (59,000): saved final 1,18,000, taxable 1,00,000, CGST/SGST 9,000/9,000, identical to before, so the rules guard at firestore.rules:483-485 passes. buildAccountingSnapshot then gives one sales row of 1,00,000 revenue and an empty non-invoiced book; Show B is in neither. (b) Ticking reimbursables on edit: final stays 1,18,000, reimbursable_by_project = {A: 10000}, and client-ledger billed falls from 1,28,000 to 1,18,000. Blanking the final amount to recompute changes cgst_amount, so the rules reject it and the user sees the generic 'Error saving tax invoice'. (c) follows from the same code: the removed project is released at 581-586 while the amount stays.
- **Checker's correction:** These edits only save when the invoice's date is not earlier than every other invoice (the date check at line 379, finding 8), so in practice this hits the most recent invoice(s). Otherwise accurate.
- **Suggested fix:** On edit, clear or recompute the final amount when the project selection or the reimbursable box changes, and block a save where the final amount is unchanged but the composition changed. Decide deliberately whether composition changes are allowed at all after issue (cancel and reissue is safer), and make the rules guard and the client agree.

### 7. Editing a cancelled invoice silently re-activates it and re-stamps its projects

- **Where:** `src/pages/TaxInvoices.jsx` line 546
- **Area:** Sales invoices (also reported under: Books engine, Double saves and offline saves, Server copies and access rules)
- **Shows up in:** Sales book, P&L, Output GST Payable, GSTR-1 register and JSON, client ledger and portal, payment reminders, partnership dual-sign control on cancellation.
- **Example:** Admin cancels INV-12 (1,18,000) for a wrong amount; with a partnership this needed two partner signatures. Projects are released and re-invoiced the same day as INV-13. A manager then opens the cancelled INV-12, fixes the remarks and clicks Update. INV-12 becomes Active again (cancel_reason and cancelled_at still on it), the project now points at INV-12, and both INV-12 and INV-13 are live: revenue 2,00,000 and output GST 36,000 instead of 1,00,000 and 18,000; the client ledger shows 2,36,000 billed. Even without a reissue, the cancellation is undone with no approval.
- **Checked by:** reading the code. Traced end to end; not runnable (React handler plus rules). The Edit button at lines 940-942 has no status condition and cancelled rows are listed when Show Cancelled is on. initialForm and openEdit never set status, so line 546 writes status 'Active'. firestore.rules:492-496 only restricts a move TO 'Cancelled'; Cancelled to Active passes for any finance writer (admin, accountant, manager) with no dual-sign. With an unchanged project the recomputed cgst/sgst/igst equal the stored ones, so the immutability guard passes. Lines 566-577 then re-stamp every project in project_ids to this invoice. tests/firestore-rules.test.js only tests moving to Cancelled. cancel_reason and cancelled_at stay on the doc because updateDoc merges. Each active invoice is counted in full by the books (reproduced under finding 4: two active invoices on one project gave revenue 2,10,000 and output GST 37,800).
- **Checker's correction:** The save is blocked by the date check at line 379 if any other invoice has a later date, so the scenario needs the cancelled invoice to carry the latest date (it was the newest, or the reissue was dated the same day, as in the stated scenario).
- **Suggested fix:** Hide or disable Edit for inactive invoices, preserve the stored status on update instead of defaulting to 'Active', and add a rules clause that an invoice whose stored status is Cancelled cannot change status.

### 8. Moving an invoiced project back to Ongoing (or cancelling it) clears the project's invoice link but leaves the tax invoice active

- **Where:** `src/pages/Projects.jsx` line 845
- **Area:** Sales invoices (also reported under: Project to payment flow)
- **Shows up in:** Sales book, P&L, GSTR-1, client ledger; Pending Invoices list.
- **Example:** Show A is on INV-20 (1,18,000). A manager moves it Completed to Ongoing to add an item and confirms the 'will clear its invoice number' prompt. INV-20 stays in the books and GSTR-1. When the show is marked Completed again it appears under Pending Invoices and is invoiced again as INV-25 (1,29,800). Revenue for the show is now 1,00,000 + 1,10,000 and output GST 18,000 + 19,800. Separately, a Confirmed/Ongoing project invoiced through Group Invoice and then Cancelled keeps its tax invoice live with no warning.
- **Checked by:** running the code. Projects.jsx:845-862: Completed to Ongoing is a legal transition (line 74), and for an invoiced project the payload includes INVOICE_FIELD_RESET with tax_invoice_id ''. Moving to Cancelled applies the same reset with no prompt at all. The tax_invoices document is never touched. Reproduced: a project with status Ongoing, stamp cleared, and its invoice still Active gives a sales row and revenue of 1,00,000 in buildAccountingSnapshot. Once the project is Completed again it passes the Pending Invoices and picker filters (TaxInvoices.jsx:252-256, 166-169) and a second invoice is counted in full. The comment at 842-844 says the reset keeps the project out of GSTR-1 and the sales book, but both are built from tax_invoices, so the code does not do what it claims. The Group Invoice modal does offer Confirmed and Ongoing projects (Projects.jsx:4169), so the cancelled-project case is reachable.
- **Suggested fix:** Block the status change while an active tax invoice lists the project (ask the user to cancel the invoice first), or cancel the invoice in the same batch. Do not clear tax_invoice_id while the invoice is active.

### 9. The project page prints a second, different 'TAX INVOICE' under the same invoice number

- **Where:** `src/utils/pdf/projectPdf.js` line 466
- **Area:** Sales invoices
- **Shows up in:** Tax Invoice PDF from the project page, against the Tax Invoices page PDFs, GSTR-1 and the ledger.
- **Example:** INV-1 is stored at an agreed 1,10,000 for Show A (or covers three shows for 3,00,000). From Show A's page, 'Tax Invoice PDF' prints 'TAX INVOICE, Invoice No INV-1, GRAND TOTAL Rs. 1,18,000.00' with CGST 9,000 / SGST 9,000. Two documents with the same number and different values and tax now exist; the stored and reported one is 1,10,000 with CGST 8,389.83. If the bill-to branch is in another state, this PDF can also show CGST+SGST where the stored invoice is IGST.
- **Checked by:** running the code. Reproduced with the real generateTaxInvoicePDF: a project stamped INV-1 whose stored invoice is 1,10,000 (CGST 8,389.83) printed 'TAX INVOICE', 'INV-1', Taxable 1,00,000.00, CGST 9,000.00, SGST 9,000.00, GRAND TOTAL 1,18,000.00. projectPdf.js:447-569 takes only selectedProject and the live org/client; the tax_invoices document is never passed in (Projects.jsx:1631). The button is shown for every invoiced project (Projects.jsx:2712). For a clubbed invoice it prints one project's total under the clubbed number.
- **Checker's correction:** The IGST versus CGST+SGST mismatch for an out-of-state bill-to branch follows from the code (the project PDF uses the project's own party company and the live org GSTIN) but I did not reproduce that part. For a single-project invoice with no override and no reimbursables the two documents agree.
- **Suggested fix:** Make the project-page button load the linked tax_invoices document and call the same generator as the Tax Invoices page; remove the project-only generator for invoiced projects.

### 10. Cancelling an invoice has no financial-year lock check and erases it from the closed year instead of posting a reversal

- **Where:** `src/pages/TaxInvoices.jsx` line 625
- **Area:** Sales invoices
- **Shows up in:** Locked-year P&L, balance sheet (Output GST Payable), GSTR-1 register/JSON and GSTR-3B summary for the closed period.
- **Example:** FY 2025-26 is locked. INV-9 dated 25-Mar-2026: taxable 1,00,000, GST 18,000. In December 2026 the admin cancels it. Re-running FY 2025-26: the sales book row disappears, Output GST Payable for the year drops from 18,000 to 0, and 'Sales Revenue' 1,00,000 becomes 'Non-Invoiced Sales Revenue'. The locked year's GST liability and GSTR-1 for March change after filing, with nothing posted in the current period.
- **Checked by:** running the code. handleCancel (TaxInvoices.jsx:625-683) has no assertFYNotLocked call, while handleSave (382-388) and handleDelete (602) do. The tax_invoices rules block (firestore.rules:479-497) has no locked-FY clause; only journal_entries has one. Reproduced with buildAccountingSnapshot, fyFilter 2025-26, invoice dated 25-Mar-2026: before cancel Output GST Payable 18,000 and Sales Revenue 1,00,000; after cancel 0 and 0, with Non-Invoiced Sales Revenue 1,00,000. Nothing is posted in 2026-27. The handleDelete comment points users to cancellation as the 'credit-note' route for closed periods, but cancellation is a status flip that removes the invoice from the closed year exactly as a delete would.
- **Checker's correction:** Cancel is admin-only (and dual-signed under a partnership), so this is an admin action, but the lock is meant to bind the admin too.
- **Suggested fix:** Apply assertFYNotLocked in handleCancel and add the lock to the rules. For an invoice in a locked or already-filed period, require a credit note dated in the current period rather than flipping the status.

### 11. A vendor invoice linked to a PO disappears from the books when the PO is cancelled, the project is not Ongoing/Completed/Closed, or a second invoice is linked to the same PO

- **Where:** `src/utils/accounting.js` line 534
- **Area:** Purchases and vendors (also reported under: Deleting or renaming clients, vendors, employees)
- **Shows up in:** Accounting purchase book, journal, ledger, P&L, balance sheet, vendor party ledger; books digest (server copy); disagrees with GSTR-2/GSTR-3B on the same screen
- **Example:** PO 3,54,000 on project P. (a) Vendor invoice PI 1,00,000 + 18,000 GST is linked, then the PO is set to Cancelled (or the project is still Confirmed, or gets Cancelled): purchase book has 0 rows, no expense, no payable, no Input GST in the ledger, while GSTR-3B still shows ITC 18,000. (b) Vendor bills in two parts, PI-A 1,18,000 and PI-B 2,36,000, both linked to the PO: books show only PI-B (Purchase Expense 2,00,000, payable 2,36,000); PI-A's 1,18,000 is silently lost. Correct: every active PI posts once.
- **Checked by:** running the code. Reproduced with a throwaway vitest against buildAccountingSnapshot (file deleted). (a) Active PI 1,00,000+18,000 linked to a Cancelled PO, or to a PO on a 'Confirmed' project: purchaseBook = [], Purchase Expense 0, payable 0, Input GST 0. (b) Two active PIs linked to one PO (1,18,000 and 2,36,000): only PI-2 posts (expense 2,00,000, payable 2,36,000); the first is dropped because piByLinkedPO keeps one PI per PO (accounting.js:526-529) and linked PIs are excluded from purchaseBookFromPI (line 536). No guard found: Outsourcing.updatePOStatus (825-861) cancels with no linked-PI check; the Purchases-page PO picker (PurchaseInvoices.jsx:800-828) lists every non-cancelled PO of the vendor with no check for an existing linked PI; project statuses include Quoted/Confirmed/Cancelled which the PO loop skips (line 584). GSTR-2/3B (Accounting.jsx:803) reads purchase_invoices directly, so ITC is still shown. functions/books-digest.cjs:485-495 is identical.
- **Checker's correction:** For a 'Confirmed' project the PO itself does not post either, so the whole vendor cost is absent, not only the invoice.
- **Suggested fix:** Post every active PI from the PI itself (linked or not). In the PO loop, skip a PO that has any active linked PI (or post only the un-invoiced remainder). Block PO cancellation while an active PI is linked, or unlink it as part of the cancel. Apply the same change in functions/books-digest.cjs.

### 12. PO create, edit, cancel and invoice-linking have no financial-year lock check, and linking an invoice moves the cost into another year after close

- **Where:** `src/pages/Outsourcing.jsx` line 825
- **Area:** Purchases and vendors
- **Shows up in:** Closed-year P&L and balance sheet, vendor ledger and payables in the following year, FY rollover opening balances
- **Example:** PO dated 28-Mar-2026 for 3,00,000 + 54,000 GST. FY 2025-26 shows Purchase Expense 3,00,000 and is closed and locked; rollover carries vendor payable 3,54,000 into 2026-27. In May a vendor invoice of 2,00,000 + 36,000 dated 10-May-2026 is linked. FY 2025-26 Purchase Expense becomes 0 (closed year changed), and the FY 2026-27 view shows vendor payable 5,90,000 (rollover 3,54,000 + invoice 2,36,000) instead of 2,36,000. Cancelling or re-dating that PO has the same effect with no lock message.
- **Checked by:** running the code. The only assertFYNotLocked call in Outsourcing.jsx is line 478 (new invoice date in handleSaveVendorInvoice). handleCreatePO (612), handleUpdatePO (704) and updatePOStatus (825) have none, and firestore.rules enforces the lock only for journal_entries (lines 158-171, 374-376, 552-555) - nothing for projects or purchase_invoices. Reproduced the date shift: PO dated 2026-03-28 posts 3,00,000 expense / 3,54,000 payable in FY 2025-26; after linking a PI dated 2026-05-10 the FY 2025-26 snapshot has zero purchase rows and FY 2026-27 shows 2,36,000. Rollover opening balances are persisted per FY and included in the specific-FY view (accounting.js:1020-1030), so a rollover written before the link adds the stale 3,54,000 on top of the 2,36,000 in 2026-27.
- **Checker's correction:** The 5,90,000 double payable needs the year to be closed/rolled over before the invoice is linked; the lock bypass on PO create/edit/cancel needs no such ordering. fyLock.js header says every write path should validate, so this is a gap, not a design choice.
- **Suggested fix:** Call assertFYNotLocked on po.date (old and new) in handleCreatePO, handleUpdatePO and updatePOStatus, and on the PO date as well as the invoice date when linking a PI. Consider keeping the PO-dated accrual in its year and posting only the difference at the invoice date.

### 13. Editing or copying a 0% GST purchase order silently re-prices it at 18%

- **Where:** `src/pages/Outsourcing.jsx` line 378
- **Area:** Purchases and vendors
- **Shows up in:** PO PDF, vendor payable (Finance, Clients, vendor ledger), project P&L, purchase book and Input GST in Accounting
- **Example:** Itemised PO to an unregistered vendor: 50,000 at 0% GST, total 50,000. The user opens Edit to change the notes and clicks Update. Saved PO: gst_amount 9,000, amount 59,000. Vendor payable and project cost rise by 9,000 and the books show 9,000 of input GST that does not exist. Correct: stays 50,000 at 0%.
- **Checked by:** reading the code. Traced end to end in Outsourcing.jsx (page code, not importable). The GST select stores a numeric 0 for '0%' (line 1553); the PO is saved with gst_rate: 0 (652). openPOModal in edit mode loads gst_rate: vData.gst_rate || 18 (378), turning 0 into 18. handleUpdatePO then uses finalGstRate = poForm.gst_rate || 0 = 18 on the itemised path (712-720) and writes gst_amount and amount at 18%. handleDuplicatePO calls openPOModal(po, true) (417-419) so a copy is re-priced too. The package path uses ?? (386) and is not affected. No validation stops it; the form does display 'GST (18%)', but nothing warns that the stored rate changed.
- **Suggested fix:** Use `vData.gst_rate ?? 18` (or Number.isFinite check) when loading the form, matching the package-rate handling.

### 14. GSTR-1 / GSTR-3B JSON puts the whole financial year (or all years) under one month's return period

- **Where:** `src/utils/accountingExports.js` line 103
- **Area:** GST returns (also reported under: Dates and year boundaries)
- **Shows up in:** Accounting > GST Reports > 'GSTR-1 JSON' and 'GSTR-3B JSON' downloads (described on screen as 'for portal upload'); also the GST Summary and Excel export, which can only be produced for a full year.
- **Example:** FY 2026-27 selected in December. Invoices: April Rs 1,18,000, December Rs 1,18,000. 'GSTR-1 JSON' downloads GSTR1_<gstin>_122026.json containing BOTH invoices (taxable 2,00,000, tax 36,000) for return period Dec 2026. Correct: December only (taxable 1,00,000, tax 18,000). The GSTR-3B JSON has the same problem: osup_det and ITC are the April-to-date totals, labelled as December. If a purchase invoice carries a later date than the last sale, the period label is taken from the purchase.
- **Checked by:** running the code. Read src/pages/Accounting.jsx:757-762 and the GST tab UI (4101-4133): the only filter is fyFilter (default current FY, or 'all'); there is no month/quarter state anywhere in the page. src/utils/accountingExports.js:103-111 takes the latest date across gstr1+gstr2 rows and stamps fp/ret_period from it. Reproduced with a throwaway vitest calling exportGstrJson: invoices dated 2026-04-05 and 2026-12-10 gave file GSTR1_<gstin>_122026.json, fp '122026', both invoices in b2b[0].inv; GSTR-3B gave ret_period '122026' with osup_det txval 200000 / camt 18000 / samt 18000 (YTD). Adding a purchase row dated 2027-01-15 changed fp to '012027'. No guard found. I rate it high rather than critical: the wrong return is produced only if the user uploads the file, and a full year of data under one month is conspicuous, but the button is titled 'for portal upload' and the 3B JSON has no invoice-level check on the portal.
- **Checker's correction:** Line refs are accurate. The GSTR-1 on-screen help text also says 'Use this data to file your GSTR-1 return' (Accounting.jsx:4147) while showing the whole FY.
- **Suggested fix:** Add a return-period (month / quarter) selector to the GST tab, filter gstr1, gstr2 and notes by it, and derive fp / ret_period from the selected period rather than from the data. Refuse the JSON export when no single period is selected.

### 15. Credit and debit notes reduce the GST Summary / GSTR-3B but never appear in GSTR-1 (screen, Excel or JSON)

- **Where:** `src/pages/Accounting.jsx` line 906
- **Area:** GST returns
- **Shows up in:** Accounting > GST Reports: GSTR-1 tab footer, GSTR-2 tab footer, 'Export All GST' Excel, GSTR-1 JSON, GSTR-3B JSON.
- **Example:** Invoice SI-1: taxable 1,00,000, CGST 9,000, SGST 9,000. Credit note CN-1 to the same client: taxable 10,000, GST 1,800. GSTR-1 screen rows show 9,000 + 9,000, but the footer shows Taxable 1,00,000 / CGST 8,100 / SGST 8,100 / Total 1,18,000 (does not add up). GSTR-1 JSON reports 18,000 of tax and no credit note; GSTR-3B JSON reports 16,200. Filed as-is, GSTR-1 liability exceeds GSTR-3B by 1,800 (the kind of gap that triggers a DRC-01B intimation), and the buyer never sees the credit note in GSTR-2A/2B.
- **Checked by:** running the code. Accounting.jsx:850-927 builds gstNotes and nets them into gstr3b; a grep of the page shows gstNotes is used nowhere else (only built at 850, iterated at 899, returned at 962). GSTR-1 table rows (4167) and Excel sheet (accountingExports.js:54) list invoices only. Footer at 4189-4193 takes Taxable/Total from gstr1 rows (gross) but CGST/SGST/IGST from gstr3b (net of notes); the GSTR-2 footer at 4253-4257 does the same. Reproduced the exporter: GSTR-1 payload keys are gstin, fp, gt, cur_gt, b2b, b2cl, b2cs, hsn (no cdnr/cdnur) with invoice tax 9000+9000, while GSTR-3B osup_det showed 8100+8100 for the same data. The code comment at 840-841 admits the CDNR table is a 'follow-up', so the gap is known, but the mismatch between the two exports and the footer that does not add up are real.
- **Suggested fix:** List credit/debit notes as their own rows (CDNR / CDNUR) on the GSTR-1 and GSTR-2 tabs, export them in Excel and in the JSON cdnr/cdnur sections, and make each footer total the rows actually shown (gross rows, notes, net).

### 16. Input tax credit in the GST Summary does not reconcile to the Input GST accounts in the books

- **Where:** `src/pages/Accounting.jsx` line 803
- **Area:** GST returns
- **Shows up in:** Accounting > GST Reports (GSTR-2, GST Summary, GSTR-3B JSON) versus the ledger / trial balance / balance sheet 'Input GST Credit' and the overview 'GST to Pay Govt' card.
- **Example:** (a) PO-1 raised to a vendor for 1,00,000 + 18,000 GST, vendor bill not yet entered: books show ITC 18,000 and 'GST to Pay Govt' is 18,000 lower, while the GST Summary / GSTR-3B ITC is 0. (b) Vendor bill PI-1 (1,00,000 + 18,000) is entered against a PO on a project that is still Confirmed, or has moved to Settled: GST Summary claims ITC 18,000, but the books carry no purchase, no ITC and no payable for it. In both cases the net GST payable on the GST tab differs from the balance-sheet GST figure by 18,000, in opposite directions.
- **Checked by:** running the code. GST tab ITC comes only from purchase_invoices (Accounting.jsx:803-804). Books (src/utils/accounting.js:534-537, 583-647) take standalone PIs plus one row per PO on Completed/Closed/Ongoing projects via getOutsourcingCost, which falls back to the PO's own amount and GST. Reproduced with buildAccountingSnapshot: (a) Ongoing project, PO 1,00,000 + 18,000, no PI -> purchaseBook 1 row, 'Input GST Credit' 18,000, balanceSheet.assets.inputGstCredit 18,000; (b) Verified PI linked to that PO with project status 'Settled' or 'Confirmed' -> purchaseBook 0 rows, inputGstCredit 0, while resolvePurchaseGst gives the GST tab CGST 9,000 + SGST 9,000 for the same PI. 'Confirmed' is a standard project status and 'Settled' is referenced in TaxInvoices.jsx:32, so both cases occur in normal use. No reconciliation or guard found.
- **Checker's correction:** Minor addition: the two sides also use different status filters (GST tab excludes only Rejected/Cancelled; books also exclude Voided/Void/Draft), and a linked PI on an Ongoing project is posted to the lump 'Input GST Credit' account rather than the CGST/SGST heads.
- **Suggested fix:** Decide one rule for when ITC is recognised (a recorded vendor tax invoice) and use it in both places: do not debit Input GST for a PO that has no invoice (book the PO at taxable value or not at all), and post a linked purchase invoice regardless of the project's status. Add a reconciliation line on the GST tab: ITC per return vs Input GST ledger movement.

### 17. Public ledger link double-counts reimbursables that were already put on a tax invoice

- **Where:** `functions/index.js` line 1704
- **Area:** Client and vendor balances
- **Shows up in:** The client-facing public ledger link (screen, PDF and Excel export) for every client whose invoice has 'Include Client Reimbursable Expense' ticked. The portal shows a different, correct balance for the same client.
- **Example:** Project invoiced at 1,18,000 with a hotel reimbursable of 8,000 ticked into the invoice (final_amount 1,26,000, reimbursable_by_project {p1: 8000}). Public ledger shows Invoice 1,26,000 + Reimbursable 8,000 = 1,34,000 due. Portal shows 1,26,000. Correct is 1,26,000. Run with the real whitelist and helpers: portal billed 126000, public ledger billed 134000.
- **Checked by:** running the code. Read pickLedgerRow in functions/index.js (1702-1712): the keep list has no reimbursables_included, reimbursable_amount or reimbursable_by_project. getLedgerData sends tax invoices through it (line 1858) and PublicLedger.jsx:112 feeds them to buildClientBillingRows. reimbursablesInvoicedFor (helpers.js:83) returns 0 when reimbursables_included is missing, so each reimbursable is added again on top of an invoice whose final_amount already contains it. getPortalData passes raw invoice docs (line 1557), so the portal is right. Throwaway vitest using the real keep list (parsed from index.js) and the real helpers: portal billed 126000, public ledger billed 134000 (extra reimbursable row of 8000). No existing test covers the whitelist against buildClientBillingRows. TaxInvoices.jsx:534-536 does save these fields, so every invoice with the box ticked is affected.
- **Suggested fix:** Add 'reimbursables_included', 'reimbursable_amount' and 'reimbursable_by_project' to the pickLedgerRow keep list, and add a test that runs the ledger payload through buildClientBillingRows.

### 18. Payment reminder emails list paid invoices as overdue and ignore TDS, credit notes, journal receipts and opening balances

- **Where:** `functions/index.js` line 1435
- **Area:** Client and vendor balances (also reported under: Server copies and access rules)
- **Shows up in:** Clients receiving the automatic due-reminder email (sendDueReminders daily 09:30 and Run Reminders Now). The amount disagrees with the portal and the public ledger.
- **Example:** Client has invoices GST/001 1,18,000 (paid), GST/002 2,36,000 (paid), GST/003 1,18,000 paid 1,16,000 with 2,000 TDS posted through the TDS entry screen. Ledger and portal outstanding: 0. I ran the real processDueReminders body against a fake Firestore: it sent 'Payment reminder — Rs. 2,000.00 outstanding' and listed all three invoices, including the two fully paid ones, as overdue. It repeats every 7 days. A receipt booked as a journal voucher or a credit note has the same effect for its full amount.
- **Checked by:** running the code. Traced processDueReminders (functions/index.js 1373-1455). Outstanding = invoiced total minus the payments collection only (lines 1420, 1430, 1435); journal legs (TDS, credit notes, JV receipts) and the opening balance are never read, although getPortalData and getLedgerData fold them in. The 'overdue' list is every invoice from buildClientInvoiceList older than reminder_overdue_days (line 1424-1426), with no allocation of receipts and no use of due_date or billing terms. The email text says 'the following invoice(s) are overdue'. TDS entries credit 'Party: <name>' through journal_entries (Accounting.jsx:673), so they never reach this function. Ran the ported client-billing.cjs helpers with the scenario: outstanding 2000 and all three invoices listed, two of them fully paid. I did not run the function body against a fake Firestore; the logic is straight-line. Only fires when reminders_enabled is on; repeats every 7 days.
- **Checker's correction:** TDS deduction by clients is routine for this kind of business, so this is the normal case once reminders are enabled, not an edge case.
- **Suggested fix:** Compute outstanding with the same fold the portal uses (journal legs + opening balance), allocate receipts oldest-first so only unpaid invoices are listed, and use due_date / billing terms to decide what is overdue.

### 19. Razorpay payment links from invoices carry reference 'proj:undefined', so the receipt is posted to no client

- **Where:** `src/pages/TaxInvoices.jsx` line 701
- **Area:** Client and vendor balances (also reported under: Project to payment flow, Sales invoices)
- **Shows up in:** Every online payment made through a link created on the Tax Invoices page: client ledger, portal, Clients dashboard, due reminders, and the party ledger in the books.
- **Example:** Invoice of 1,18,000, staff sends the payment link, client pays online. I ran the real webhook body: it answered 200 ok and posted {amount: 118000, client_id: null, project_id: 'undefined'}. The client's ledger, portal, dashboard and reminders still show 1,18,000 due; the books credit 'Party: Unknown Party'. Correct is a 1,18,000 receipt against that client. Razorpay also requires reference_id to be unique per link, so later links with the same 'proj:undefined' are likely to be refused (not tested, no network).
- **Checked by:** reading the code. TaxInvoices.jsx:701 sends reference `proj:${inv.project_id}`. The saved invoice (lines 504-551) has project_ids only; no code in src writes a singular project_id on a tax invoice (only write path is TaxInvoices.jsx; Projects' group flow hands off to it). So the reference is the literal 'proj:undefined'. Webhook (functions/index.js 2102-2114): slice(5) gives 'undefined', projects/undefined does not exist, client_id stays null, and the payment is added anyway with client_id null and project_id 'undefined'. In accounting.js:877 that receipt credits 'Party: Unknown Party'; client ledger, portal and reminders filter payments by client_id and never see it. No guard refuses a receipt with no client. Traced end to end by reading; not executed (needs firebase-admin).
- **Checker's correction:** Only matters where Razorpay keys and webhook are configured. The claim that later links are refused for a duplicate reference_id is untested.
- **Suggested fix:** Send the invoice id and client id in the reference (for example a unique 'inv:<invoiceId>' and resolve client_id from the invoice in the webhook); refuse to post, or park for review, when no client can be resolved.

### 20. Vendor portal never finds the vendor's purchase orders: Job Value shows 0 and Balance goes negative

- **Where:** `functions/index.js` line 1595
- **Area:** Client and vendor balances (also reported under: Deleting or renaming clients, vendors, employees, Server copies and access rules)
- **Shows up in:** The self-service portal link when opened by a vendor (or a party of type Both, for the vendor part). It disagrees with the public ledger link and the staff vendor dashboard.
- **Example:** Vendor SoundCo has PO 1,18,000 on a client's project, 50,000 paid, and a Cr opening balance of 30,000. I ran the real getPortalData body: vendor = {jobs: [], billed: 0, paid: 50000, balance: -50000}, and the top tiles show Received 30,000 / Outstanding -30,000 with an 'Opening Balance' row under Payments Received. Correct: we owe 98,000. The staff dashboard helper gives job value 1,18,000 on the same data.
- **Checked by:** reading the code. getPortalData (functions/index.js 1515-1516) loads projects with where('client_id','==',cid), and the vendor block (1595-1623) loops only over that snapshot looking for po.vendor_id === cid. A vendor's POs live in other clients' projects, so jobs is empty and billed is 0, while vendor paid comes from vendor_payments: balance = 0 - paid, negative. getLedgerData (1775-1841) reads all projects plus project_financials for exactly this reason. The party's opening balance and journal legs are folded only into the client-side billed/received tiles (1572-1582), so a vendor's Cr opening balance shows as 'Received' with a negative Outstanding. Portal.jsx 82-84 and 139-141 render these. The portal link can be created for any party type (Clients.jsx:674, no type check). Not executed.
- **Suggested fix:** Read the vendor's POs the way getLedgerData does (all projects + project_financials, selectVendorProjectPOs), and for vendor parties net opening balance and journal legs into the vendor balance.

### 21. Year-closing transfer is posted twice, so Retained Earnings shows double the year's profit

- **Where:** `src/utils/accounting.js` line 1102
- **Area:** Journals and year-end closing (also reported under: Books engine, Dates and year boundaries, Partnership accounts, Statements and exported files)
- **Shows up in:** Balance Sheet (Retained Earnings and P&L Closing lines), Trial Balance, Retained Earnings ledger and exports, for every closed year and for the 'all years' view; also the WhatsApp/AI books digest built by the server copy.
- **Example:** FY 2025-26, one sale of 1,00,000, then Year Close. Ran buildAccountingSnapshot with the two docs exactly as the close writes them: Retained Earnings ledger = Cr 2,00,000 (two rows, both ref JV-0002-2025-26), 'Profit And Loss Closing' = Dr 2,00,000, trial balance totals 3,00,000. Correct is Cr 1,00,000 / Dr 1,00,000. Total equity still ties (the two errors cancel), which is why nothing flags it. Next year's opening Retained Earnings (from the rollover) is 1,00,000, so closing balance of the closed year no longer equals opening balance of the next year.
- **Checked by:** running the code. Read closeFinancialYear (src/pages/Accounting.jsx 2515-2595): one batch writes a journal_entries doc (source 'fy_closing', entries:[transferEntry]) AND fiscal_year_closings/{fy}.transferEntry. buildAccountingSnapshot (src/utils/accounting.js 1081-1119) posts both: the manualJournalEntries loop filters only status !== 'cancelled' and date, and the fiscalYearClosings loop posts transferEntry again. functions/books-digest.cjs 1040-1068 is identical. App.jsx passes the raw journal_entries collection, no source filter upstream; no test pins this (parity test uses fiscalYearClosings: []). Ran a throwaway vitest with the two docs exactly as the close writes them (sale 1,00,000): Retained Earnings Cr 2,00,000 (two rows, same ref JV-0002-2025-26), Profit And Loss Closing Dr 2,00,000, trial balance total 3,00,000, in both the 2025-26 and 'all' views. Balance Sheet lines show Previous Years' Profits 2,00,000 / (P&L Closing Transfer) -2,00,000 / This Year's Profit 1,00,000; equity total still 1,00,000, which is why nothing flags it.
- **Suggested fix:** Post the transfer from one source only: skip source==='fy_closing' rows in the manualJournalEntries loop (client and books-digest.cjs together), or stop reading transferEntry from fiscal_year_closings.

### 22. Closing a year does not stop new or changed transactions in that year, and the carried-forward balances are never refreshed

- **Where:** `src/pages/Accounting.jsx` line 2470
- **Area:** Journals and year-end closing
- **Shows up in:** Balance Sheet, party ledgers, GST payable/credit and Retained Earnings in the year after any closed year; the closed year's own P&L versus its closing voucher.
- **Example:** FY 2025-26 closed in September with profit 5,00,000 and balances rolled to 2026-27. In October the accountant enters a missed purchase bill dated 20-Mar-2026, 50,000 + 9,000 GST. It saves. FY 2025-26 P&L now shows 4,50,000 but the closing voucher and Retained Earnings still carry 5,00,000; the 2026-27 opening balances have no 59,000 payable and no 9,000 input GST, so in the 2026-27 view the vendor shows nothing owed and the later payment appears as an advance. 'All years' view shows the bill. Ran the same shape with an opening balance added to the closed year: 'all' view shows the party at 50,000, the 2026-27 view shows nothing.
- **Checked by:** running the code. closeFinancialYear never touches settings.locked_fys (only AdminTools.jsx writes it). The closed status is consulted only in Accounting.jsx (validateTransaction via closedFYs, reversal date at 1183/2175, postParsedEntry 1348) and BankReconciliation. TaxInvoices.jsx 382/387/602, PurchaseInvoices.jsx 337/340/432, Finance.jsx 62-212, Expenses.jsx, RecurringEntries.jsx 176 and Partnership.jsx 323 check lockedFYs only and do not even receive fiscalYearClosings. firestore.rules has no reference to fiscal_year_closings status in any write gate. Ran it: FY 2025-26 closed with profit 5,00,000 and rolled; a purchase bill dated 20-Mar-2026 for 50,000 + 9,000 added afterwards. 2025-26 view: net profit 4,50,000 while Retained Earnings stays 5,00,000; 2026-27 view: accounts payable 0, input GST 0, no vendor row; 'all' view: payable 59,000, input GST 9,000. Nothing refreshes the rollover rows. Made worse by finding 3, which pushes users to close early.
- **Checker's correction:** The separate admin FY Lock (Admin Tools) does block these writers if the admin also locks the year by hand; the defect is that Year Close does not do it and says nothing.
- **Suggested fix:** Make Year Close add the FY to locked_fys in the same batch (and Undo Close remove it), or have every lock check treat closed FYs as locked, including firestore.rules and the scheduled-draft function.

### 23. Reversing a voucher that sits in a locked year posts the reversal, then fails, and can be repeated

- **Where:** `src/pages/Accounting.jsx` line 1217
- **Area:** Journals and year-end closing
- **Shows up in:** Ledger, P&L and Trial Balance of the current year; All Entries list (original never shows 'Reversed').
- **Example:** FY 2025-26 is locked. In FY 2026-27 the accountant reverses JV-0041-2025-26 (Rent 25,000) from All Entries, which is the route the delete dialog tells them to use for locked years. Toast says it failed. They click Reverse again: a second reversal voucher is posted. Books now show rent reduced by 50,000 in 2026-27 against a 25,000 original. Each further click adds another 25,000. Not run (needs the rules emulator); traced from code plus the existing rules test.
- **Checked by:** reading the code. Traced end to end; not run (needs the rules emulator). handleReverseJournalEntry (Accounting.jsx 1163-1231) checks lock/closed only for today's date, then addDoc(reversal) at 1214 and a separate updateDoc on the original at 1217, not batched. firestore.rules 370-376: an update to journal_entries passes only if the diff is the ai_reviewed fields, or jeFyUnlocked, which fails when resource.data.fy is in locked_fys (line 171). The reversed/reversed_by diff is not exempt, so the second write is denied; tests/firestore-rules.test.js 'accountant CANNOT update a locked-FY entry' asserts exactly this. The reversal is already saved, the catch shows 'Failed to post reversal voucher', the original is unflagged, and the Reverse button (4530-4531) has no lock condition and no check for an existing entry with reverses_voucher_id, so each click posts another reversal. handleChatReverse (2179-2183) refuses a locked-year original, so the two paths disagree. The comment at 1235 directs users to this reversal route for locked years.
- **Checker's correction:** Only occurs when the admin has locked the original's FY via Admin Tools; a closed-but-unlocked year is not affected.
- **Suggested fix:** Write the reversal and the flag in one writeBatch; either allow the reversed_* fields through the rules exemption or block the button for locked-year originals with a clear message; also refuse a reversal when another entry already has reverses_voucher_id = this id.

### 24. A new year's books start from zero until the previous year is closed, so receivables, bank and GST are wrong in the default view

- **Where:** `src/utils/accounting.js` line 1020
- **Area:** Journals and year-end closing
- **Shows up in:** Overview money-in/money-out cards, Party Accounts, Ageing, Balance Sheet, Trial Balance and bank balance for the current FY, from 1 April until the prior year is closed.
- **Example:** Invoice on 31-Mar-2026 for 1,00,000 + 18,000 GST; client pays 1,18,000 on 10-Apr-2026; FY 2025-26 not yet closed (normal until the audit is done). Ran it: FY 2026-27 view shows the client at Cr 1,18,000, i.e. Accounts Payable 1,18,000 and receivable 0, and GST payable 0. 'All years' view correctly shows the client at 0 and GST payable 18,000. The Overview 'you owe' card, Balance Sheet, ageing and party ledger all read from this snapshot.
- **Checked by:** running the code. accounting.js 459 filters every source by inFY(date) for a specific FY, and 1020-1031 brings forward only opening_balances rows with row.fy === fyFilter; fy_rollover rows are created only by closeFinancialYear. Accounting.jsx 148 defaults fyFilter to the current FY. Grepped Accounting.jsx and accounting.js for any provisional carry-forward or prior-year-open warning: none. Ran it: invoice 31-Mar-2026 for 1,18,000, receipt 10-Apr-2026, 2025-26 not closed. FY 2026-27 view: Party Acme Cr 1,18,000, accounts payable 1,18,000, receivable 0, GST payable 0. 'All' view: Acme 0, GST payable 18,000. The Overview money-in/out cards (realPartyBalances, 721-730), ageing and Balance Sheet all read this snapshot. This is how the FY view is designed rather than a coding slip, but the default view gives wrong balances every year from 1 April until the prior year is closed.
- **Checker's correction:** Bank is also understated in general (it happened to match in this scenario only because the single receipt fell in the new year).
- **Suggested fix:** When the prior FY is not closed, compute provisional opening balances from the prior-year ledger (same computeFyRolloverRows logic) instead of starting at zero, and label them provisional.

### 25. Chat: a TDS percentage is booked as rupees ("TDS 2%" = Rs 2), or dropped; net-paid wording is treated as gross

- **Where:** `src/utils/aiAccountant/extract.js` line 96
- **Area:** TDS, compliance and depreciation
- **Shows up in:** AI Accountant chat previews and posted vouchers; TDS Payable (TDS Tracker, monthly deposit summary), vendor ledger, Bank ledger, bank reconciliation.
- **Example:** (a) "paid Sharma Traders 100000 by bank tds 2% deducted" gives Cr Bank 99,998 + Cr TDS Payable 2 (correct 98,000 + 2,000). "paid Acme Consulting 50000 by bank TDS @ 10% u/s 194J" gives TDS Payable 10 (correct 5,000). "salary 50000 to Rahul by bank TDS 10% deducted" gives TDS 10. (b) "paid Sharma Traders 100000 by bank less 2% TDS" gives a plain payment of 1,00,000 with no TDS leg and no warning. (c) "paid Sharma Traders 98000 by bank after deducting TDS 2000" gives Cr Bank 96,000 + TDS 2,000, so the vendor is settled for 98,000 instead of 1,00,000 and the bank ledger is Rs 2,000 away from the bank statement.
- **Checked by:** running the code. Ran parseMessage on each phrase. (a) "paid Sharma Traders 100000 by bank tds 2% deducted" gives Cr Bank 99,998 + Cr TDS Payable 2; "paid Acme Consulting 50000 by bank TDS @ 10% u/s 194J" gives Bank 49,990 + TDS Payable 10; "salary 50000 to Rahul by bank TDS 10% deducted" gives Bank 49,990 + TDS Payable 10. (b) "paid Sharma Traders 100000 by bank less 2% TDS" gives a plain Dr Party / Cr Bank 1,00,000 with no TDS leg and no warning. (c) "paid Sharma Traders 98000 by bank after deducting TDS 2000" gives Bank 96,000 + TDS Payable 2,000. extract.js:96 takes the first number after "tds" with no check for a following %, and extract.js:111 takes the largest number as gross. No downstream guard (the validator has no rate or amount sanity check) and no test covers percentage wording. I keep high: percentage wording is the natural way to state TDS, and the resulting preview looks nearly right (99,998), so it is easy to confirm and it understates TDS Payable.
- **Checker's correction:** Part (c) is weaker than (a) and (b): the largest-number-is-gross rule is documented in extract.js:118 and pinned by tests/nlu-tds.test.js for "paid X 50000, TDS 5000 deducted". "Paid 98000 after deducting TDS 2000" is a wording ambiguity, not a clear bug.
- **Suggested fix:** Detect `N%` next to TDS and compute tds = gross * N / 100. Do not accept a bare number followed by % as rupees. When only two figures are given with "after deducting / net of", treat the larger as net paid (gross = net + tds), or ask.

### 26. Bank reconciliation only looks at journal vouchers, so receipts and payments recorded elsewhere show as unmatched and get booked a second time

- **Where:** `src/pages/BankReconciliation.jsx` line 443
- **Area:** Bank reconciliation and assistant entries
- **Shows up in:** Bank Reconciliation screen (Matches / Unmatched tabs, closing-balance card), and then the Bank ledger, party ledgers, receivables/payables ageing and balance sheet once the duplicate is booked.
- **Example:** A client receipt of Rs 50,000 by NEFT is recorded in Finance > Payments (Bank ledger = 50,000). The bank statement line 'NEFT ACME CORP 50,000' is uploaded. Result: 0 matches, 1 unmatched row. Clicking 'Book entry' proposes Dr Bank 50,000 / Cr Party: Acme Corp, the audit says postable, with no duplicate warning. After posting, Bank shows 1,00,000 and Acme is credited twice. Correct: the row should match the existing receipt and Bank should stay 50,000. (Run with the real helpers: Bank went 50,000 -> 1,00,000.)
- **Checked by:** running the code. Traced and reproduced. BankReconciliation.jsx:443-451 feeds reconcile() only manualJournalEntries (App.jsx passes the journal_entries collection). accounting.js:859-1018 posts payments, vendor_payments, payouts and advances to 'Bank' for every non-cash mode, so those are in the book balance but can never be a match candidate. Repro with real helpers: a 50,000 NEFT receipt in payments gives Bank 50,000; the statement row gives 0 matches / 1 unmatched; buildRowBookingDraft proposes Dr Bank / Cr Party: Acme Corp, validator returns no warning and canPost = true; after posting Bank = 1,00,000 and the party is credited twice. No guard found: the validator duplicate check (validator.js:116) reads journal vouchers only and only within 60 seconds; the balance card text even says 'Reconcile or book these'. The only protection is the accountant remembering the receipt is already in Finance > Payments.
- **Checker's correction:** The page subtitle does say it matches 'posted journal entries', so the narrow scope is stated, but the book-balance card and the Book entry button use the whole ledger, which is what makes the duplicate possible.
- **Suggested fix:** Build the match pool from every record that hits the bank ledger (receipts, vendor payments, payouts, advances, cash-mode invoices) as well as journal vouchers, store a reconciled flag on those records too, and make the 'Book entry' duplicate check look at the whole ledger for the same date/amount/party.

### 27. Recurring Entries page shows blank rows and its Post / Post-all / Pause / Delete buttons do nothing, so rules created there never reach the books

- **Where:** `src/pages/RecurringEntries.jsx` line 381
- **Area:** Recurring entries
- **Shows up in:** Accounts -> Recurring Entries tab (Due Now and Upcoming tables, Post, Post all, Pause/Resume, Edit, Delete); the P&L / ledgers that are missing the recurring rent, EMI and salary journals.
- **Example:** Rule 'Office Rent', monthly, start 2026-10-01, Dr Rent Expense / Cr Bank Rs 50,000. On 2026-12-19 three runs are due (1 Oct, 1 Nov, 1 Dec). I rendered the real page with this rule: the Due Now row has an empty Name and Schedule, Amount Rs 0.00, 'Dr: -- / Cr: --', and the header button reads 'Post all 1 due'. dueRuns(real rule) = [2026-10-01, 2026-11-01, 2026-12-01] but dueRuns(the object the page passes) = []. Result: Rs 1,50,000 of rent is never posted, while App.jsx toasts '1 recurring rule is due to post' on every login. Correct: three JVs of Rs 50,000 dated 1 Oct / 1 Nov / 1 Dec. Template schedules created via Accounting -> Templates -> Schedule also cannot be paused or deleted here, so they generate drafts until their end date.
- **Checked by:** running the code. Traced end to end and ran the helper. partitionRules returns wrappers ({rule, runs} / {rule, next}); RecurringEntries.jsx passes partition.due / partition.upcoming straight into RuleSection (lines 381, 398) and postAllDue (line 220). On a wrapper, id, name and template are undefined, and dueRuns(wrapper, '2026-12-19') returned [] while dueRuns(real rule) returned 2026-10-01, 2026-11-01, 2026-12-01. So Post and Post all toast 'No runs due'; Pause throws on doc(..., undefined) before its try block; Delete fails; Edit opens a blank form in create mode. No other path posts inline rules: the server cron reads only rules with template_id (functions/index.js:287), and recurringRules is used nowhere else in Accounting.jsx, so template schedules cannot be paused or deleted from any screen either. tests/recurring.test.js only checks list lengths, so nothing pins this. I did not render the page; this is from the code plus the helper run.
- **Checker's correction:** The failure is visible (blank rows, 'No runs due'), not silent. Pause gives no toast at all because doc() throws outside the try.
- **Suggested fix:** Unwrap in the page: pass `partition.due.map(d => d.rule)` / `partition.upcoming.map(u => u.rule)` (or have RuleSection and postAllDue read `item.rule`), and show the computed next/due dates from the wrapper. Add a render test for the page.

### 28. Undoing a year-end close leaves the partner appropriation voucher in the books, so closing again credits partners twice

- **Where:** `src/pages/Accounting.jsx` line 2833
- **Area:** Partnership accounts
- **Shows up in:** Journal, ledger, trial balance and balance sheet (capital and retained earnings lines), next-year opening balances, Partnership share report, next year's interest on capital.
- **Example:** FY 2025-26, profit 12,00,000; A opens with 6,00,000, B with 4,00,000; 60/40, 12% interest, 3,00,000 remuneration each. Close credits A 6,60,000 and B 5,40,000. Admin clicks Undo Close: AP-2025-26 stays, so the reopened year shows Capital A 12,60,000 and Retained Earnings at a 12,00,000 debit. Close again: a second AP-2025-26 is posted. Next-year opening balances become A 19,20,000 (correct 12,60,000), B 14,80,000 (correct 9,40,000), Retained Earnings Dr 12,00,000 (correct 0). Next year's 12% interest is then charged on the inflated capital.
- **Checked by:** running the code. Read src/pages/Accounting.jsx 2772-2858: the undo deletes only journals with source 'fy_closing' and the matching voucher_no, the fy_rollover opening balances and the closing record. The 'fy_appropriation' voucher written at 2568-2579 is never touched, and closeFinancialYear (2470-2581) has no check for an existing one. No guard in firestore.rules or tests. Ran the real buildAccountingSnapshot, computeAppropriation and computeFyRolloverRows with the page's close steps copied: after undo the reopened year shows Capital A 12,60,000, Capital B 9,40,000, Retained Earnings Dr 12,00,000; the second close writes next-year openings Capital A Cr 19,20,000, Capital B Cr 14,80,000, Retained Earnings Dr 12,00,000 and posts a second AP-2025-26. Figures match the finding exactly.
- **Checker's correction:** The undo confirmation dialog also does not mention the appropriation voucher, so the admin gets no hint that it stays.
- **Suggested fix:** In the undo, also delete (or reverse) every journal entry with source 'fy_appropriation' for that FY; store the appropriation voucher id on the closing record. In the close, refuse to post if an fy_appropriation voucher for the FY already exists. Block Reverse/Delete on fy_appropriation vouchers the same way fy_closing is blocked. Note: the run used the real buildAccountingSnapshot, computeAppropriation and computeFyRolloverRows; the page's own adjustment step (lines 2623-2635) had to be copied into the test because the page cannot be imported.

### 29. After a year is closed, invoicing last year's unbilled work (or receiving the vendor bill for last year's PO) doubles the receivable, payable, input GST and profit in the new-year view

- **Where:** `src/utils/accounting.js` line 710
- **Area:** Reports that disagree
- **Shows up in:** Accounting page with a specific FY selected (that is its default): ledger, trial balance, balance sheet, receivable/payable cards, ageing, P&L, Excel/Tally exports, the AI books digest, and the server copy in functions/books-digest.cjs.
- **Example:** Project ended 28-Mar-2026, 50,000 + 9,000 GST, not invoiced; PO 30,000 + 5,400. Close FY 2025-26: rollover writes client Dr 50,000, vendor Cr 35,400, Input GST 5,400, Retained Earnings Cr 20,000. On 5-Apr-2026 raise the invoice (59,000); on 8-Apr the vendor's purchase invoice is linked to the PO. FY 2026-27 view now shows client receivable 109,000 (correct 59,000), vendor payable 70,800 (correct 35,400), and profit 20,000 again although it is already in retained earnings. The closed FY 2025-26 recomputes to revenue 0 / profit 0. The 'All years' view shows the right 59,000 / 35,400.
- **Checked by:** running the code. Reproduced against the real buildAccountingSnapshot + computeFyRolloverRows. Project ended 28-Mar-2026 (50,000 + 9,000), PO 30,000 + 5,400. FY 2025-26 before close: client Dr 50,000, vendor Cr 35,400, net profit 20,000; rollover rows = Input GST Credit Dr 5,400, Party client Dr 50,000, Party vendor Cr 35,400, Retained Earnings Cr 20,000. After a tax invoice dated 5-Apr and a linked purchase invoice dated 8-Apr, FY 2026-27 shows client 109,000, vendor 70,800, Input GST Credit 10,800, revenue 50,000 and net profit 20,000 again with Retained Earnings 20,000; FY 2025-26 recomputes to revenue 0 / profit 0; 'all' shows the correct 59,000 / 35,400. Cause traced: invoicedProjectIds is not FY-scoped so the old-year accrual vanishes (accounting.js:712) while the rolled opening balance stays (accounting.js:1030), and a linked PI moves the PO entry date to the PI date (accounting.js:608). No guard found: closeFinancialYear (Accounting.jsx:2469-2669) and buildCloseChecklist have no unbilled-work check, and FY lock does not apply because the new invoice is dated in the open year. Accounting defaults to a specific FY (Accounting.jsx:148). functions/books-digest.cjs has the same logic (lines 624-671, 986).
- **Checker's correction:** It only happens when the year is closed BEFORE the invoice / vendor bill is entered. If the April invoice already exists when the year is closed, the project is simply recognised in the new year with no doubling. Books stay in balance and GSTR-3B (built from invoices, not the ledger) is not affected, so I rate it high rather than critical. The PO side doubles only when a purchase invoice dated in the new year is linked after the close; a PO with no linked PI stays in its own year.
- **Suggested fix:** Keep the accrual in the year it was made and, in the year the invoice (or vendor bill) is dated, post a reversing entry for the rolled amount (Dr Non-Invoiced Sales Revenue / Cr Party for the accrued taxable; the mirror for the PO accrual and its input GST). Apply the same change to functions/books-digest.cjs and add a test that closes a year with unbilled work and invoices it in the next.

### 30. Net GST for the same period is computed four different ways; books and two reports take input credit on POs that have no vendor invoice

- **Where:** `src/pages/Reports.jsx` line 932
- **Area:** Reports that disagree
- **Shows up in:** Reports > GST Report, GST Rate-wise, ITC Register; Accounting balance sheet GST lines and the AI 'GST payable' answer; all disagree with Accounting > GST (GSTR-3B), which is the filing basis.
- **Example:** June: tax invoice 1,00,000 + 18,000; one completed unbilled show 50,000 + 9,000; a verified purchase invoice 20,000 + 3,600 (Take in Ledger not ticked); a PO 30,000 + 5,400 with no vendor bill. GSTR-3B net 14,400. Reports GST Report net 12,600. Rate-wise net 18,000. Balance sheet net GST payable 9,000 (run showed Input GST Credit 9,000, of which 5,400 is the un-invoiced PO). ITC Register shows the verified 3,600 as 'Eligible ITC: No'.
- **Checked by:** running the code. Code traced for all four views and the books figure reproduced. Accounting GSTR-3B: output from active tax invoices, input from all non-rejected/cancelled purchase invoices (Accounting.jsx:773-835) = 18,000 - 3,600 = 14,400. Reports GST Report: input is only getEffectivePOCost(po).gst per PO (Reports.jsx:932-945), standalone purchase invoices never added = 18,000 - 5,400 = 12,600. Reports GST Rate-wise: output from every Completed/Closed project whether invoiced or not (Reports.jsx:1255-1269) = 27,000 - 9,000 = 18,000. Books: test run gave Input GST Credit 9,000 (3,600 PI + 5,400 un-invoiced PO), gross output 18,000, net 9,000. ITC Register uses pi.include_in_ledger for 'Eligible ITC' (Reports.jsx:1173); that field is the 'Take in Ledger' vendor-public-ledger checkbox, default false (PurchaseInvoices.jsx:80, 836-845), so a verified invoice shows 'No'.
- **Checker's correction:** The filing basis (Accounting > GST) is itself consistent; the wrong figures are in the three Reports views and the balance-sheet Input GST Credit. Booking input credit on a PO with no vendor invoice is an accrual choice in the books but it does overstate the Input GST Credit asset and the net 'GST payable' answer.
- **Suggested fix:** Build the three Reports GST views from the same gstData used for GSTR-1/3B. Book input GST only when a vendor/purchase invoice exists (post PO-only cost without the GST leg). Derive ITC eligibility from invoice status, not from include_in_ledger.

### 31. Edit Project saved by a manager who cannot see the project's money wipes its package cost and logistics, and blanks the owner and GSTIN

- **Where:** `src/pages/Projects.jsx` line 783
- **Area:** Project to payment flow
- **Shows up in:** Project summary, quotation, proforma, tax invoice form totals, client ledger, sales book for un-invoiced and stamp-invoiced projects, commission, owner manager's access
- **Example:** Manager A's project has Package Cost 2,50,000 and transport 8,000. Manager B (operational access only) opens Edit Project, corrects the venue, presses Update. project_financials now holds package_cost 0 and logistics {}; client_owner_id is '' so Manager A can no longer read the money; party GSTIN is '' and supply_type is re-saved as intra-state. Revenue falls from 2,50,000 to whatever the item lines add up to. Correct: a save that does not edit money must not write money fields. The same wipe happens to an admin who presses Edit before the project_financials listener has delivered (its error handler is a silent noop).
- **Checked by:** running the code. Traced end to end. src/pages/Projects.jsx:3972 shows the Edit button to every admin/manager with no owner check; openEdit (732-747) fills the form from the merged project, which for a non-owner manager has no package_cost/logistics_costs (project_financials read is owner-scoped, firestore.rules:617-624) and no client record (App.jsx:1476 loads only owned clients). handleSaveProject (783-793) then writes {...newProj} plus client_owner_id: selectedClient?.owner_id || '' and party_company_* from getPartyCompanies(undefined) = [] -> all ''. Rules allow any role to write projects (firestore.rules:319-335 excludes only project_financials). I sliced the real trigger code out of functions/index.js and ran it: projectHasEmbeddedMoney(after) = true (package_cost 0 is !== undefined), buildProjectFin returned {client_owner_id:'', created_by:'mgrA', package_cost:0, package_cost_gst:18, logistics_costs:{}}, and the Admin SDK's own DocumentMask.fromObject gave the merge mask [client_owner_id, created_by, logistics_costs, package_cost, package_cost_gst], so the empty map replaces the stored logistics. No server trigger restores client_owner_id (onClientWritten only fires when the client's owner changes). supply_type is also recomputed with a blank client GSTIN, i.e. intra-state. The admin-before-listener variant exists in code (noop error handler, App.jsx:1464) but needs a narrow timing window. Rated high rather than critical because it needs an organisation with more than one manager (or that timing window); where that is the case the loss is silent and permanent.
- **Checker's correction:** Items are not wiped by this path (the saved items carry no money, so fin.items is not written); created_by is preserved, so a manager who created the project keeps read access - only access via client ownership is lost.
- **Suggested fix:** In handleSaveProject on edit, write only the fields the form edits; omit items, logistics_costs, invoice_* and status, and send package_cost only when the user changed it and can see project money. Do not overwrite client_owner_id or party_company_* when the client is not in the caller's list.

### 32. A manager who cannot see prices zeroes an item's price by editing its quantity, and their item removals never reach the money copy

- **Where:** `src/pages/Projects.jsx` line 1817
- **Area:** Project to payment flow
- **Shows up in:** Project totals, quotation, proforma, challan value, tax invoice computed total, sales book for un-invoiced projects
- **Example:** Project has Speaker 10,000 and LED 40,000. Non-owner manager changes the LED quantity from 20 to 22 (Rate box is blank for them) and saves: the LED line in project_financials becomes rate 0, amount 0, and project revenue drops to 10,000. If instead they remove the LED line, the base doc has 1 item but the money copy still has 2, so the owner, admin and every invoice still bill the removed LED.
- **Checked by:** running the code. Edit/remove buttons at Projects.jsx:2369-2376 are gated only on role manager/admin; handleUpdateItemAllocation (1803-1828) checks only can(role,'projects','allocation') and rate < 0. EditItemAllocationModal (4272+) shows a blank Rate for a non-owner because the item has no money. finalItem therefore carries rate 0, gst_rate 0, amount 0, total 0. Ran the real buildProjectFin: the edited line came back {qty:22, rate:0, gst_rate:0, amount:0, gst_amount:0, total:0} ('fresh money wins', functions/index.js:2624) while the untouched line was restored from the sibling. For removal (1834-1845) the written array has no money fields, projectHasEmbeddedMoney returned false, the trigger exits at index.js:2670 and project_financials keeps the removed line; App.jsx:1455 then overlays the sibling's items over the base for admin/accountant/owner. Needs a non-owner manager acting on another manager's project, which the app explicitly permits as 'operational access'.
- **Checker's correction:** The GST rate of the edited line is also reset to 0, not only the price.
- **Suggested fix:** Block price-affecting item edits when the caller cannot see project money, or send only qty/days and let the server recompute amount from the stored rate. In the trigger, reconcile the sibling's items to the base array's ids on every items change, whether or not money is present.

### 33. Proforma invoice leaves out logistics entered as split lines

- **Where:** `src/utils/pdf/projectPdf.js` line 715
- **Area:** Project to payment flow
- **Shows up in:** Proforma Invoice PDF; Group Invoice summary panel on the Projects page
- **Example:** Quote 25,960 including 14,160 of transport split into two lines. Proforma sent to the client for advance shows 11,800. Correct: 25,960.
- **Checked by:** running the code. projectPdf.js:713-720 and 746 read only cost.amount / cost.gst from the logistics snapshot; split-line records are {lines:[...]} (Projects.jsx:1677-1683). The quotation in the same file and every helper use getLogisticsLines/sumLogisticsRecord. Rendered the real generateProformaInvoicePDF: Speaker 11,800 plus transport lines 8,000 + 4,000 at 18% (getProjectGrandTotal 25,960) printed 11,800.00 and no 25,960.00, with no transport row. Second case: a record split from a legacy 5,000 (persistLogisticsLines keeps the old amount/gst beside lines) printed 17,700.00 against a true 22,420. The Group Invoice summary (Projects.jsx:4230-4236) has the same c.amount shortcut, but that panel is a preview only; the invoice form itself uses computeProjectsTotals.
- **Suggested fix:** Build the proforma rows with getLogisticsLines / sumLogisticsRecord, as the quotation does, and use the same helpers in the Group Invoice summary.

### 34. Exact-mode restore deletes every project's money (project_financials) and still reports success

- **Where:** `src/pages/AdminTools.jsx` line 363
- **Area:** Backup, restore and import
- **Shows up in:** Every screen that reads project money after an Exact restore: Projects (rates, package cost, logistics, POs, proformas, challan values), Accounting books and P&L (non-invoiced sales, purchase book, input GST), Outsourcing, vendor ledgers, commission.
- **Example:** Two completed, un-invoiced projects: P1 items 1,00,000 + 18% GST with a PO of 40,000 + 7,200 GST; P2 package_cost 2,50,000. Books before: unbilled revenue 3,50,000, outsourcing purchases 40,000, net profit 3,10,000. Take a full backup, restore the same file in Exact mode. Report shows clients/project_financials/projects all ok and the toast says 'Restore completed successfully'. After: project_financials has 0 docs, unbilled revenue 0, purchases 0, net profit 0. Same result whether the delete triggers run immediately or only after the whole restore. Same result when the file holds only 'projects' (for example a Data Portal export fed to Exact restore). Overwrite mode keeps all the money (3,50,000 / 40,000). Purchase invoices linked to a PO also drop out of the purchase book, because buildAccountingSnapshot books linked PIs only through project.purchase_orders. Recovery is possible only by restoring the same file again in Overwrite mode.
- **Checked by:** running the code. Traced end to end and ran a simulation built on the real helpers sliced out of functions/index.js (buildProjectFin, projectHasEmbeddedMoney, buildProjectStrip) plus the ordering expression from AdminTools.handleRestore and the merge from App.jsx. The order is [employees, users, userRoles, settings, ...sorted], and 'project_financials' sorts before 'projects' ('_' 0x5F < 's' 0x73). Exact mode wipes and rewrites project_financials, then recursiveDelete on projects fires onProjectWritten with after=null for each doc, whose branch at functions/index.js:2663-2666 deletes the just-restored sibling. The project docs written back are stripped base docs, so line 2670 returns and nothing re-mirrors. Result in the run: projects P1/P2 present, project_financials empty, unbilled revenue 3,50,000 -> 0, both when triggers run immediately and when they run after the whole restore. Overwrite mode kept 3,50,000. A file holding only stripped 'projects' gives the same loss. The linked purchase invoice also dropped out of the purchase book (40,000 -> 0) because accounting.js:536 excludes linked PIs and books them only via project.purchase_orders. No guard found: no restore marker, no post-restore check, no test covering restore order (tests/backup-codec.test.js covers the codec only). The report shows every collection ok and the success toast is shown.
- **Checker's correction:** Severity lowered from critical to high: Exact-mode restore is a rare admin operation rather than normal use, and the money is recoverable by restoring the same file again in Overwrite mode. If the backup's project docs still carry embedded money (a pre-scrub backup), the rewrite re-mirrors them, so the loss applies to backups of already-stripped projects (the current normal state).
- **Suggested fix:** Restore 'projects' before 'project_financials', and make the trigger's delete branch re-read the project doc and skip the sibling delete if the project exists again (or skip while a restore marker doc is set). Reordering alone is not enough because the delete triggers can arrive late. Add a post-restore check that every restored project_financials id still exists.

### 35. Approving a shift request adds a second time log without checking for the one it corrects, so the same day is paid twice

- **Where:** `src/pages/HRAttendance.jsx` line 141
- **Area:** Attendance hours to payroll
- **Shows up in:** Payroll gross pay and payslip, HR Reports hours summary, Daily Report manpower, project and client labour-cost PDFs.
- **Example:** Employee forgets to check out on 20 June: own log 09:00-23:00 (14 h). He files a shift request for the true 09:00-18:00 (9 h) and admin approves. June payroll: 14 + 9 = 23 h for one day, Rs 2,300 at Rs 100/h. Correct: 9 h, Rs 900.
- **Checked by:** running the code. Read HRAttendance.jsx:133-166. On approval it does an unconditional addDoc to timeLogs with checkIn sr.startTime / checkOut sr.endTime. There is no query of existing logs for that employee, and the original log is not closed, linked or replaced. HRPortal.jsx:524 tells staff to use it for 'a missed or wrong attendance'. HRPayroll.jsx:44-48 sums getLogHours over every log whose checkIn is in the month, with no overlap test. Repro: own log 09:00-23:00 plus SR log 09:00-18:00 gives 23 h. Neither handleShiftSubmit (HRPortal:190) nor handleSaveShift (HRAttendance:116) checks end > start. The only mitigation is an admin remembering to delete the old log by hand; nothing prompts for it. The double-click part is plausible but not shown: the guard reads sr.status from the render closure and the buttons only disappear after the snapshot returns.
- **Checker's correction:** The two-quick-clicks duplicate is a plausible race, not demonstrated. The rest stands.
- **Suggested fix:** On approval, find the employee's logs overlapping [startTime, endTime]; either update that log in place (keeping the original times for audit) or require the admin to choose replace/add. Do the status change and the log write in one transaction keyed on the request id so a repeat click cannot add a second log. Reject endTime <= startTime.

### 36. Max-shift block and late-checkout flags exist only on the Dashboard; checking out from HR Portal skips them, and Auto-Close Hours does nothing

- **Where:** `src/pages/HRPortal.jsx` line 153
- **Area:** Attendance hours to payroll
- **Shows up in:** Payroll gross pay, payslip, HR Reports, labour cost on Daily Report and project PDFs. The Working Hours Audit report still shows the long shift, but nothing stops payroll from paying it.
- **Example:** Settings: Max Shift 12 h, Block Checkout Beyond Max Hours ON. Employee checks in 10 June 09:00 and forgets to check out. On 13 June 09:00 he opens HR Portal and taps Check Out: accepted, no flag, log = 72 h, payroll pays Rs 7,200 at Rs 100/h. The same tap on the Dashboard would have been refused. Correct: blocked or capped, and flagged for review.
- **Checked by:** running the code. HRPortal.jsx:153-173 handleCheckOut writes only `{ checkOut: now, gpsCheckOut: gps }`. Dashboard.jsx:171-214 has the maxShiftHours test, the enforceMaxShift hard block, the late-reason modal and the lateCheckout / suspiciousNightCheckout flags. HR Portal is open to every role (permissions.js:219), so the block is skipped by using the other screen. Grep of src/ and functions/ for autoCloseHours finds only constants.js:121 and the HRSettings.jsx:99 field, with the text at line 101 promising automatic closure; nothing reads it, and the only writer of autoClosed:true is the manual force-close (HRAttendance:59). getLogHours (helpers.js:1003) has no cap; repro: a 72 h span returns 72. The 'Correct checkout time' button (HRAttendance:322) needs lateCheckout or suspiciousNightCheckout, which a portal checkout never sets. Night test `checkoutHour >= suspiciousHour` (Dashboard:185, HRReports:317) is false for a 02:00 checkout. Partial mitigation: the Working Hours Audit report bands shifts by computed hours, so a long shift is visible there, but payroll still pays it.
- **Checker's correction:** enforceMaxShift is not in the defaults, so the hard block is off unless the admin turns it on. The missing flags and missing auto-close apply either way.
- **Suggested fix:** Move the checkout rules into one shared function used by both screens. Either implement auto-close (scheduled function closing shifts older than autoCloseHours at a capped time) or remove the setting and its promise. Offer the checkout correction on any closed log, and treat hours below a morning cut-off as night.

### 37. Package-cost projects get two different GST amounts: flat package rate in the books, proforma PDF, quote page and project P&L; rate-wise mix in the grand total, tax invoice and client ledger

- **Where:** `src/utils/accounting.js` line 26
- **Area:** Rounding and numbers stored as text (also reported under: Books engine, Sales invoices, Server copies and access rules)
- **Shows up in:** Sales book, party ledger, Output GST Payable and balance sheet for stamped invoices; Proforma Invoice PDF; Quote Approval page; Reports > Project P&L; Projects bulk-invoice preview — versus Tax Invoice, client ledger link, portal and reminders
- **Example:** Project: package_cost 1,00,000, package_cost_gst 18, items 60,000 @18%, transport 40,000 @0%, invoice number stamped on the project (no tax_invoices document). Run result: getProjectGrandTotal = 1,10,800 and the client ledger row = 1,10,800 (GST 10,800); buildAccountingSnapshot sales row = taxable 1,00,000 + GST 18,000 = 1,18,000, Party balance 1,18,000, Output GST Payable 18,000. Proforma PDF and project P&L also say 1,18,000; the quote-approval page prints 'GST @ 18% 18,000' beside a total of 1,10,800. Correct: one figure everywhere (the rate-wise 1,10,800 is what the tax invoice will be raised for).
- **Checked by:** running the code. Read src/utils/accounting.js getProjectRevenue (level 2 uses package_cost x package_cost_gst flat) and src/utils/helpers.js getProjectGrandTotal/getProjectGSTBreakdown (package split rate-wise from the item + logistics mix). Ran a throwaway vitest against the real code with the reviewer's project (package 1,00,000, gst 18, items 60,000 @18, transport 40,000 @0, invoice stamped on the project): getProjectGrandTotal = 1,10,800, getProjectGST = 10,800, buildClientBillingRows row = 1,10,800; buildAccountingSnapshot sales row = 1,00,000 + 18,000 = 1,18,000, 'Party: Acme' 1,18,000 Dr, Output GST Payable 18,000 Cr. Also read projectPdf.js 706/739 (proforma), Reports.jsx 860, Projects.jsx 4219 and QuoteApproval.jsx 159-161: all use flat package_cost_gst ?? 18. TaxInvoices.computeProjectsTotals uses the rate-wise breakdown, so the tax invoice is raised at 1,10,800. No guard found. 0% transport lines are explicitly supported in the code, and challan.js packageCostUpdate leaves package_cost_gst untouched for multi-rate challans, so the case is realistic.
- **Checker's correction:** The books side only differs for invoices stamped on the project (no tax_invoices document). Once a tax invoice document exists the books take its stored taxable/GST, so only the proforma PDF, quote-approval page, project P&L and bulk preview remain on the flat rate.
- **Suggested fix:** Make getProjectRevenue level 2 (and its books-digest.cjs port), the proforma PDF, Reports project P&L, the bulk preview and QuoteApproval take taxable/GST/total from getProjectGSTBreakdown(project).totals instead of package_cost x package_cost_gst.

### 38. A 0% GST inventory item is charged 18% when added to a project (`item.gst_rate || 18`), and the GST field in that form is disabled

- **Where:** `src/pages/Projects.jsx` line 1733
- **Area:** Rounding and numbers stored as text
- **Shows up in:** Project item list, quotation/proforma, Tax Invoice, GSTR-1, Output GST Payable
- **Example:** Inventory item saved with GST Rate 0. Add it to a project: qty 1 x 10,000 x 1 day. The form shows GST 18 (not editable there) and the item is saved with gst_rate 18, gst_amount 1,800, total 11,800. Correct: gst_rate 0, gst_amount 0, total 10,000. The 1,800 flows into the quote, proforma, tax invoice, GSTR-1 and Output GST.
- **Checked by:** reading the code. Traced in src/pages/Projects.jsx: lines 1733 and 3402 set gst_rate: item.gst_rate || 18 (0 becomes 18); line 3446 GST input is disabled; handleSaveAllocation (1778-1785) saves gst_rate, gst_amount = round2(amount * gst_rate/100) and total from that form value. The EditItemAllocationModal (4272-4330) has only qty, rate, days, description, so there is no place in the UI to correct the rate afterwards. Inventory.jsx 148 deliberately saves a 0 rate as 0. No server-side normalisation found. Page code cannot be imported, so not run, but the path is short and unguarded.
- **Checker's correction:** Only affects inventory items saved with GST 0 (uncommon for rental equipment, but the inventory form explicitly supports it).
- **Suggested fix:** Use `item.gst_rate != null ? item.gst_rate : 18` at both sites (same guard already used in helpers.js and Outsourcing.jsx:225).

### 39. Finance payment form keeps the previous project when the client is changed, so client B's receipt is saved against client A's project

- **Where:** `src/pages/Finance.jsx` line 401
- **Area:** Double saves and offline saves
- **Shows up in:** Projects list paid/balance per project, Commission page (fraction paid), Reports project receivables, overdue notifications, branch attribution of the receipt on the Clients dashboard
- **Example:** Record Rs 1,18,000 from client A against project A1. Without leaving the page pick client B, type 50,000, leave the project box showing 'General / On Account', Save. Saved doc: client_id=B, client_name=B, project_id=A1. Projects.jsx:204 and getProjectPaidToDate filter by project_id only, so project A1 now shows 1,68,000 paid (over-paid) and A's referral commission 'fraction paid' is inflated/capped at 100%, while B's Rs 50,000 is on no project of B. Reports.jsx:293 and NotificationBell.jsx:84 filter by client AND project, so they drop the 50,000 from both projects - three surfaces disagree. Correct: project_id should reset to general when the client changes.
- **Checked by:** reading the code. Read src/pages/Finance.jsx. The client dropdown onChange (lines 395-406) sets only entity_id and party_company_id; project_id is kept. After a save the form is reset with `setForm({ ...form, amount:'', reference:'', remarks:'' })` (lines 165, 262), so client and project both survive. The project select (435-448) lists only `projects.filter(p => p.client_id === form.entity_id)`, so a stale id matches no option and the box shows 'General / On Account' while form.project_id still holds the old project. handleClientPayment then writes `project_id: form.project_id || 'general'` (136) with no check that the project belongs to the client. No guard in firestore.rules (payments has no project/client consistency test). Consumers by project_id only: Projects.jsx:204 (paid / stage), helpers.getProjectPaidToDate:1235 (commission fraction), pdf/projectPdf.js:1229 (project report 'received'). Consumers by client AND project: Reports.jsx:293, NotificationBell.jsx:84 - they drop the row from both projects. Recording several receipts in a row without leaving the page is the normal way this form is used, so the scenario is realistic. React page, not importable, so traced not run.
- **Checker's correction:** The same stale project_id is also saved on the vendor tab (handleVendorPayment line 220). Client-level totals for B stay right (they filter by client_id); only project-level figures, commission and project reports are wrong.
- **Suggested fix:** Clear project_id (and party_company_id) whenever entity_id changes; on save verify the chosen project belongs to the chosen client, else store 'general'.

### 40. Most money forms have no in-flight guard, so a double click saves the same payment / payout / advance / drawing twice, and nothing ever flags the duplicate

- **Where:** `src/pages/Finance.jsx` line 532
- **Area:** Double saves and offline saves
- **Shows up in:** Bank / cash balance, client and vendor ledgers, ageing, Salary Expense, employee balances, books health score (stays clean)
- **Example:** Accountant double-clicks 'Receive Payment' for Rs 1,18,000 against an 1,18,000 invoice. Two payment docs are created. Ran buildAccountingSnapshot with the two rows: Bank 2,36,000 (correct 1,18,000), client account 1,18,000 credit shown as a payable, trial balance 'balanced', integrity.ok true, runBooksAudit returns no finding. Same for a vendor payment (bank understated, vendor shows as advance), a salary payout (Salary Expense doubled) and an employee advance.
- **Checked by:** reading the code. Checked each cited handler. Finance.jsx save button (531-536) has no `disabled`, and handleClientPayment / handleEmpPayout / handleVendorPayment (123-264) have no in-flight flag; they `await addDoc` and only then clear the amount, so a second click during the network wait runs with the same form. Same shape: Employees.submitAdvance (203-223, button 612), Partnership.recordDrawing (317-339, button 744), Projects.handleSaveQuickExpense (908-940), HRPayroll.handleGenerate (200-237). Expenses.handleSubmitBatch (178-242) does its duplicate query with `await getDocs` before `addDoc`, so two overlapping runs both see no duplicate. Guarded ones are as stated (Clients.savingReceipt, TaxInvoices.saving, PurchaseInvoices.loading, Outsourcing.savingInvoice). booksAudit.js 64-73 builds duplicate signatures only from ctx.entries, and Accounting.jsx:455 passes manualJournalEntries only. 'advances' is written only in Employees.jsx:207; no update/delete anywhere in src (DataPortal has no delete either). Ran buildAccountingSnapshot with two identical 1,18,000 receipts against an 1,18,000 invoice: Bank 2,36,000, client account 1,18,000 Cr, trialBalance.isBalanced true, integrity.ok true, runBooksAudit findings []. The double-click itself is UI and was traced, not run.
- **Suggested fix:** Add a saving flag checked at the top of each handler and disable the button; warn on same party + amount + date (+ reference) before saving; extend booksAudit duplicate detection to payments, payouts, vendor_payments and advances; give advances an edit/delete path.

### 41. A financial-year view starts every ledger from zero unless the previous year has been formally closed, so balances, the balance sheet, exports and chat answers labelled 'as of today' leave out everything brought forward

- **Where:** `src/utils/accounting.js` line 1020
- **Area:** Statements and exported files
- **Shows up in:** Ledger tab running balances, Trial Balance, Balance Sheet tab and PDF, ledger PDF, the per-account sheets and ageing sheets in the Excel export, and chat answers for party balance / bank balance / outstanding, from 1 April each year until the prior year is closed.
- **Example:** Invoice 1,18,000 to Acme on 10-Feb-2026, paid 20-Apr-2026; an older receipt of 5,00,000 in Dec-2025; FY 2025-26 not yet closed. Ran buildAccountingSnapshot with fyFilter '2026-27': Party: Acme = 1,18,000 Cr, shown on the balance sheet as Accounts Payable 1,18,000; Bank = 1,18,000. With fyFilter 'all': Acme = 0, Bank = 6,18,000. partyBalanceAnswer on the FY ledger returns 'You owe Acme 118000 (payable).' and the ledger PDF closes at 1,18,000 Cr. Correct: Acme nil, bank 6,18,000.
- **Checked by:** running the code. src/utils/accounting.js:1020-1031 takes opening rows only from opening_balances with row.fy === fyFilter, and every other source is filtered by inFY, so a year view has no brought-forward figures unless closeFinancialYear has written fy_rollover rows. The page defaults to the current FY (Accounting.jsx:148). Searched Accounting.jsx, booksAudit and the close checklist for any 'prior year not closed' warning: none. Ran the scenario: fyFilter '2026-27' gives Party: Acme = 1,18,000 Cr, balance sheet accountsPayable 1,18,000, Bank 1,18,000; fyFilter 'all' gives Acme 0 and Bank 6,18,000; partyBalanceAnswer on the FY ledger returns 'You owe Acme 118000 (payable).' The chat bank/cash answer (2302-2306) reads the same FY-scoped ledger and prints '(as of today)'. The code comment only documents avoiding double counting after a rollover; it does not cover the un-closed prior year, which is the normal state for months after 1 April. The WhatsApp digest is not affected (functions/whatsapp.js:216 uses fyFilter 'all').
- **Suggested fix:** When the selected FY has no rollover openings, compute a brought-forward row per balance-sheet account from all earlier-dated transactions (same rule computeFyRolloverRows uses) and show it as the first ledger line; at minimum show a warning banner and drop the '(as of today)' wording.

## Medium (163)

### Books engine (7)

**42. Partner role and the WhatsApp assistant compute the books from projects that have had their money stripped**

- Where: `src/App.jsx` line 1445
- Example: Completed unbilled project 1,00,000, one PO with a linked vendor invoice of 50,000 + 9,000, vendor paid 59,000. Admin sees revenue 1,00,000, cost 50,000, profit 50,000, receivable 1,00,000. With the stripped project (what a partner or the WhatsApp digest gets) the same code returns revenue 0, cost 0, profit 0, and the vendor as a 59,000 debtor. I ran buildAccountingSnapshot with a stripped project to confirm the figures; the loader gating was read, not run.
- Suggested fix: Include 'partner' in the project_financials loader (match canViewBooks in the rules). In whatsapp.js read project_financials and overlay it on projects before calling buildAccountingSnapshot.

**43. Year Close does not lock the year, so the rolled opening balances go stale**

- Where: `src/pages/Accounting.jsx` line 2583
- Example: Invoice 1,18,000 dated 10-Mar-2026, close FY 2025-26 (opening receivable 1,18,000 for 2026-27). Then record a receipt of 50,000 dated 30-Mar-2026; the app accepts it. FY 2026-27 view still shows the client owing 1,18,000 and no bank money; All-years view shows 68,000 owed and 50,000 in bank.
- Suggested fix: Make Year Close add the FY to locked_fys in the same batch (and Undo Close remove it), or have every write path treat a closed FY as locked. Optionally flag when a closed year's recomputed balances differ from what was rolled.

**44. Receipts awaiting review and vendor payments pending or rejected by a partner are booked as money moved**

- Where: `src/utils/accounting.js` line 859
- Example: Manager records a 50,000 cash receipt (Pending Review); a 3,00,000 vendor payment is rejected by the second partner and a 2,00,000 one is still pending. Books show Cash +50,000, Bank -5,00,000 and the vendor as a 5,00,000 debtor. Correct: none of these should be posted yet.
- Suggested fix: Skip payments whose status is 'Pending Review' and vendor payments whose partner_approval_status is 'pending' or 'rejected' (treat a missing field as approved for legacy rows).

**45. An invoice marked 'Cash' is booked as already received, so recording its payment counts the cash twice**

- Where: `src/utils/accounting.js` line 745
- Example: Tax invoice 1,18,000 with Sale Mode = Cash. Books: Cash In Hand 1,18,000, client balance 0. Client ledger and portal: 1,18,000 outstanding. The user records the 1,18,000 receipt to clear it: books now show Cash In Hand 2,36,000 and the client as a 1,18,000 creditor.
- Suggested fix: Always post the invoice to the party account and let the payment record move cash; treat sale_mode/purchase_mode as a label only, or auto-create the matching payment when the mode is Cash.

**46. Project-stamped invoice is selected by project end date but dated by invoice date, so it lands in the wrong year or in none**

- Where: `src/utils/accounting.js` line 680
- Example: Project ends 28-Mar-2026, stamped invoice dated 05-Apr-2026, 1,18,000. FY 2025-26 view includes the sale (revenue 1,00,000, GST 18,000) but the row is dated 05-Apr-2026 and tagged fy 2026-27. FY 2026-27 view has no sale at all. The output GST is therefore booked in March's year although the invoice is an April invoice.
- Suggested fix: Use the same date expression (invoice_date first) for both the FY filter and the row date.

**47. A linked purchase invoice still 'Pending' is booked at invoice value while every other screen uses the PO value**

- Where: `src/utils/accounting.js` line 69
- Example: PO 40,000 + 7,200 = 47,200. Vendor invoice entered as 50,000 + 9,000 = 59,000, status Pending. Books: purchase 50,000, input GST 9,000, payable 59,000. Project P&L, Finance vendor balance: 47,200.
- Suggested fix: Apply the same Verified/Accepted gate in getOutsourcingCost for linked PIs (fall back to PO cost while Pending), or change getEffectivePOCost to match; one rule in both.

**48. A purchase order with no vendor invoice (even a Draft PO) books input GST credit**

- Where: `src/utils/accounting.js` line 838
- Example: Ongoing project, Draft PO 40,000 + 7,200 raised, no vendor bill received. Books show Input GST Credit 7,200 (reducing net GST payable by 7,200), purchase expense 40,000 and a 47,200 payable. Input credit can be claimed only on a vendor tax invoice; correct is at most a 40,000 accrual with no GST leg, and nothing for an unissued Draft.
- Suggested fix: For PO-tier cost post only the taxable amount (as an accrual) and book input GST when a vendor/purchase invoice exists; exclude Draft POs.

### Sales invoices (6)

**49. Deleting a cancelled invoice un-links projects that have since been re-invoiced, making them billable again**

- Where: `src/pages/TaxInvoices.jsx` line 605
- Example: INV-12 is cancelled and Show A is re-invoiced as INV-13 (1,18,000). The accountant later deletes the cancelled INV-12 to tidy the list. Show A's stamp is wiped although INV-13 still lists it: the project shows 'Not Invoiced', reappears under Pending Invoices with the amber count, and can be invoiced a third time as INV-14. INV-13 and INV-14 are then both active: revenue 2,00,000 and GST 36,000 for one show (the books count each active invoice in full).
- Suggested fix: In delete, cancel and the edit 'removed projects' branch, only reset a project whose tax_invoice_id equals this invoice's id. Also exclude from the picker any project already listed on another active invoice.

**50. The 'not before last invoice date' rule blocks editing every invoice except the newest, and counts cancelled invoices**

- Where: `src/pages/TaxInvoices.jsx` line 379
- Example: Invoices dated 01-Nov and 10-Dec exist. Opening the 01-Nov invoice to correct the due date or remarks and clicking Update gives 'Invoice date cannot be before last invoice date: 10 Dec'. The only way to save is for an admin to move its date to 10-Dec or later, which shifts the invoice into a different GST month. A single invoice mistyped with a future date (say 2027-12-19) blocks all new invoices until that date, even after it is cancelled.
- Suggested fix: Apply the check only on create (or only when the date is actually changed), compare within the same FY/series, and ignore cancelled invoices.

**51. Invoice numbers: 'Auto' consumes a number on every click, duplicates are not checked, and the number's year is not tied to the invoice date**

- Where: `src/utils/accounting.js` line 302
- Example: (a) Click Auto (gets 0007/26-27), close the form, or click Auto twice: 0007 is never issued and the series has a gap (Rule 46 requires consecutive serial numbers). (b) A user types 0009/26-27 by hand while the counter is at 7; two Auto invoices later the system issues 0009/26-27 again, and two different invoices share a number in GSTR-1. (c) Click Auto with date 31-Mar-2027, then change the date to 02-Apr-2027: the invoice dated in FY 2027-28 carries a 26-27 serial.
- Suggested fix: Allocate the number inside the save (same transaction as the invoice write), reject a number that already exists on a non-deleted invoice, and re-derive or validate the FY part against the invoice date.

**52. Included reimbursables are carved into taxable value plus GST at the blended rate and spread across all slabs, including the 0% slab**

- Where: `src/pages/TaxInvoices.jsx` line 472
- Example: Project: 1,00,000 @18% + transport 20,000 @0% = 1,38,000. Reimbursable 10,000 at actuals, box ticked. Stored: final 1,48,000, taxable 1,28,695.65, GST 19,304.35 (was 18,000); the 0% slab grows from 20,000 to 21,449.28 and the 18% slab from 1,00,000 to 1,07,246.38. So 1,304.35 of the 10,000 recovered is paid away as GST and only 8,695.65 is recorded as income. Correct is one of: pure-agent recovery (no GST, tax stays 18,000, total 1,48,000) or a taxable recovery with GST on top (10,000 + 1,800, total 1,49,800) at a stated rate.
- Suggested fix: Store reimbursables as their own invoice line with an explicit treatment (non-taxable pure-agent, or taxable at a chosen rate added on top) and keep the project lines unscaled.

**53. Unregistered (B2C) clients are always invoiced CGST+SGST with no way to choose IGST; a failed org-settings read silently makes the invoice IGST; neither can be corrected later**

- Where: `src/utils/helpers.js` line 538
- Example: (a) Org in Delhi (07), unregistered client, event held in Jaipur: place of supply is Rajasthan and IGST applies; the app stores CGST 9,000 + SGST 9,000 with place_of_supply 07, and the invoice cannot be changed to IGST. (b) The settings read fails once (offline or transient error) while invoicing a Delhi B2B client: the invoice is saved as IGST 18,000 with org_gstin_at_issue '' and place of supply 07, and any later edit is rejected by the rules, so it must be cancelled and reissued.
- Suggested fix: Add an explicit place-of-supply / supply-type selector on the invoice (defaulted from GSTIN or client state), and abort the save when the organisation GSTIN cannot be read.

**54. GST-format invoice PDF always prints Received 0.00, and its Previous/Current Balance leaves out the opening balance and outstanding reimbursables**

- Where: `src/utils/pdf/taxInvoicePdf.js` line 305
- Example: Client has an opening balance of 50,000 Dr, a 10,000 reimbursable not on any invoice, and has paid this 1,18,000 invoice in full. The PDF shows Received 0.00, Balance 1,18,000.00, Previous Balance -1,18,000.00, Current Balance 0.00. The client ledger shows 60,000 outstanding. A fully paid invoice reprinted for the client still reads as wholly unpaid on its own line.
- Suggested fix: Take the balances from buildClientBillingRows/summariseClientBilling plus the opening balance, and either allocate payments to invoices or drop the per-invoice Received/Balance lines.

### Purchases and vendors (10)

**55. The same vendor bill can be booked twice: the PO keeps posting alongside a purchase invoice that is not linked to it**

- Where: `src/pages/PurchaseInvoices.jsx` line 800
- Example: PO 3,00,000 + 54,000 for vendor V. The accountant enters V's bill on the Purchases page, leaves the default type (Asset) or does not pick the PO. Books: Purchase Expense 6,00,000, Input GST 1,08,000, vendor payable 7,08,000. Correct: 3,00,000 / 54,000 / 3,54,000.
- Suggested fix: Show the PO link for any type when the vendor has open POs, warn on save when the vendor has an un-invoiced PO of similar value, and reject a duplicate vendor + invoice_ref.

**56. Vendor payments that a partner rejected, or that are still awaiting partner approval, are posted to bank and vendor balance**

- Where: `src/utils/accounting.js` line 886
- Example: Payment of 5,00,000 to vendor V recorded, partner rejects it; another 3,00,000 is pending. Books: Bank credited 8,00,000 and V debited 8,00,000. Vendor balance in Finance and the Clients vendor dashboard is reduced by 8,00,000. Correct: 0 until approved, and never for the rejected one.
- Suggested fix: Exclude vendor payments whose partner_approval_status is 'pending' or 'rejected' in one shared predicate used by accounting.js, books-digest.cjs and the vendor-balance helpers.

**57. Asset purchases are debited to Purchase Expense instead of a fixed-asset account**

- Where: `src/utils/accounting.js` line 833
- Example: Asset PI: LED panels 5,00,000 + 90,000 GST. Books: Purchase Expense (cost of goods sold) 5,00,000 in the month of purchase, Fixed Assets 0, no depreciation base. Correct: Dr AV Equipment 5,00,000, depreciated over its life. If the accountant also capitalises it by journal, the cost is in the books twice.
- Suggested fix: Route type 'Asset' PIs to a fixed-asset account (selectable on the PI, default AV Equipment) instead of Purchase Expense, in both accounting.js and books-digest.cjs.

**58. The amount owed to a vendor is computed on different bases in the books, Finance, the Clients dashboard and the vendor ledger**

- Where: `src/utils/helpers.js` line 1163
- Example: Vendor V: PO 3,54,000 (Ongoing project), an unlinked allocation 23,600 on another project, a standalone PI 59,000 with 'Take in Ledger' off, 1,00,000 paid. Payable shown: Accounting 3,13,000; Clients/Outsourcing 2,77,600; Finance 2,54,000; vendor ledger report 2,54,000. Separately, a PO of 3,54,000 on a Cancelled project with 1,00,000 advance paid: books show V as a 1,00,000 debtor, Finance shows 2,54,000 owed.
- Suggested fix: Make one vendor-payable helper (POs at effective cost + all active PIs not superseding a PO, one rule for project status and allocations) and use it on every surface; drive the public-ledger visibility flag separately from the balance.

**59. A linked vendor invoice is valued differently by the books and by the PO cost helper (Pending status, and a Rejected invoice hiding a Verified one)**

- Where: `src/utils/helpers.js` line 326
- Example: PO 3,54,000; vendor invoice 2,36,000 entered and still Pending. Accounting vendor payable 2,36,000; project P&L, Finance, Clients and Outsourcing show 3,54,000. Then: first invoice Rejected, re-issued invoice 2,36,000 Verified. With the rejected doc earlier in the list the helper returns 3,54,000 (source 'po'); with the order reversed it returns 2,36,000.
- Suggested fix: Agree one status rule for when an invoice supersedes its PO and use it in both places. In getEffectivePOCost prefer the PI whose id equals po.purchase_invoice_id, then any usable PI, ignoring Rejected ones.

**60. Input GST heads and ITC totals differ between the ledger, GSTR-3B, the ITC Register and the monthly GST report**

- Where: `src/utils/accounting.js` line 626
- Example: Inter-state PI 1,00,000 + IGST 18,000, paid in cash, linked to a PO. Unlinked it posts Input IGST 18,000 and credits Cash 1,18,000; linked it posts Input GST Credit 18,000 (lump) and credits the vendor 1,18,000 as unpaid. A PI raised from Outsourcing for an intra-state vendor shows CGST 9,000 + SGST 9,000 in GSTR-3B but CGST 0 / SGST 0 in the ITC Register. A standalone asset PI with 'Take in Ledger' off shows 'Eligible ITC: No' and is left out of the register's confirmed ITC while GSTR-3B claims it.
- Suggested fix: Carry supplyType and purchase_mode from the linked PI onto the PO-loop row; store supply_type and the split on every PI write path; use resolvePurchaseGst in the ITC Register and drop the include_in_ledger test for eligibility.

**61. Editing a purchase invoice resets a manually chosen place of supply to Auto, which can move the tax between IGST and CGST+SGST**

- Where: `src/pages/PurchaseInvoices.jsx` line 286
- Example: Org in Maharashtra (27). Vendor from Karnataka has no GSTIN in the master; user picks Inter-state, PI saved with IGST 18,000. Later the PI is opened only to mark it Verified. It is saved as intra: CGST 9,000 + SGST 9,000, IGST 0. If the org GSTIN is not set, it is saved as 'unknown' with all three heads 0.
- Suggested fix: Load `gst_supply` from the stored supply_type ('intra'/'inter') on edit and keep 'auto' only when nothing was stored; persist a typed or extracted vendor GSTIN on the PI.

**62. 'Edit PI' on the Outsourcing page recalculates GST from a rounded rate and overwrites other invoice fields**

- Where: `src/pages/Outsourcing.jsx` line 442
- Example: PI entered on the Purchases page from the real bill: taxable 1,00,000, GST 14,100 (70,000 at 18% + 30,000 at 5%). Opening 'Edit PI' from the PO and saving without changes stores GST 14,000; ITC and vendor payable drop by 100. A PI dated 20-Mar-2026 in a locked year can be re-dated to April from this form with no lock message.
- Suggested fix: Keep the stored gst_amount unless the user changes base or rate; update only the fields the form edits; recompute the split; check the lock on both the old and new invoice dates.

**63. Purchase invoice add/edit/delete on the Accounting page skips the FY lock, does not update the linked PO, and wipes the vendor invoice reference and type**

- Where: `src/pages/Accounting.jsx` line 2701
- Example: FY 2025-26 is locked. On Accounting, a PI dated 15-Feb-2026 can still be changed from 1,00,000 to 10,000 or deleted. An Asset PI with vendor ref 'INV/88' edited here becomes Service with a blank reference. A Verified 2,36,000 PI linked to a 3,54,000 PO is deleted here: Accounting returns to 3,54,000, while Finance, Clients and project P&L keep showing 2,36,000 from the stale stamp.
- Suggested fix: Route the Accounting page through the same save/delete logic as PurchaseInvoices.jsx (lock checks, stamp sync, preserve type and invoice_ref), or remove the duplicate form.

**64. A package-cost PO copies the whole package price onto every allocation line, multiplying outsourcing totals in project reports**

- Where: `src/pages/Outsourcing.jsx` line 677
- Example: Three allocations of 10,000 each (+18%) for one vendor; package PO 50,000 + 18% = 59,000. Project view and management report PDF 'Outsourced Resources (Vendors)' show three rows of 59,000, total 1,77,000 (true cost 59,000). The Outsourcing allocations panel and its PDF show Base 1,77,000, GST −1,41,600, Total 35,400.
- Suggested fix: Do not write package figures onto allocations; keep them on the PO and have report rows show one line per PO at its effective cost (plus unlinked allocations).

### GST returns (8)

**65. Editing a debit note silently drops its GST (the ITC reversal)**

- Where: `src/pages/Accounting.jsx` line 526
- Example: Debit note to a same-state vendor: taxable 10,000, GST 1,800 → posted Cr Input CGST 900, Cr Input SGST 900. Later the user clicks Edit to correct the reason; the GST box opens blank. Pressing Update re-saves the note with taxable 10,000 and GST 0: vendor balance, Input CGST/SGST and the GST Summary ITC reversal all lose 1,800. Correct: GST stays 1,800.
- Suggested fix: When loading a note for edit, take taxable and GST from the stored taxable_amount / gst_amount, falling back to summing legs that credit any of Input GST Credit / Input CGST / Input SGST / Input IGST. Fix the preview text to show the real accounts.

**66. Output GST in the books includes projects merely marked 'Invoiced'; GSTR-1 and the GST Summary leave them out**

- Where: `src/utils/accounting.js` line 676
- Example: An older project (billed outside the Tax Invoices screen, or imported) is Completed with invoice_status 'Invoiced', value 2,00,000 + 36,000 GST, and no tax_invoices record. Books: Sales 2,00,000, Output GST Payable 36,000, 'GST to Pay Govt' up by 36,000. GSTR-1, GST Summary and the JSON: nothing. One of the two is wrong for every such project; the liability in the ledger can never be matched to a filed return.
- Suggested fix: Treat a project without a tax invoice as unbilled (no Output GST leg), or list these rows on the GST tab as 'invoiced outside the system — no tax invoice' so they are reviewed. Add a check that output tax per return equals the period's credits to Output GST Payable from sales.

**67. Credit/debit note tax head is taken from the party's main GSTIN, not from the invoice being reversed**

- Where: `src/pages/Accounting.jsx` line 564
- Example: Org in Delhi (07). Client's main GSTIN is Delhi, but invoice SI-12 was billed to the client's Maharashtra company: IGST 18,000 on 1,00,000. A full credit note is raised for that client: it is classed intra-state, so the GST Summary shows IGST 18,000 (unchanged), CGST −9,000, SGST −9,000. Correct: IGST reduced to 0. Net total is right but the heads are wrong — IGST is overstated by 18,000 and CGST/SGST understated by 9,000 each against other sales of the month.
- Suggested fix: Make the original invoice a picker; copy supply_type, place of supply and bill-to GSTIN from that invoice onto the note. Only fall back to the party GSTIN when no invoice is linked, and show the resulting head on the form.

**68. HSN summary is recomputed from live project data, not from the invoices, and the JSON HSN table carries no tax**

- Where: `src/pages/Accounting.jsx` line 934
- Example: Project value 1,00,000 + 18,000 = 1,18,000; invoice issued with agreed final amount 1,00,000 → invoice taxable 84,745.76, GST 15,254.24 (this is what GSTR-1 B2B shows). HSN summary shows SAC 998599: taxable 1,00,000, GST 18,000. In the GSTR-1 JSON the HSN table shows txval 1,00,000 with zero tax, plus a zero-value row for SAC 998431 that exists only because an asset was purchased. Correct: HSN table totals equal the invoice totals (84,745.76 / 15,254.24), outward supplies only, UQC 'NA' for services.
- Suggested fix: Store an HSN/rate-wise breakup on the invoice at issue (already scaled, as gst_breakup is) and build the HSN summary from it. In the JSON emit only rows with outward value, fill iamt/camt/samt, and use UQC 'NA' for SAC codes.

**69. GSTR-3B JSON reports all taxable purchases as exempt/nil inward supplies, and 0% sales as taxable outward supplies**

- Where: `src/utils/accountingExports.js` line 274
- Example: December: taxable purchases 1,50,000 with ITC claimed, and one transport-only invoice of 50,000 at 0%. The JSON declares 1,50,000 of exempt/nil inward supplies in Table 5 (while also claiming ITC on them in Table 4) and shows the 50,000 nil-rated sale in Table 3.1(a) instead of 3.1(c). Correct: Table 5 = 0, 3.1(c) = 50,000, 3.1(a) excludes it.
- Suggested fix: Fill Table 5 only from purchases with zero GST (exempt / nil / composition); split outward taxable value by rate so 0% lines go to osup_nil_exmp.

**70. The Reports page computes GST figures by different rules from the Accounting GST tab**

- Where: `src/pages/Reports.jsx` line 932
- Example: A laptop bought on a standalone purchase invoice, 50,000 + 9,000 GST, 'Take in Ledger' unticked: Accounting GST Summary ITC = 9,000; Reports > GST Report input GST = 0; Reports > ITC Register lists it as Eligible ITC 'No' and leaves it out of 'Confirmed'. A PO of 1,00,000 + 18,000 with no bill: Accounting ITC 0; Reports GST Report 18,000. Net GST liability for the same month therefore differs between the two screens.
- Suggested fix: Move the GSTR-1 / GSTR-2 row builders out of Accounting.jsx into one shared util and have the Reports page call it; drop include_in_ledger as an ITC flag (add a real itc_eligible field if needed).

**71. Overview 'GST Paid' card reads only the old 'Input GST Credit' account and misses Input CGST / SGST / IGST**

- Where: `src/pages/Accounting.jsx` line 3147
- Example: Sales GST collected 36,000. One purchase invoice entered on the Purchase Invoices page (same-state vendor) with GST 18,000 → Input CGST 9,000, Input SGST 9,000. Cards show: GST Collected 36,000, GST Paid 0, GST to Pay Govt 18,000 with the caption 'Collected − Paid'. Correct GST Paid: 18,000. A debit note against a PO-based purchase can also leave 'Input GST Credit' untouched while Input CGST/SGST go negative.
- Suggested fix: Use `snapshot.balanceSheet.assets.inputGstCredit` (all input heads) for the card, and the gross output figure for 'GST Collected'.

**72. A tax invoice can be cancelled in a locked financial year, changing that year's GSTR-1 and books**

- Where: `src/pages/TaxInvoices.jsx` line 625
- Example: FY 2025-26 is locked after filing. An admin cancels invoice SI-0042 dated 15-Feb-2026 (taxable 1,00,000, GST 18,000). It disappears from the 2025-26 sales book, Output GST Payable and GSTR-1 for that locked year, and its projects are released for re-invoicing in the current year — with no credit note. Correct: blocked, with a credit note in the open period instead.
- Suggested fix: Add the same assertFYNotLocked check to handleCancel and extend the rules' FY lock to tax_invoices (compare the invoice_date's FY with locked_fys).

### Client and vendor balances (7)

**73. Cash-mode tax invoices are treated as settled in the books but as fully unpaid on the client ledger, portal and reminders**

- Where: `src/utils/accounting.js` line 745
- Example: Invoice 59,000 with Sale Mode = Cash, no receipt entered. Books: party balance 0, Cash In Hand +59,000. Ledger/portal: 59,000 outstanding, and a reminder goes out. If the accountant then records the 59,000 cash receipt to clear the ledger, the books show Cash In Hand 1,18,000 and the client at 59,000 Cr (a false advance). Both runs confirmed with buildAccountingSnapshot and buildClientBillingRows.
- Suggested fix: Pick one rule. Either always debit the party in the books and require a receipt entry, or have a Cash invoice auto-create its receipt and have client billing treat it as settled.

**74. Clients dashboard, client list, client report PDF and Reports 'Client Ledger' compute dues differently from the ledger and portal**

- Where: `src/pages/Clients.jsx` line 105
- Example: (a) Project total 1,18,000, invoice agreed at final_amount 1,10,000, client pays 1,10,000: ledger 0, dashboard 'Outstanding 8,000', Reports ledger balance 8,000. (b) Invoice 1,18,000, client pays 1,16,000 and TDS 2,000 is posted: ledger 0, dashboard 2,000 due. (c) Opening balance 5,00,000 Dr, new invoice 1,18,000, client pays 5,00,000: ledger 1,18,000 due, dashboard 'Fully settled'.
- Suggested fix: Feed these screens from buildClientBillingRows / summariseClientBilling plus the journal and opening-balance fold, as the portal does.

**75. What a vendor is owed is computed four different ways (Finance, dashboard/portal, public ledger, books)**

- Where: `src/pages/Finance.jsx` line 277
- Example: Vendor with PO 3,54,000; a Pending linked purchase invoice of 2,36,000; a standalone purchase invoice of 59,000 (flag left unticked); and a 59,000 allocation with no PO. Finance 'Outstanding (We Owe)' 3,54,000; dashboard and portal 4,13,000; public ledger 3,54,000; books 2,95,000. Helpers and books run for real; the Finance and public-ledger sums were copied from the page code.
- Suggested fix: One shared vendor-billed helper with a single precedence rule (invoice over PO, standalone invoices included, allocations excluded or shown as estimate), used by all five places.

**76. Public ledger does not tie to the books' party balance: unbilled work, standalone reimbursables and mixed-rate packages differ**

- Where: `src/utils/accounting.js` line 805
- Example: Same client, books party balance vs public ledger: unbilled project 1,00,000 + 18% shows 1,00,000 vs 1,18,000. Stamped invoice 1,18,000 plus an 8,000 reimbursable shows 1,18,000 vs 1,26,000; after the client pays 1,26,000 the books leave the client 8,000 in credit. Stamped package of 90,000 with items at 18%/5% and travel at 0% shows 1,06,200 vs 1,01,531.25.
- Suggested fix: Decide the receivable rule once (the unbilled ex-GST rule in the books is documented, so the ledger could show GST on unbilled work separately), post a receivable for reimbursables in the books, and make getProjectRevenue use the same rate-wise package split as getProjectGrandTotal.

**77. Assistant 'ledger' and 'outstanding' answers count cancelled invoices**

- Where: `src/utils/assistant/executor.js` line 257
- Example: Invoice A/1 for 1,18,000 is cancelled and reissued as A/2 for 1,18,000. Assistant: 'Invoiced ₹2,36,000 · Outstanding ₹2,36,000' and the receivables list shows 2,36,000. The ledger shows 1,18,000.
- Suggested fix: Filter with isActiveTaxInvoice, or build these answers from buildClientBillingRows.

**78. Vendor payments cannot be linked to the right project, so Outsourcing shows Paid 0 and the full amount as Balance Payable**

- Where: `src/pages/Finance.jsx` line 445
- Example: Project with a 1,18,000 PO to SoundCo; SoundCo is paid 1,18,000 from Finance (saved with project_id 'general' because no project can be chosen). Outsourcing for that project shows Paid 0, Balance Payable 1,18,000. Correct: Paid 1,18,000, Balance 0.
- Suggested fix: On the vendor tab list projects that have a PO or allocation for that vendor.

**79. Financial-year lock does not stop receipts entered from the Clients page or the assistant, nor a change to a client's opening balance**

- Where: `src/pages/Clients.jsx` line 305
- Example: FY 2025-26 is locked. A manager uses Clients > Record Receipt dated 2026-03-20 for 50,000: it saves, and the locked year's cash, the client's balance and the books change. Finance would have refused the same entry.
- Suggested fix: Apply the lock in firestore.rules for payments, vendor_payments and opening_balances by date, and add the same check to the two client-side paths.

### Journals and year-end closing (6)

**80. Year Close moves the wrong profit to Retained Earnings when any income/expense head has a balance on the 'wrong' side**

- Where: `src/pages/Accounting.jsx` line 2508
- Example: Sales 1,00,000; 'Round Off' (an Income head) ends the year Dr 500; a bad-debt recovery leaves 'Bad Debts Expense' Cr 20,000. True profit 1,19,500. Ran it: reported netProfit 1,00,000, closing transfers 1,00,000, rollover rows are Bank 1,19,500 Dr and Retained Earnings 1,00,000 Cr, and 19,500 is absorbed by Opening Balance Equity next year.
- Suggested fix: For the close, transfer the signed net of all Income/Expense ledger balances (plRowsNet), not the clamped presentation figure; or block the close while plExceptions.total is not zero.

**81. A credit or debit note that has been reversed is still counted in the GST return figures**

- Where: `src/pages/Accounting.jsx` line 851
- Example: Credit note for 10,000 + 1,800 GST is issued in May and reversed from All Entries in June (the only route for a non-admin). Ledger: Output GST Payable is back to the full amount. GST tab: the note still appears in CDNR and GSTR-3B output tax is reduced by 1,800. The return working understates tax payable by 1,800 versus the books.
- Suggested fix: Exclude entries with reversed/reversed_by from gstNotes and the TDS list (or carry the note metadata onto the reversal and net it), and block edit of a reversed note.

**82. FY lock is not checked on several write paths (list)**

- Where: `src/pages/Accounting.jsx` line 2701
- Example: FY 2025-26 is locked. From Accounts > Purchases the accountant opens a March-2026 bill, changes 50,000 to 40,000 and saves: accepted, the locked year's purchases and vendor balance change, and the vendor's bill number on that record is blanked. Or: Opening Balances tab, pick FY 2025-26, Party X Dr 50,000, Save: accepted.
- Suggested fix: Add assertFYNotLocked (old and new date) to each listed path; remove or route the Accounts-tab purchase editor through the Purchase Invoices save; extend the rules lock to the dated finance collections using the date, not a client-supplied fy.

**83. Undo Close leaves the partners' profit-share voucher behind, can be re-closed on the old signatures, and ignores later closed years**

- Where: `src/pages/Accounting.jsx` line 2833
- Example: Partnership, profit 10,00,000 split 60/40. Close: capital A +6,00,000, B +4,00,000. Admin clicks Undo Close, corrects one entry, closes again without any new partner signature. The old AP-2025-26 voucher is still in the books and a second one is posted: in the 2025-26 and 'all' views capital A shows +12,00,000 and B +8,00,000, Retained Earnings Dr 20,00,000. Separately: undoing 2025-26 while 2026-27 is closed deletes 2026-27's opening balances but leaves 2027-28's opening balances built on them.
- Suggested fix: In undo, also delete source==='fy_appropriation' entries for that fy and the fy_close pending action; refuse undo while the next FY is closed.

**84. Year Close can be run on a year that has not ended, out of order, or with blockers showing**

- Where: `src/pages/Accounting.jsx` line 4741
- Example: On 19-Dec-2026 the Year selector is on 2026-27 (default). Clicking 'Close FY And Rollover' closes the running year with a voucher dated 31-Mar-2027 and writes 2027-28 opening balances from nine months of data; manual journals for the rest of the year are then refused while invoices and payments continue. Or: closing 2026-27 before 2025-26 rolls only 2026-27 movements, and closing 2025-26 later does not rebuild 2027-28's openings.
- Suggested fix: Refuse the close when today <= the FY end date, when the prior FY has data but is not closed, or when the checklist has a blocker; add a typed confirmation.

**85. Accountant clearing a client's opening balance does not remove it from the books**

- Where: `src/pages/Clients.jsx` line 551
- Example: Client Acme was set up with opening balance Dr 75,000 by mistake. The accountant edits the client, clears the amount and saves; the form shows no opening balance and no error. The ledger, Balance Sheet and ageing still show Acme owing 75,000 because clientob_<id> was never deleted. Only an admin repeating the same edit removes it.
- Suggested fix: Either allow admin/accountant to delete opening_balances docs whose source is 'client_initial', or write amount 0 / a cancelled flag instead of deleting, and surface the failure to the user.

### Expenses, advances and payroll (10)

**86. Hours worked before an employee's first rate-history entry are paid at the CURRENT (latest) rate**

- Where: `src/utils/helpers.js` line 465
- Example: Employee has hourlyRate 100 and no history (created before rate history existed, or created without a rate). On 1 Dec the owner uses Promote: 150 from 2026-12-01. Saved state: hourlyRate 150, history [{2026-12-01: 150}]. November payroll is generated on 5 Dec: 160 h are priced at 150 = Rs 24,000 instead of 100 = Rs 16,000 (Rs 8,000 overpaid). Ran it: getHourlyRateForDate(emp, '2026-11-15') returned 150. Second case also ran: history [10 Nov-30 Nov: 100, 1 Dec: 150] gives 150 for 5 Nov and 100 for 15 Nov.
- Suggested fix: When the first history entry is added, also write a baseline entry holding the previous hourlyRate (effective from the joining date). In getHourlyRateForDate, for a date before the first entry use the earliest entry's rate, not employee.hourlyRate.

**87. A Finalized payroll can be recalculated and set back to Draft by Generate or Generate All**

- Where: `src/pages/HRPayroll.jsx` line 240
- Example: November payroll is finalised for 12 employees and salaries are paid from it. In December someone opens November and presses Generate All (or the clock icon on one row). Every finalised record is overwritten with today's recomputation (late-edited time logs, new penalties, a new hourly rate) and its status goes back to Draft. Example: finalised net pay Rs 16,000 becomes Draft Rs 24,000 after a rate change; the figure that was actually paid is gone.
- Suggested fix: Skip Finalized rows in both handlers (and hide the Generate button for them); add an explicit, logged 'Reopen' action if a finalised month must be changed.

**88. Employee balance is computed four different ways; three screens count salary as money against expense claims**

- Where: `src/pages/Finance.jsx` line 267
- Example: Rahul has Approved claims Rs 5,000, a Pending claim Rs 1,200, no advance, and was paid salary Rs 30,000. Books and Expense Master (ran both): Rs 5,000 payable to Rahul. Expenses > Ledger (his own view): 'Due to Company: Rs 25,000'. Employee Dashboard (opened by clicking his row in Expense Master): 'Employee owes company Rs 25,000'. Finance > Employee payout form: 'Current Balance Rs 23,800 (Employee has Advance)'. The accountant sees an advance where the firm actually owes him Rs 5,000, so the claim is not reimbursed.
- Suggested fix: Use one shared helper (buildExpenseMaster / isEmployeeAccountPayout) in all three places: payments = advances + reimbursement/advance payouts, claims = Approved only; show salary separately.

**89. Salary reaches the books only when a payout is recorded: wrong year at year-end, and an advance netted from salary is never cleared**

- Where: `src/utils/accounting.js` line 951
- Example: Advance Rs 10,000 on 10 Mar 2026. March payroll is finalised at Rs 30,000 and paid on 5 Apr net of the advance: salary payout Rs 20,000. Ran it: FY 2025-26 Salary Expense = 0 (March salary sits in FY 2026-27, no Salary Payable at 31 March); total Salary Expense = 20,000 instead of 30,000; 'Employee: Rahul' stays Dr 10,000 for ever as an asset. Payroll says net pay 30,000, the ledger says 20,000. Separately, the same month's salary can be entered twice in Finance with no warning.
- Suggested fix: On Finalize post Dr Salary Expense / Cr Salary Payable dated the payroll month-end; let the salary payout clear Salary Payable; add an editable 'advance recovery' deduction on payroll that credits the employee account; mark a payroll as paid and warn on a second salary payout for the same month.

**90. 'Approve Selected' skips the FY-lock check (and the other approval checks) that single Approve applies**

- Where: `src/pages/Expenses.jsx` line 293
- Example: FY 2025-26 is closed and locked. A Pending claim of Rs 4,500 dated 28 Mar 2026 is ticked in Approvals and approved with 'Approve Selected'. It posts Dr Expense:Travel 4,500 / Cr Employee in the locked year: the closed year's profit drops by 4,500 after closing, and the rolled-forward opening balances no longer include that payable, so when it is reimbursed in 2026-27 the FY view shows the employee with a Rs 4,500 advance. (In a partnership firm the rules still stop self-approval and above-threshold items, but then the whole batch fails part-way with no message.)
- Suggested fix: Run the same per-expense checks in handleBulkApprove (skip and list the blocked ones), and add the locked-FY condition for expenses on the server side.

**91. Partner role loads only its own expense claims, so its books and Expense Master leave out all staff expenses**

- Where: `src/App.jsx` line 1508
- Example: Staff have Rs 2,00,000 of Approved claims this year. The owner's Accounting P&L shows them as expense and as employee payables. A partner opening the same Accounting page gets a snapshot built without those rows: profit is Rs 2,00,000 higher and no employee payable appears. In Expenses > Expense Master the partner sees every employee's advances and reimbursements but Approved = 0, so each employee looks like he is 'holding' the full amount paid.
- Suggested fix: Include 'partner' in expensesViewer (and in the project_financials / clients / commission see-all gates) so every books viewer computes from the same data.

**92. Commission treats client-recoverable reimbursables as a cost with no matching income (and twice if also claimed by an employee)**

- Where: `src/utils/helpers.js` line 1209
- Example: Package Rs 1,00,000 + 18% GST, fully paid, rate 10%. No reimbursables: commission Rs 10,000. Add Rs 20,000 of hotel/travel that the client repays in full: commission falls to Rs 8,000. If the crew member also claimed that Rs 20,000 as a project expense: Rs 6,000. All three figures were produced by a run of getProjectCommission.
- Suggested fix: Exclude reimbursable_expenses from commission direct costs (or add the recovered amount to revenue), and do not count an employee claim that is the same spend as a reimbursable.

**93. Commission 'fraction paid' ignores on-account receipts and never reaches 100% when the client deducts TDS**

- Where: `src/utils/helpers.js` line 1235
- Example: Project Rs 1,18,000, rate 10%, full commission Rs 10,000. (a) Client pays Rs 1,18,000 without a project being picked (saved as 'general'): commission stays Rs 0 although the client is fully paid. (b) Client pays Rs 1,16,000 after 2% TDS and the invoice is settled: fraction 0.983, commission Rs 9,830.51, Rs 169.49 never accrues. (c) One receipt for a 3-project group invoice tagged to one project: that project caps at 100%, the other two stay at 0%. (a) and (b) ran.
- Suggested fix: Derive 'paid' from the client's settled invoices/allocation (including TDS credited and on-account receipts applied oldest-first), count only Approved receipts, and split a group-invoice receipt across its projects.

**94. Advances are saved without a payment mode, so every cash advance is credited to Bank; no FY-lock check and no way to correct one**

- Where: `src/pages/Employees.jsx` line 207
- Example: Rs 5,000 cash is handed to a crew member for site expenses and recorded via Employees > Advance. Books: Dr Employee / Cr Bank 5,000 (ran it: Bank -5,000, Cash In Hand untouched). The bank ledger is Rs 5,000 lower than the bank statement and cash in hand Rs 5,000 too high, for every cash advance. A back-dated advance (say 20 Mar 2026) can also be saved after FY 2025-26 is locked, and a mistyped amount cannot be corrected from the app.
- Suggested fix: Add a Cash/Bank mode to the advance form and store it; call assertFYNotLocked(advanceForm.date, lockedFYs); allow edit/delete with the same lock rule.

**95. Leave balance is lifetime on the Leaves/Portal screens but per calendar year in payroll**

- Where: `src/utils/helpers.js` line 1043
- Example: Employee took 12 Casual days in 2025 and applies for 2 Casual days in Feb 2026. Portal and HR Leaves show Casual balance 0 and the preview says 2 days Loss of Pay (2 x 8 h x rate deducted). February payroll credits both days as paid leave. Ran it: balance 0, split {paid 0, lwp 2}, payroll paid days 2. From the second year on, the balance screens show 0 for ever.
- Suggested fix: Give calculateLeaveBalance the same leave-year window as paidLeaveDaysInMonth (one shared helper), and decide whether the leave year is the calendar year or April-March.

### TDS, compliance and depreciation (10)

**96. Chat: a client receipt "less 10% TDS" (or with no TDS figure) books the whole receipt as TDS Receivable and no bank receipt**

- Where: `src/utils/aiAccountant/nlu.js` line 1075
- Example: Type "received 90000 from Zenith Corp by bank less 10% TDS" (also "Zenith Corp paid us 90000 after deducting TDS"). Proposed entry: Dr TDS Receivable 90,000 / Cr Party: Zenith Corp 90,000, with no Bank leg. Correct: Dr Bank 90,000 + Dr TDS Receivable 10,000 / Cr Party 1,00,000. A third phrasing, "received 90000 ... TDS 10% deducted", books TDS Receivable of Rs 10 (the rate read as rupees, gross 90,010).
- Suggested fix: In the `tds` case, when the text has an inflow cue and no explicit TDS rupee figure: if a percentage is present compute tds = net * r / (100 - r) (or ask which figure is gross); otherwise return a clarify question. Never fall through to the single-figure branch when an inflow cue is present.

**97. Year-end depreciation silently skips every fixed-asset account that is not one of 8 hard-coded names**

- Where: `src/utils/aiAccountant/depreciation.js` line 103
- Example: Chart of accounts has 'Sound Equipment' (Rs 10,00,000) and 'LED Wall Panels' (Rs 25,00,000), both subType Fixed Asset, plus 'AV Equipment' Rs 1,00,000. Balance sheet shows Fixed Assets 36,00,000. The Year Close proposal lists only AV Equipment: Rs 15,000. The other Rs 35,00,000 gets no depreciation (about Rs 5,25,000 at 15%) and nothing on screen says it was left out.
- Suggested fix: Pass chartOfAccounts into proposeDepreciation and treat an account as a fixed asset when its COA subType is 'Fixed Asset' OR the default-name lookup says so (the same rule classifyBsRow uses). List accounts that are fixed assets but matched no rate rule as 'no rate - set manually' instead of dropping them.

**98. A reversed depreciation voucher still counts as "already provided" and still reduces next year's base; one small chat entry blocks the whole schedule**

- Where: `src/utils/aiAccountant/depreciation.js` line 74
- Example: Post depreciation for FY 2026-27 of Rs 1,50,000 on AV Equipment (cost 10,00,000), then reverse it (the only correction route for non-admins). The ledger shows Depreciation Expense 0 and Accumulated Depreciation 0, but Year Close shows "Depreciation for FY 2026-27 already provided - Rs 1,50,000 (JV-0042)" and offers no proposal. Next year the base is 8,50,000 instead of 10,00,000 (proposal 1,27,500 vs 1,50,000). Separately, typing "depreciation 20000 on vehicles" in chat in June makes the year-end proposer return nothing for Rs 60,00,000 of other assets ("already provided - Rs 20,000").
- Suggested fix: Skip entries with reversed/reversed_by and is_reversal vouchers in collectPriorDepreciation. Make the same-FY guard per account (already-provided accounts excluded, the rest still proposed), or net the proposal against what the FY already carries.

**99. Chat: "deposited TDS 5000 by bank" is booked as a cash-to-bank deposit, not a TDS payment**

- Where: `src/utils/aiAccountant/nlu.js` line 84
- Example: "deposited TDS 5000 by bank" gives Dr Bank 5,000 / Cr Cash 5,000. Correct: Dr TDS Payable 5,000 / Cr Bank 5,000. Bank is overstated by 10,000 against the statement, cash understated by 5,000, and TDS Payable still shows 5,000 due. ("paid TDS 5000 to government by bank" and "TDS challan 5000 paid by bank" route correctly.)
- Suggested fix: When the text contains \btds\b (or gst) together with deposit/deposited/challan, force tds_payment (gst_payment) ahead of bank_deposit, the same way the client-TDS override is forced.

**100. TDS thresholds and rates are the FY 2024-25 table, applied to FY 2026-27 entries; several are wrong today**

- Where: `src/utils/aiAccountant/compliance.js` line 44
- Example: FY 2026-27: professional fee Rs 35,000 gives a warning "TDS u/s 194J applies @ 10%" (none due, limit 50,000). One month's venue or equipment rent of Rs 60,000 gives no warning (TDS is due, over 50,000 in a month). Office rent 45,000 a month warns from the 6th month "@10%" (none due). Commission 18,000 warns "@5%" (limit 20,000, rate 2%). Interest 12,000 to a private lender gives no warning (TDS due above 10,000). The TDS Tracker header and dropdown still say "194H - Commission (5%)" and "194I - Rent (10%)".
- Suggested fix: Key the table by FY (effective-from dates), add the per-month 194I test and the 2% equipment rate, set 194H to 2%, use 10,000 for 194A, switch `>=` to `>`, and have a CA confirm the section numbering for payments from 1 April 2026.

**101. TDS calendar and monthly deposit summary keep showing TDS that was reversed or already deposited**

- Where: `src/utils/aiAccountant/closeChecklist.js` line 33
- Example: November: a TDS entry of 7,000 is posted and reversed (wrong party), a correct one of 2,000 is posted, and the 2,000 is deposited on 5 December. TDS Payable ledger balance is 0, and the checklist item says "No TDS pending deposit". On 19 December the calendar on the same screen shows a red "Deposit TDS for 2026-11 (Rs 9,000) - due 2026-12-07", and the TDS Tracker summary lists 9,000 for November.
- Suggested fix: Exclude entries with reversed/is_reversal (and status cancelled), and net each month's Dr TDS Payable legs (deposits applied oldest month first) before showing an amount or the overdue flag.

**102. TDS Tracker entry posts the party by name only; without a party_accounts record it lands in a second ledger row and never reduces the party's balance (not proven)**

- Where: `src/pages/Accounting.jsx` line 670
- Example: Legacy client Zenith Corp (no party_accounts doc): invoice 1,18,000, receipt 1,08,000, TDS Tracker entry "deducted by client" 10,000. Ledger shows two rows both named "Party: Zenith Corp": +10,000 and -10,000. Balance sheet shows Money Owed by Clients 10,000 AND Vendor Bills Pending 10,000 (both should be 0), ageing lists the client as both debtor and creditor, and the client statement still shows 10,000 due. With a party_accounts doc present the same data nets to 0.
- Suggested fix: Have the party picker carry the ledger row's accountId and store it on the TDS leg (extend the manual-journal branch of buildAccountingSnapshot to pass debitAccountId/creditAccountId through), or fall back to matching `Party: <name>` against the clients list when no party_accounts doc exists.

**103. Books audit gives 100/A and "Ready to close" on visibly broken books, and permanently marks every closed year as a warning**

- Where: `src/utils/aiAccountant/booksAudit.js` line 45
- Example: Books with: Sales Revenue in debit 50,000 (dropped from the P&L into Other equity), TDS Payable in debit 20,000 (deposit booked, deduction never booked), "HDFC Bank A/c" overdrawn 3,00,000, accumulated depreciation 90,000 against an asset of 50,000, and a Bank-to-Bank self-posting. snapshot.integrity.ok is false (2 checks fail), yet runBooksAudit returns score 100, grade A, "Books look clean - no issues found", and the close checklist is ready with every item OK. Conversely, after closing FY 2025-26 with 200 ordinary vouchers the audit shows "200 entries are dated in a closed financial year" (score 88, grade B) forever.
- Suggested fix: Feed snapshot.integrity failures, plExceptions, unclassifiedDifference, wrong-side TDS/GST/accumulated-depreciation balances and any negative cashAndBank-classified row into findings. For closed years compare created_at with the closing's closed_at (and skip source fy_closing / fy_appropriation) instead of flagging by FY alone.

**104. Depreciation proposed while the previous year is still open uses only this year's additions, minus last year's depreciation**

- Where: `src/utils/aiAccountant/depreciation.js` line 104
- Example: FY 2025-26: AV Equipment bought for 10,00,000, depreciation 1,50,000 posted. FY 2025-26 not yet closed (normal until the audit is done). FY 2026-27: 2,00,000 more equipment bought. Year Close for 2026-27 proposes base 50,000 and depreciation 7,500. Correct: (10,00,000 - 1,50,000 + 2,00,000) x 15% = 1,57,500.
- Suggested fix: Build the depreciation base from an all-years ledger cut off at the FY end date (not the FY-filtered snapshot), or refuse to propose and say why when the previous FY has no closing/rollover.

**105. Ageing in a single-year view restarts every carried-forward balance at 1 April (plus credit terms), so old dues look current**

- Where: `src/pages/Accounting.jsx` line 419
- Example: Invoice SI-0001 dated 10 Apr 2025, Rs 1,18,000, unpaid, client on Net 45, FY 2025-26 closed. On 30 June 2026 the default (FY 2026-27) Ageing tab shows it in the 31-60 day bucket (45 days past a made-up due date of 16 May 2026) and the books-audit "90+ days overdue" warning stays silent until mid-August. Switching the filter to All shows it correctly as 400+ days overdue. If FY 2025-26 is not yet closed, the FY view drops the old invoice altogether and a receipt against it in April shows the client as a payable of 1,18,000 (ran this: AR 0, AP 1,18,000).
- Suggested fix: Always compute ageing from an all-years snapshot (it is an as-on-today report, not a period report), or carry the original document dates through the rollover instead of one 1 April line.

### Bank reconciliation and assistant entries (12)

**106. Statement import treats withdrawals as deposits when the Type column says 'Debit' or 'D'**

- Where: `src/utils/aiAccountant/reconcile.js` line 525
- Example: CSV with columns Date, Description, Amount, Type. Row '01/12/2026, RENT PAID, 25000.00, Debit' is imported as 25,000 credit (Money In). Row 'ATM, 2000, D' is also credit. Only 'DR' is read as debit. The row can then only match receipt vouchers, and 'Book entry' builds Dr Bank / Cr contra for what was really a payment. Correct: 25,000 debit (Money Out).
- Suggested fix: Match the type cell on whole words: /^(cr|c|credit|deposit)/ for credit and /^(dr|d|debit|withdrawal|wd)/ for debit, and skip the row with a warning (instead of guessing 'credit') when a Type column exists but its value is not recognised.

**107. Chat TDS sentences produce absurd or wrong tax amounts ('1,00,000 less TDS 2000' becomes Rs 1,000 crore; 'TDS 2%' becomes Rs 2)**

- Where: `src/utils/aiAccountant/extract.js` line 103
- Example: (a) 'paid vendor 1,00,000 less 2% TDS 2000' (the example in the function's own comment) -> gross 10,000,000,000, net 9,999,998,000. 'salary 50000 less TDS 5000' -> Dr Salary Expense / Cr Cash 4,999,995,000 and canPost = true, no warnings. Correct: net 98,000 and 45,000. (b) 'paid Ram Traders 50000 TDS 2%' -> Cr TDS Payable Rs 2, Cr Cash 49,998. Correct: TDS 1,000, net 49,000. 'Acme paid us 90000 after deducting TDS 10%' -> TDS Receivable Rs 10.
- Suggested fix: Require a word boundary after the unit in the number scan (`(?:lakh|lac|l|crore|cr|k)\b`), treat a number followed by % as a rate and compute TDS = gross x rate, and add a validator error when one line exceeds a sane ceiling or when TDS is under 0.1% of gross.

**108. Chat amount reader picks up FY labels, dates, phone numbers and '50 k' instead of the real amount**

- Where: `src/utils/aiAccountant/amount.js` line 67
- Example: Typed -> amount posted (all pass validation with no warning): 'paid 50000 rent for FY 2026-27' -> Rent Expense 1,999. 'received 25000 from Acme against invoice 2026-27/0045' -> 1,999. 'paid 5000 to Acme on 2026-12-01' -> 2,013. 'paid 5000 to Acme on 15.12.2026' -> 15.12. 'paid 50 k to Acme' -> 50. 'paid Ram 5000 mobile 98765-43210' -> 55,555. 'paid Ram for 12 days work 5000' -> 12. 'bought 20 l diesel for 1900' -> 20,00,000. Correct amounts: 50,000 / 25,000 / 5,000 / 5,000 / 50,000 / 5,000 / 5,000 / 1,900.
- Suggested fix: Strip recognised dates, FY labels (20xx-yy), voucher/invoice numbers and phone numbers from the text before amount extraction; only treat '+'/'-' as arithmetic when surrounded by spaces; allow optional space before k; prefer the number adjacent to a money cue (Rs, paid, received) over the first decimal; show a 'which amount?' clarify when more than one candidate remains.

**109. Chat invoices and purchases always carve 18% GST out of the amount, even for 'plus GST' or when GST is not mentioned**

- Where: `src/utils/aiAccountant/nlu.js` line 933
- Example: 'raised invoice to Acme for 100000 plus 18% gst' -> Sales Revenue 84,745.76 + Output CGST 7,627.12 + SGST 7,627.12 (party debited 1,00,000). Correct: revenue 1,00,000, GST 18,000, party 1,18,000. 'bought cables from Ram Traders 5000' (no GST mentioned, vendor may be unregistered) -> Purchase 4,237.29 + Input CGST 381.36 + Input SGST 381.35, i.e. Rs 762.71 of input credit with no tax invoice. 'invoice to Acme 50000' -> output GST 7,627.12 invented. These sales are also only journal vouchers, not tax invoices, so they are in the GST ledger but not in the invoice register.
- Suggested fix: Apply GST only when the message mentions GST or a rate; treat 'plus/extra/+ GST' as exclusive (gst = amount x rate, party = amount + gst); otherwise book the plain amount with an info note. Keep the rule engine and the LLM prompt on the same rule.

**110. Statement dates are misread for Excel date cells and date-time cells: day and month swap, or an impossible date is accepted and can be posted**

- Where: `src/utils/aiAccountant/reconcile.js` line 486
- Example: XLSX with real date cells 5 Apr 2026 and 25 Apr 2026 -> rows dated 2026-05-04 (4 May) and '2026-25-04' (month 25). The second row can still be booked: audit says postable, the voucher is saved with date '2026-25-04' and stamped with today's FY. CSV cell '01/04/2026 10:30:00' (1 April) -> 2026-01-04 (4 January, previous FY); '13/04/2026 09:00:00' is silently skipped. Correct: 2026-04-05, 2026-04-25, 2026-04-01, 2026-04-13.
- Suggested fix: For XLSX read the cell's Date value and format it as YYYY-MM-DD yourself (or pass `dateNF: 'yyyy-mm-dd'`); strip a trailing time before parsing; reject day > 31 or month > 12; remove the `new Date(str)` fallback for numeric dates; make the validator check a real calendar date.

**111. A parked draft can be posted twice, and drafts are posted with no validation**

- Where: `src/pages/Accounting.jsx` line 1543
- Example: Double-click 'Post' on a Rs 25,000 draft -> two vouchers (two JV numbers) for 25,000 each. The same happens if the accountant clicks Post while the scheduled auto-post is running, or two people have Accounts open when a scheduled draft falls due. Separately: a chat preview with amount 0 or a blank account can be parked, then posted as a voucher that the ledger silently ignores. 'Post selected' on 5 drafts where 3 are awaiting approval shows 'Posted 5 draft(s)'.
- Suggested fix: Post from a draft inside one Firestore transaction that first deletes or marks the draft 'posting' (so a second attempt fails), keep a per-draft in-flight set to disable the button, run validateTransaction/canPost before posting, and make handlePostDraft return success/failure so toasts are accurate.

**112. An Accountant's parked draft is rejected by the security rules and quietly lost (single-owner firms)**

- Where: `src/pages/Accounting.jsx` line 1489
- Example: Accountant types 'paid 20000 to XYZ', clicks Park. Chat says 'Parked as draft'. Nothing appears in Parked Drafts, on this or any other device, and the entry is never posted. Correct: the draft is saved, or the user is told it was refused. Not run against the rules emulator; this is from reading the client and the rules together.
- Suggested fix: Either send approval_status 'pending' / omit it for non-admins and let handlePostDraft treat requires_approval=false as postable, or relax the create rule to allow 'approved' when requires_approval is false. Do not queue permission-denied errors as 'offline'; show the error.

**113. Match scoring compares the wrong figure: the whole voucher total instead of the bank leg, a 0.5% gap still shows 100%, and capped scores pick the wrong voucher**

- Where: `src/utils/aiAccountant/reconcile.js` line 96
- Example: (a) Chat entry 'received 90000 from Acme net of TDS 10000' posts Dr Bank 90,000 + Dr TDS Receivable 10,000. The bank row of 90,000 does not match it (voucher total 1,00,000) and is offered for 'Book entry' (a duplicate receipt), while an unrelated 1,00,000 receipt row matches it at 100%. Same for salary/vendor payments with TDS. (b) Bank row 1,00,000 vs voucher 99,600: shown '100%', Accept marks it reconciled, the Rs 400 (bank charge/TDS) is never entered. (c) Row of 3 Dec with UTR123456; voucher A dated 1 Dec (cheque not presented) and voucher B dated 3 Dec with the UTR in its narration: A wins at '100%' only because it is first in the list.
- Suggested fix: Compare the row with the net of the voucher's lines on the selected bank account in the row's direction; rank on the uncapped score and cap only for display; show inexact matches below 100% with the difference, and on accept offer to book the difference (charges/TDS/round-off).

**114. Re-uploaded statements and reversed vouchers are not filtered, so one bank line can be tied to two vouchers; rejected and combined matches are dead ends**

- Where: `src/pages/BankReconciliation.jsx` line 448
- Example: Two payments of 5,000 to a vendor on 3 and 5 Dec. Statement 1 (to 4 Dec) reconciles the 3 Dec row with JV1. Statement 2 (1-10 Dec) contains both rows again. Result: the 3 Dec row (already reconciled) takes JV2 at 100%, and the 5 Dec row is left Unmatched with a 'Book entry' button. Accepting ties one bank line to two vouchers; booking creates a third, duplicate payment. Also: a reversed voucher of the same amount wins the match while the corrected voucher and the reversal stay unmatched. A wrong auto-match that is rejected, or a 'combined' match, stays in Matches, cannot be accepted or booked, and is left out of the 'unmatched net' figure.
- Suggested fix: Drop rows whose id is already in reconcile_matches before matching (show them in a separate 'already reconciled' list); exclude reversed vouchers and their reversals; send rejected rows back to Unmatched; persist combined matches as one match record with several voucher ids; add an un-reconcile action.

**115. AI and bank-reco entries use account heads the rest of the books do not: 'Cash' vs 'Cash In Hand', and any new name becomes an Equity account**

- Where: `src/utils/aiAccountant/schema.js` line 176
- Example: Rs 1,00,000 received in cash via Payments (Dr Cash In Hand). The deposit is booked from the bank statement as Dr Bank / Cr Cash. Ledger: Bank 1,00,000, Cash In Hand still 1,00,000, Cash -1,00,000; the assistant answers 'Cash balance: -1,00,000'. Correct: one cash account at 0. Second case: in 'Book entry' the user types contra 'Office Rent' for a 25,000 payment; the account is created as Equity, P&L expenses stay 0 and Other Equity shows -25,000 ('Electricity', 'Fuel', 'Staff Welfare', 'GST Input CGST' behave the same). Correct: an expense of 25,000.
- Suggested fix: Use 'Cash In Hand' (the system account) everywhere in the AI layer and make the cash query match both names; for an unknown account ask the user for its type instead of defaulting to Equity (or default by side: debit contra on money-out = Expense); align the LLM prompt's GST names with the chart.

**116. Chat entries can be dated to the wrong day or the wrong financial year ('on 3 mics' becomes the 3rd; 'today' is UTC, not India time)**

- Where: `src/utils/aiAccountant/dates.js` line 124
- Example: On 19 Dec 2026: 'spent 5000 on 3 mics' -> dated 2026-12-03; 'spent 1200 on 30 batteries' -> dated 2026-12-30 (a future date; in February it would roll into March). Correct: 19 Dec. At 00:30 on 1 April 2026 (India time): 'paid 5000 cash to Acme' -> dated 2026-03-31, i.e. FY 2025-26, while 'paid 5000 cash to Acme today' -> 2026-04-01. Same UTC default in postParsedEntry, parked drafts, the scheduled-draft due check and the reversal date.
- Suggested fix: Only accept 'on N' when N is followed by st/nd/rd/th or a month word; reject or warn on future dates; replace every `toISOString().slice(0,10)` default with a local-date helper (the one dates.js already has).

**117. The closing-balance check compares figures that are not comparable: no as-of date, wrong row for newest-first statements, overdraft sign dropped**

- Where: `src/pages/BankReconciliation.jsx` line 604
- Example: November statement uploaded on 19 Dec with everything reconciled: December vouchers of 2,00,000 are in the book balance, so 'Difference' shows 2,00,000 and the card says the gap is 'expected while rows remain unbooked'. Newest-first export (rows 5 Dec bal 10,500; 3 Dec 10,000; 1 Dec 11,000): closing shown 11,000, opening 10,000; correct closing 10,500. Overdraft account with balance '1,24,500.00 Dr': read as +1,24,500 instead of -1,24,500.
- Suggested fix: Compute the book balance as of the statement's latest date from the dated ledger lines of the chosen bank account; take the closing balance from the row with the latest date (or detect descending order); honour Dr/Cr and brackets on the balance column; require a bank account to be chosen.

### Recurring entries (6)

**118. Server recurring scheduler skips February and drifts to the 1st-3rd for rules that start on the 29th, 30th or 31st**

- Where: `functions/index.js` line 259
- Example: Template rent rule, monthly, start 2025-04-30. I extracted the server functions verbatim and ran them: runs up to 2026-03-31 are 30 Apr ... 30 Jan, then 2026-03-02 - 11 drafts in FY 2025-26, none in February, and every later run on the 2nd. The client engine gives 12 runs (… 2026-02-28, 2026-03-28). Start 2026-01-31: server gives 31 Jan, 3 Mar, 3 Apr, 3 May…; quarterly from 2025-11-30 gives 2 Mar, 2 Jun, 2 Sep; yearly from 2028-02-29 gives 1 Mar 2029. Correct: one run every month on the last valid day (28/29 Feb), 12 per year.
- Suggested fix: Port the client's clamping addPeriods to the server and anchor each run to the rule's original day (startDate day or dayOfMonth) rather than to the previous run; add a parity test between the two engines.

**119. Scheduled template drafts keep raw {{placeholders}} and zero amounts, and can be posted as a Rs 0 voucher**

- Where: `functions/index.js` line 326
- Example: Save a posted rent draft as a template (default variable 'amount'), click Schedule, monthly. Next cron creates a draft with amount '{{amount|amount}}' and narration e.g. 'Office rent for {{month}}'. The Drafts table shows Rs NaN (string concatenation in the reduce at 3761) but Post / Post selected still work. I fed such a posted entry to buildAccountingSnapshot: journal row 'JV-0002-2026-27 Rent Expense -> Bank, amount 0', Rent Expense ledger 0, operatingExpenses 0, trial balance 'balanced'. So a numbered voucher exists, the toast says posted, and Rs 50,000 rent is missing from the P&L. The app-side half (cron copy, missing validation) is from reading the code; the books effect is what I ran. Correct: resolve built-ins against the run date, and refuse to post while an amount is unresolved or not > 0.
- Suggested fix: In processRecurringTemplates expand built-ins using the run date and store per-rule variable values captured in the Schedule modal; in handlePostDraft (and processAppDrafts) run validateTransaction and block on errors.

**120. 'Day of month' and 'Day of week' are saved and displayed but never used; runs fall on the start date's day**

- Where: `src/utils/aiAccountant/recurring.js` line 123
- Example: Monthly rule, Day of Month = 1, Start Date = 2026-03-20. The page says 'every month on day 1'. dueRuns as of 2026-06-10 returns 2026-03-20, 2026-04-20, 2026-05-20 and next run 2026-06-20. The first entry lands in March 2026 (FY 2025-26) instead of 1 April 2026 (FY 2026-27), and every later one is 19 days late. Weekly rule with Day of Week = Mon and start Thursday 2026-12-17 runs on Thursdays. The same applies to drafts from the Schedule modal's 'Day of month (1-31)' field.
- Suggested fix: Either remove the two fields, or make the engines snap each occurrence to dayOfMonth (clamped to month length) / dayOfWeek, with the first run being the first such date on or after startDate. Do it in both the client and server copies.

**121. Recurring post and the nightly scheduled-draft poster ignore a closed financial year (they check only the FY-lock list)**

- Where: `functions/index.js` line 184
- Example: FY 2025-26 is closed on the Accounting page (net profit Rs 8,00,000 transferred to Retained Earnings) but not added to the FY Locking list. A parked draft dated 2026-03-28 for Rs 40,000 expense has 'Auto-post on' set. In the browser the auto-post fails with 'Financial year 2025-26 is closed'; at 01:00 the cron posts it anyway as JV-nnnn-2025-26. The closed year's profit is now Rs 7,60,000 but the closing transfer still says Rs 8,00,000. The same gap applies to back-dated catch-up runs in postRule once the page bug above is fixed.
- Suggested fix: In processAppDrafts also read fiscal_year_closings and skip (with schedule_error 'fy_closed') when the draft's FY is closed; in RecurringEntries pass closedFYs and treat them like locked FYs.

**122. Recurring post has no duplicate guard: a failure part-way leaves the posted runs 'due' again (not proven)**

- Where: `src/pages/RecurringEntries.jsx` line 175
- Example: Rule from 2026-08-01, monthly Rs 50,000, five runs due on 2026-12-19. Runs 1-2 post, the third addDoc fails (network drop). lastRunDate is never written, so dueRuns still returns all five dates (confirmed by running the helper). Clicking Post again posts Aug and Sep a second time: Rs 1,00,000 of rent double-counted. Two users clicking Post on the same rule have the same effect. Currently masked because the page's Post button does nothing (first finding); it becomes live as soon as that is fixed.
- Suggested fix: Write each run with a deterministic doc id (e.g. `rec_${rule.id}_${runDate}`) inside a transaction that also advances lastRunDate, or advance lastRunDate after every successful run.

**123. Chat date parser reads an amount after a month name as the year, and 'on 12 chairs' as the 12th**

- Where: `src/utils/aiAccountant/dates.js` line 57
- Example: With today = 2026-12-19: 'paid electricity bill 5 jan 4500' -> date 4500-01-05 (amount 4500 is also the year); 'paid salary 30 april 5000 to ramesh' -> 5000-04-30; 'spent 2000 on 12 chairs' -> 2026-12-12; 'spent 9000 on 28 led lights' -> 2026-12-28 (future); 'paid courier 5/12/345' -> 345-12-05. An entry dated year 4500 gets FY '4499-00' and its own voucher counter, and is outside every FY filter, so it is missing from the current year's books unless the user spots the date on the preview card. Correct: 2026-01-05 (or ask), and today's date for the 'on 12 chairs' cases.
- Suggested fix: Accept a trailing year only if it is 4 digits within, say, 2000-2099 (or 2 digits) and not the token already taken as the amount; require the ordinal suffix for the bare 'on N' form; add a validator warning for dates in the future or more than about one FY back.

### Partnership accounts (6)

**124. Partnership share report counts every earlier year twice once a year has been closed**

- Where: `src/pages/Partnership.jsx` line 189
- Example: 2025-26: A opening capital 6,00,000 (manual opening), appropriation credit 6,60,000, drawings 50,000. After close, 2026-27 opening docs are Capital A Cr 12,60,000 and Drawings A Dr 50,000. The share report then shows Opening 6,00,000 + 12,60,000 - 50,000 = 18,10,000, Credited 6,60,000, Drawings 50,000, Closing capital 24,20,000. Correct closing capital is 12,10,000 (the balance sheet shows this). The error grows with every closed year.
- Suggested fix: Scope the report to one FY: take opening balances for that FY only and journal legs dated in that FY (or reuse snapshot.ledger from buildAccountingSnapshot for the partner accounts).

**125. A partner who is also paid through payroll gets remuneration twice, and the 40(b) book profit is understated (not proven)**

- Where: `src/utils/partnershipAppropriation.js` line 93
- Example: Profit before partner pay 20,00,000. Working partner A drew 6,00,000 salary through payroll, so the books show net profit 14,00,000. Registry has remuneration 6,00,000 for A, 50/50 shares. App: book profit 14,00,000, A credited 6,00,000 remuneration + 4,00,000 share = 10,00,000 (on top of the 6,00,000 already paid), B 4,00,000. Correct: book profit 20,00,000, remuneration 6,00,000 once, divisible 14,00,000, so 7,00,000 each. B is short by 3,00,000. The 40(b) limit is also tested against 14,00,000 instead of 20,00,000.
- Suggested fix: At close, total the year's Salary Expense payouts for employees who are registered partners; add that back to book profit and treat it as remuneration already paid (reduce the amount credited), or block salary payouts to registered partners.

**126. Partner changes during the year are applied to the whole year; a retired partner gets nothing**

- Where: `src/utils/partnershipAppropriation.js` line 78
- Example: A, B, C share equally; profit 12,00,000; C retires on 31 December and is unticked. App: A 6,00,000, B 6,00,000, C 0. On a time basis C is due 3,00,000 (one third of nine months) and A, B 4,50,000 each. Likewise a partner admitted in February gets a full year's share and full annual remuneration, and a ratio changed in 2026-27 is used when 2025-26 is closed late. C's capital balance also stays on the balance sheet with no settlement and disappears from the share report.
- Suggested fix: Store effective-from/retired-on dates and ratio history; pro-rate interest, remuneration and share by period, or at least block the close with a warning when the registry changed during the FY being closed.

**127. A signed governance request lets the admin save a different registry change than the one partners signed**

- Where: `src/pages/Partnership.jsx` line 75
- Example: A (admin, 50%) stages 'Threshold -> 1,00,000'; B (partner role) signs. Because B is not admin the request sits fully signed. A then edits their own profit share to 80%: it saves directly, the request is deleted, and the threshold change B signed is never applied. At close, shares 80/50 are normalised to 61.5/38.5; on a 13,00,000 divisible profit A takes 8,00,000 instead of 6,50,000.
- Suggested fix: When a signed request carries `staged.next`, only allow applying exactly that payload (client), and in rules require `request.resource.data` to match the staged merge, or have a Cloud Function apply it.

**128. The two-partner sign-off for closing a year is never used up, and reopening or reversing needs only one person**

- Where: `src/pages/Accounting.jsx` line 2483
- Example: Partners A and B sign 'Close FY 2025-26'. The admin closes, later undoes the close alone, edits the year's entries, and closes again alone using the old signatures; the profit split now differs from what the partners saw. Or an accountant presses Reverse on AP-2025-26 and partner capital is debited back in the current year with no partner involved.
- Suggested fix: Delete the fy_close request in the same batch as the close (or in the undo); require a fresh dual-signed request for undo; treat fy_appropriation like fy_closing in the reverse and delete guards.

**129. Interest on capital ignores everything a partner has drawn, because drawings are never set off against capital**

- Where: `src/pages/Accounting.jsx` line 2553
- Example: A opens 2025-26 with 10,00,000, draws 8,00,000, is credited 2,00,000. 2026-27 opening: Capital A Cr 12,00,000, Drawings A Dr 8,00,000. Interest for 2026-27 = 12% of 12,00,000 = 1,44,000. On A's real net stake of 4,00,000 it would be 48,000. The extra 96,000 comes out of the profit the other partners share, and compounds each year. The 'no interest on overdrawn capital' rule can never trigger from drawings.
- Suggested fix: At close, post Dr Capital / Cr Drawings for each partner (or compute interest on capital net of the drawings account), and document which capital method the firm uses. Confirm against the deed: a fixed-capital deed would instead need appropriations to go to a current account.

### Reports that disagree (9)

**130. Assistant counts cancelled tax invoices as billed, and its Net Profit is GST-inclusive revenue minus GST-exclusive cost**

- Where: `src/utils/assistant/executor.js` line 350
- Example: Invoice SI-1 for 1,00,000 + 18,000 is cancelled and re-issued as SI-2 for the same project. Asking 'who owes us' shows Acme invoiced 2,36,000, outstanding 2,36,000 (correct 1,18,000). 'Total revenue' says 2,36,000 and 'profit' says Net profit 2,36,000; the books show revenue 1,00,000 and receivable 1,18,000.
- Suggested fix: Filter every tax-invoice read through isActiveTaxInvoice, and take revenue/profit/receivable figures from buildAccountingSnapshot and clientBilling instead of re-deriving them.

**131. One client's outstanding comes out as five different amounts on five screens**

- Where: `src/pages/Reports.jsx` line 155
- Example: Show A 1,00,000 + 18,000, invoiced with an agreed final amount of 1,15,000. Show B completed, not invoiced, 50,000 + 9,000, with a 5,000 reimbursable. Receipt 60,000. Result: portal 1,19,000; books 1,05,000; Reports client ledger 1,17,000; Clients page 58,000; assistant 1,14,000.
- Suggested fix: Make buildClientBillingRows/summariseClientBilling the only source for client-facing and management outstanding (Reports ledger, Clients page, client PDF, assistant). Decide once whether unbilled work is carried at taxable or gross and label the books figure accordingly.

**132. What we owe a vendor differs on every screen; purchase invoices saved with the default 'Take in Ledger' off are missing from vendor ledgers**

- Where: `src/utils/helpers.js` line 1163
- Example: Vendor with a verified purchase invoice 20,000 + 3,600 (checkbox left off), a PO of 59,000 on a Confirmed project, and an 11,800 allocation with no PO; nothing paid. Books payable 23,600; Clients page / Outsourcing 70,800; Reports vendor ledger 59,000; Assistant 'Total payable: 0'. In a second run a Rejected 11,800 invoice was shown by the assistant as due while a live 59,000 PO was not.
- Suggested fix: Define vendor billed once (POs at effective cost, plus standalone purchase invoices, plus the agreed treatment of unlinked allocations) and use it everywhere; stop using include_in_ledger to decide whether a payable exists; exclude Rejected/Cancelled purchase invoices in the assistant.

**133. Package-price projects: the books charge GST at the single package rate while invoices, ledgers and totals use the rate mix of the items**

- Where: `src/utils/accounting.js` line 26
- Example: Package 1,00,000 (package GST 18%), items 60,000 at 18% and transport 40,000 at 0%, invoice number stamped on the project (no invoice document). Books: output GST 18,000, receivable 1,18,000. Client ledger/portal, project list, quotation: GST 10,800, total 1,10,800. Difference 7,200 of output GST and receivable.
- Suggested fix: Have getProjectRevenue (and its server copy) and Reports project_pnl take taxable/GST/total from getProjectGSTBreakdown for package projects.

**134. Dashboard 'Overdue > 60d' ignores receipts, so fully paid invoices stay overdue forever**

- Where: `src/pages/Dashboard.jsx` line 67
- Example: Invoice 1,18,000 due 1-Aug-2026, paid in full on 5-Aug-2026. In December the Owner Summary shows 'Overdue > 60d: 1,18,000 - 1 invoice(s) - tap to follow up'; Accounting ageing shows nothing due.
- Suggested fix: Take the figure from the same FIFO ageing used in Accounting (61-90 plus 90+ buckets), or at least net receipts per client and use isActiveTaxInvoice.

**135. Project profit is computed by five different formulas**

- Where: `src/pages/BusinessReport.jsx` line 142
- Example: Items 1,00,000 + transport 20,000 at 18%, reimbursable 5,000, PO 30,000 + 5,400, expenses 4,000 approved + 1,000 pending. Reports P&L 1,01,200; BusinessReport / Analytics / assistant 72,600 (51%); project page and final report 85,000; commission basis 60,000; books 86,000.
- Suggested fix: One helper for project profit on a GST-exclusive basis with an explicit, shared rule for logistics, reimbursables and pending claims; call it from every surface.

**136. Assistant employee balance subtracts salary payouts from expense claims and ignores advances**

- Where: `src/utils/assistant/executor.js` line 406
- Example: Approved claims 5,000, salary payout 30,000, advance 2,000. Assistant: 'Balance -25,000 - Employee owes company'. Books and Employee Ledger: company owes the employee 3,000.
- Suggested fix: Read the Employee: sub-ledger balance from the accounting snapshot, or apply the same payout_type rule and include advances.

**137. 'Revenue' on management screens includes GST, while the P&L and the dashboard chart exclude it**

- Where: `src/pages/Dashboard.jsx` line 57
- Example: One delivered show 1,00,000 + 18,000 GST. Dashboard tile 1,18,000; Dashboard chart 1,00,000; Analytics 1,18,000 with margin % on the gross figure; Accounting P&L 1,00,000. A show ending 28-Mar and invoiced 5-Apr is FY 2025-26 revenue on the Dashboard and FY 2026-27 revenue in the books.
- Suggested fix: Show revenue ex-GST everywhere (getProjectNetTotal or invoice taxable) and label any gross figure 'Billing value (incl. GST)'.

**138. Business Report counts quotes and drafts as revenue, repeats a project in every period it touches, and drops split-line logistics from the expense total**

- Where: `src/pages/BusinessReport.jsx` line 134
- Example: This month: one completed show 1,18,000 and one un-accepted quote 5,90,000. Business Report Total Revenue 7,08,000; Dashboard revenue 1,18,000. A show running 30-Mar to 2-Apr appears in full in both Q4 and Q1. A project with transport entered as two split lines of 10,000 shows 23,600 in Direct Costs and nothing under Transport in Section 5.
- Suggested fix: Limit revenue/profit totals to Completed/Closed (show pipeline separately), attribute a project to one period by end or invoice date, and replace the `!c.amount` test with `sumLogisticsRecord(c).total > 0`.

### Server copies and access rules (9)

**139. WhatsApp books answers are built from project records that have no money on them**

- Where: `functions/whatsapp.js` line 208
- Example: Ran the server port twice with the same data. Completed un-invoiced project, package Rs 1,00,000; PO to Vendor V Rs 50,000 + 9,000 GST with a linked purchase invoice; client paid Rs 60,000; vendor paid Rs 59,000. With money merged (what the Accounting page shows): revenue 1,00,000, purchases 50,000, profit 50,000, Acme owes 40,000, nothing owed to vendor. With base docs only (what WhatsApp sends to the AI): revenue 0, purchases 0, profit 0, Acme shown as a PAYABLE of 60,000 and Vendor V as a RECEIVABLE of 59,000.
- Suggested fix: In buildDigest load project_financials once and merge each sibling over its project (same as mergeProjectFin) before calling buildAccountingSnapshot. Also pass ageing and the current FY like the in-app call does.

**140. Any employee can create an expense that is already Approved, for themselves or anyone else**

- Where: `firestore.rules` line 642
- Example: A technician writes, through the SDK, a new expense {employee_id: own id, amount: 99999, status: 'Approved', date: today}. The rule allows it. Books immediately show Expense:General Rs 99,999 and Rs 99,999 owed to that employee, ready to be paid out as a reimbursement, with no approver. The same works with another employee's id.
- Suggested fix: On create, for roles other than admin/accountant/manager require status == 'Pending' and employee_id == auth uid, and no approver stamps.

**141. Invoice sent by WhatsApp becomes a draft whose lines the books cannot read; posting it books nothing**

- Where: `functions/whatsapp.js` line 296
- Example: Staff send a photo of a vendor bill for Rs 59,000. WhatsApp replies 'Draft created ... for Rs 59,000. Review & approve it in Accounting > Drafts'. The accountant presses Post: a voucher number is used and the entry shows as posted, but a run of both the client and server snapshot on that posted document gives 0 journal rows. The purchase, the vendor payable and the Rs 9,000 input credit never reach the books.
- Suggested fix: Write the draft lines as {debitAccount:'Purchase Expense', creditAccount:'Party: X', amount: taxable} plus input GST lines from the extracted GST, as the in-app invoice import does.

**142. Number counters can be changed by any role and deleted by managers; invoice numbers are not checked for duplicates**

- Where: `firestore.rules` line 532
- Example: A technician sets counters/accounting_books.sales_2026_27 back to 0, or a manager deletes the document. The next Auto number is SI-0001-2026-27 again and saves without complaint, so two different invoices carry the same number in the same year. Clicking Auto twice or closing the form leaves a gap in the series.
- Suggested fix: Add a counters rule: writers limited to roles that issue documents, value may only increase by 1, no delete. Reject a save when another active invoice has the same number, and take the number at save time.

**143. The FY lock is enforced by the database only for journal entries, and there it trusts a label the client sends**

- Where: `firestore.rules` line 169
- Example: FY 2025-26 is locked. (1) A manager records a receipt from the Clients page dated 2026-03-15: it saves, and the locked year's bank and party balances change. (2) An advance dated 2026-02-10 is saved from the Employees page. (3) Through the SDK an accountant writes a journal entry with date 2025-06-01 and fy '2026-27' (or no fy): the rule passes and the entry lands in the locked year's books. (4) A payment or invoice dated in the locked year can be edited or deleted through the SDK by any finance role.
- Suggested fix: In the rules derive the year from the date field (string compare against the locked years' start and end) for every collection that feeds the books, for both old and new values; add assertFYNotLocked to the Clients receipt and Employees advance forms.

**144. An issued invoice's amounts can still be changed; only the CGST/SGST/IGST split is frozen**

- Where: `firestore.rules` line 479
- Example: Through the SDK a manager updates an issued invoice with {taxable: 50000, gst_amount: 9000, final_amount: 59000}: allowed. Books and the client ledger now show Rs 59,000 while the stored split still says CGST 9,000 + SGST 9,000. Or the manager sets status 'Void': the invoice disappears from the books, ledger and GST report without the admin-only step or the two partner signatures.
- Suggested fix: Freeze taxable, gst_amount, final_amount, client_id and project_ids on update; allow status only in ['Active','Cancelled'] and apply the cancel guard to any change of status; scope manager writes to client_owner_id.

**145. Any role can rewrite a project's price and invoice stamp, and the server copies it into the protected money record**

- Where: `firestore.rules` line 532
- Example: A technician updates a completed project with {package_cost: 10000} (was 1,00,000). The trigger mirrors it; un-invoiced revenue in the books and the client's ledger drop by Rs 90,000 plus GST. Or they set invoice_status 'Invoiced' and invoice_no 'GST/99' on a delivered project: the books now show a sale with output GST and the client can be sent a reminder for an invoice that was never raised.
- Suggested fix: In the rules block non-finance roles from writing money and invoice fields on projects (affectedKeys check), or have the trigger ignore money written by roles without finance rights.

**146. Credit scoring counts only payment records and only invoice documents, so good payers look late and some non-payers look clean**

- Where: `functions/platform.js` line 1421
- Example: (a) Six monthly invoices of Rs 1,18,000, each paid 10 days later less Rs 2,000 TDS. Run result: average 52 days late, worst 186 days, Rs 12,000 shown as 90+ arrears, score 59, band Amber, reasons 'pays ~52 days beyond due', 'payment behaviour worsening'. Counting the TDS as received: 0 days late, score 78, Green. (b) Three document invoices of Rs 1,00,000 all unpaid, plus Rs 3,00,000 received earlier against a stamped invoice: run shows outstanding 0, overdue 0, score 70, Green.
- Suggested fix: Use the same billing rows as client-billing.cjs for invoices, and add the party's journal credits (TDS, credit notes, JV receipts) to the receipts before FIFO matching.

**147. Reports page builds its ledger with a null year filter, so 'Net Balance' is 0 for everyone when no dates are chosen; the ageing report looks parties up by name and misses them**

- Where: `src/pages/Reports.jsx` line 28
- Example: Run result: one invoice of Rs 1,18,000 and one receipt. With fyFilter 'all' the journal has 3 rows and the party balance is Rs 1,00,000; with fyFilter null the journal and ledger are empty. So Reports > Client Balance Summary with no date range shows Net Balance 0 for every party. With a date range, the party row is stored under 'party_c1', so the Ageing Report's lookup by 'Party: Acme' finds nothing and the client is left out.
- Suggested fix: Pass 'all' instead of null, and look the party up by `party_${c.id}` first (as getPartyBalanceFromSnapshot already does).

### Project to payment flow (7)

**148. Editing Order Confirmation details on a later-stage project sets its status back to Confirmed**

- Where: `src/pages/Projects.jsx` line 869
- Example: Project is Completed and invoiced. A manager opens Order Confirmation > Edit to add the client's PO number and saves. Status becomes Confirmed (Completed to Confirmed is not an allowed transition). The project leaves the client ledger (only Completed/Closed count), leaves the sales book if its invoice is a stamp, and its purchase orders leave the purchase book (only Ongoing/Completed/Closed projects are read). Correct: saving confirmation details must not change status unless the project is being confirmed.
- Suggested fix: Only set status when the modal was opened from the Quoted to Confirmed transition; for edits write confirmation_details alone.

**149. Two edits made a few seconds apart lose the first one, because the page reads the old money copy until the server mirror catches up**

- Where: `src/App.jsx` line 1455
- Example: Add item B, then add item C before the mirror returns (function cold start can take several seconds): the second write is [A, C] and B is gone. Or type Transportation amount 5,000, tab out, pick GST 5%: the second write is {transport:{amount:0, gst:5}} and the 5,000 is lost. The same applies to two proforma invoices, two reimbursables, or an edit followed by a proforma or challan (the snapshot takes the old prices). Correct: each write should build on the latest data.
- Suggested fix: Keep the locally written value until the sibling's updated_at is newer than the write, or read project_financials inside a transaction before rewriting. Better: move these writes to a callable that updates project_financials directly.

**150. The last item on a project cannot be removed: it comes back with its price**

- Where: `functions/index.js` line 2670
- Example: Project has one item, LED wall 47,200. User removes it and sees 'Item removed.' The base doc has no items, but project_financials still has the LED wall, so it reappears for admin, accountant and the owner, and the project is still worth 47,200 on the quote, proforma and invoice form. Field staff see no items. Correct: project value 0.
- Suggested fix: Mirror items whenever the base items array changes, including to empty; treat an explicit empty array as a clear.

**151. Package-cost GST is worked out two different ways, so the same project shows two totals**

- Where: `src/utils/pdf/projectPdf.js` line 706
- Example: Same project: quotation and tax invoice 1,15,400; proforma 1,18,000; client approval page shows GST 18,000 under a total of 1,15,400; books for the un-invoiced or stamp-invoiced project post 1,18,000 while the client ledger shows 1,15,400, a 2,600 difference on the party balance.
- Suggested fix: Use getProjectGSTBreakdown everywhere a package total is shown or posted, including getProjectRevenue and its server copy.

**152. 'Tax Invoice PDF' on the project page is rebuilt from the live project, and an invoiced project's prices stay editable**

- Where: `src/utils/pdf/projectPdf.js` line 466
- Example: Invoice issued for an agreed final amount of 1,10,000 (computed 1,18,000), or one clubbed invoice covering three projects. The project page button prints 1,18,000, or one project's share, as the tax invoice with that number. After a later rate edit it prints the new figure. For a stamp-only invoice the client ledger amount also moves, because it is getProjectGrandTotal of the live project.
- Suggested fix: Print from the tax_invoices document (open the invoice's own PDF), and block or warn on price edits once a project is invoiced.

**153. Logistics GST shows 18% by default but is saved as 0%**

- Where: `src/pages/Projects.jsx` line 1671
- Example: New project, Transportation row shows 18%. User types 10,000 and moves on. Saved record is {amount: 10000, gst: 0}; the row later flips to 0% and the quote and invoice carry 10,000 with no GST. Expected by the user: 11,800.
- Suggested fix: Use the same default in both places (18, or the organisation's default), and show the saved value.

**154. The client's quote-approval link sets the project to Confirmed from any status, and nothing records what amount was approved**

- Where: `functions/index.js` line 1998
- Example: Staff confirm by phone and the job runs to Completed and is invoiced, or the job is Cancelled; quote_status is still 'pending'. The client later clicks Approve on the old link: status becomes Confirmed, with the effects described for the confirmation-details finding. Separately, a client approves 1,18,000, staff then change rates to 1,50,000, and the record still says only 'approved'.
- Suggested fix: Accept approval only when the project is Quoted; store the approved grand total and item snapshot; reset quote_status to pending when a revised quote is shared.

### Backup, restore and import (7)

**155. Data Portal 'export everything, import into a fresh setup' produces different books**

- Where: `src/pages/DataPortal.jsx` line 12
- Example: Old setup: unbilled revenue 3,50,000; invoiced 50,000; a vendor bill of 40,000 + 7,200 GST linked to a PO, paid 47,200; employee rate 200/hr; inventory rate 6,500/day; FY 2025-26 locked and closed; last sales invoice SI-0001-2026-27. Select All, export, import into a new tenant. New setup: unbilled revenue 0; purchases 0 and input GST 0 (the linked purchase invoice is imported but no longer booked because its PO is gone); vendor ledger shows 47,200 debit (paid, nothing billed) instead of 0; net profit 50,000 instead of 3,60,000; employee rate and inventory rate missing; no locked FYs; no FY closing record; and the next generated sales invoice number is SI-0001-2026-27 again, a duplicate of the imported invoice.
- Suggested fix: Either remove the 'new account setup' claim and point to the Admin Tools backup/restore, or route Data Portal through adminExportData/adminRestoreData so siblings, counters, settings and closings travel with the data.

**156. adminRestoreData lets an admin write or wipe any collection, bypassing the FY lock, invoice immutability, partner sign-offs, the audit log and plan entitlements**

- Where: `functions/index.js` line 2787
- Example: With FY 2025-26 locked: call adminRestoreData with collection 'journal_entries', merge true, one doc changing a 50,000 entry to 5,000 -> saved. tax_invoices doc: invoice_no SI-0007 -> SI-0099, CGST/SGST 9,000 -> 0, status Cancelled -> Active -> saved. settings/entitlements plan 'trial' -> 'enterprise' -> saved. settings/organization locked_fys -> [] -> saved. pending_actions/fy_close_2025-26 with both signatures filled -> saved. collection 'audit_logs' with wipe true -> audit trail gone. The only record is a client-side logAction written after the fact (into the same audit_logs) and a server logger.info line.
- Suggested fix: In adminRestoreData refuse or specially gate settings/entitlements, settings/credit_labels, pending_actions, partner_consents and ai_usage; write a server-side audit record outside the tenant's restorable data; require the FY lock to be lifted (or an explicit acknowledged override) before journal entries in a locked year are rewritten; require partner sign-off when the partnership is active.

**157. Overwrite restore of an older backup winds the number counters back, so the next invoice / voucher / challan number repeats one still in the books**

- Where: `functions/index.js` line 2832
- Example: Backup taken after invoice SI-0001-2026-27. Then SI-0002 and SI-0003 are issued. Overwrite restore of that backup: all three invoices are still in tax_invoices, counter sales_2026_27 is back to 1 (ran: `{ accounting_books: { sales_2026_27: 2 } }` after the next call), and the next generated number is SI-0002-2026-27, a duplicate. The same applies to JV numbers, purchase book numbers, challan numbers and proforma numbers. The same restore also flips an invoice that was cancelled after the backup back to Active while its replacement invoice is kept, so that sale is counted twice.
- Suggested fix: In Overwrite mode never lower a counter: write max(existing, file) per key (or skip 'counters' in Overwrite mode). Add a duplicate invoice_no check on save.

**158. Data Portal import silently overwrites live accounting records by id: no FY-lock check, cancelled invoices come back to life, and a rule rejection leaves a half-finished import**

- Where: `src/pages/DataPortal.jsx` line 181
- Example: Invoice INV-0007 (1,00,000 + 18,000 GST) is exported, later cancelled for a wrong GSTIN and reissued as INV-0009. Re-importing the older export sets INV-0007 back to status Active. Sales book: revenue 1,00,000 -> 2,00,000 and output GST 18,000 -> 36,000 (ran through buildAccountingSnapshot). In a partnership the cancellation needed two partner signatures; undoing it needs none. Also: payments, purchase invoices, expenses and tax invoices dated in a locked FY are overwritten with the file's older amounts. And: with Select All, if the file has one journal entry in a locked FY the import aborts at the 14th collection after 13 collections were already overwritten; opening_balances is never imported and no result is shown. Employee rows restore old role, status and password hash.
- Suggested fix: Before writing, read the live docs and refuse (or list for confirmation) rows that would change a doc dated in a locked FY, change status away from Cancelled, or change amounts; pre-check journal entries against locked_fys before any batch is committed; show what was committed when a batch fails; reject rows without _id for money collections. (Reproduced: the books effect. Not run: the rules themselves, read only.)

**159. 'Exact snapshot' restore does not remove collections that are missing or empty in the file**

- Where: `src/pages/AdminTools.jsx` line 292
- Example: Backup taken when there are no payments and no fiscal_year_closings. Later: invoice INV-0002 for 1,18,000 is raised, a receipt of 1,18,000 is recorded, and FY 2025-26 is closed. Exact restore: all collections report ok; INV-0002 is deleted, but the receipt and the FY closing record are still there. The client ledger now shows a credit of 1,16,820 (receipt 1,18,000 against the one remaining 1,180 invoice), and the year shows as closed although journal_entries and opening_balances were rolled back to before the close.
- Suggested fix: In Exact mode list the live collections (adminExportData with no collection) and wipe those absent from the file too, after showing them in the confirmation. Keep empty collections in the backup's _meta.collections.

**160. project_financials keeps a stale copy of direct_expense_total and the app prefers it over the live value**

- Where: `functions/index.js` line 2596
- Example: Project with package price 1,00,000 owned by a coordinator. Expense 5,000 logged (base total 5,000). Admin changes the price to 1,20,000 (sibling now stores 5,000). Another expense 8,000 logged: base 13,000, sibling 5,000, merged project 5,000. The coordinator's direct costs come out as 5,000 instead of 13,000, so net profit is 8,000 too high and a 10% commission 800 too high. For an admin: if the only expense is then rejected and the other deleted, the base total is 0 but getProjectDirectCosts falls back to the stale 5,000 (live rows sum to 0), understating profit by 5,000.
- Suggested fix: Remove 'direct_expense_total' from PROJECT_FINANCIAL_FIELDS (it is deliberately kept on the base doc) and drop it from existing siblings, or exclude it in _applyProjMerge.

**161. Removing the last priced item from a project does not remove it from the books**

- Where: `functions/index.js` line 2619
- Example: Project with one item worth 1,00,000 (+18,000 GST). User removes it. Base doc items = []; project_financials still holds the item; the Projects screen shows it again and the books still accrue 1,00,000 of non-invoiced revenue for the completed project (expected 0). Adding a different item afterwards writes the merged list, so the removed item stays for good.
- Suggested fix: Mirror `items` whenever the write changes the items array (compare before/after), including to an empty array, instead of only when an element carries money.

### Deleting or renaming clients, vendors, employees (7)

**162. Deleting a project silently removes its invoice revenue, GST and unbilled accrual from the books, even in a closed or locked year**

- Where: `src/pages/Projects.jsx` line 762
- Example: Run 1: project Completed, invoice stamped on the project (bulk/group flow, INV-7), package 1,00,000 + 18% = 1,18,000, receipt 50,000. Before delete: Sales Revenue 1,00,000, Output GST 18,000, client 68,000 Dr. After delete: revenue 0, Output GST 0, client 50,000 Cr (shown as a payable); buildClientBillingRows outstanding goes from 68,000 to -50,000, which is what the public ledger, portal and reminders use. Run 2: unbilled project 1,00,000 ending 20-Mar-2026, FY 2025-26 closed (transfer 1,00,000, rollover 'Party' Dr 1,00,000 into 2026-27). After delete: FY 2025-26 P&L shows profit 0 but still carries Retained Earnings 1,00,000; FY 2026-27 view shows receivable 1,00,000; All-years view shows receivable 0. A project that has a real tax_invoices document keeps its invoice; only stamped and unbilled ones vanish.
- Suggested fix: Block delete (or require cancel/archive instead) when the project is Completed/Closed, has an invoice stamp, a linked tax invoice, payments, POs, linked purchase invoices, expenses or reimbursables; also block when its end/invoice date falls in a locked or closed FY. Mirror the block in firestore.rules or do the delete in a callable function.

**163. Deleting a client removes its opening balance and party registry with no lock check, changing a locked year and splitting the remaining ledger into two rows**

- Where: `src/pages/Clients.jsx` line 409
- Example: Run 1: client with opening balance 25,000 Dr, invoice 1,18,000, receipt 50,000, TDS 2,000, credit note 11,800: one account 79,200 Dr. After delete: two rows named 'Party: Acme Events', 68,000 Dr and 13,800 Cr; receivables 68,000, payables 13,800, balance-sheet total falls from 1,31,200 to 1,20,000. Run 2: opening balance 50,000 dated 1-Apr-2025, FY 2025-26 closed and rolled. After delete: FY 2025-26 receivable goes 50,000 to 0 (closed year changed), FY 2026-27 still shows 50,000 from the rollover row, All-years shows 0. Trial balance stays balanced in every case.
- Suggested fix: Refuse delete when any invoice, payment, PI, vendor payment, PO, journal leg or rollover row references the party (offer 'mark inactive' instead). Keep party_accounts as a tombstone if deletion is ever allowed. Add the FY-lock check to every clientob_ write/delete, in the page and in firestore.rules.

**164. Clients created or renamed by a manager never get a party registry entry, so TDS, credit/debit notes and chat entries post to a second account**

- Where: `src/utils/partyAccounts.js` line 29
- Example: Run: manager-created client, invoice 1,18,000, receipt 50,000, TDS 2,000, credit note 11,800, no party_accounts doc: ledger shows 'Party: Acme Events' 68,000 Dr and a second 'Party: Acme Events' 13,800 Cr instead of one 54,200 Dr; receivables 68,000 and payables 13,800. Run: manager renames the client, then a receipt of 1,18,000 is entered through the assistant under the new name: old-name row 1,18,000 Dr and new-name row 1,18,000 Cr, receivable and payable both 1,18,000 instead of nil. The client's public ledger shows the netted figure in both cases.
- Suggested fix: Maintain party_accounts in an onClientWritten trigger (Admin SDK) on create and rename, and backfill existing clients. Better: store the party id on journal legs (debitAccountId/creditAccountId) when TDS, notes and chat entries are posted, and pass it through for manual journals.

**165. Two parties with the same name: name-keyed entries post to whichever was registered last, and employees are registered into the same 'Party:' name space**

- Where: `src/utils/accounting.js` line 369
- Example: Run: client 'Sharma Sound' (invoice 1,18,000) and a separate vendor record 'Sharma Sound'; TDS 2,000 deducted by the client. Books: client stays 1,18,000 Dr, vendor shows 2,000 Cr; correct is client 1,16,000. Run: vendor 'Ravi Kumar' (bill 50,000) and employee 'Ravi Kumar'; TDS 5,000 on the vendor lands on a new 'Party: Ravi Kumar' row keyed to the employee id (5,000 Dr, counted as a receivable) and the vendor stays 50,000 Cr instead of 45,000. By code: a debit note for a same-named inter-state vendor can take the other party's GSTIN and reverse Input CGST/SGST instead of Input IGST.
- Suggested fix: Carry the party id on TDS / note / chat legs and pick the party by id in the forms. Exclude entity_type 'employee' from the 'Party:' map. Warn on duplicate party names.

**166. Deleting or renaming an employee splits their ledger account and removes them from Expense Master while the books still carry the balance**

- Where: `src/pages/Employees.jsx` line 197
- Example: Run: Ravi has advance 10,000, approved expense 4,000 and a chat entry 'Salary Expense Dr / Employee: Ravi Cr 6,000' (advance recovered from salary): one account, balance nil. After delete, or after renaming to 'Ravi Kumar': two rows, 6,000 Dr and 6,000 Cr; balance sheet shows Employee Advances 6,000 and Employee Payable 6,000 instead of nil. Expense Master before delete: one row (approved 4,000, payments 10,000, balance 6,000); after delete: no rows, so its total no longer ties to the ledger.
- Suggested fix: Block delete when the employee has advances, payouts, expenses or payroll rows (use status Inactive). Build the Expense Master from the union of employees and employee ids found on the transactions. Record previous names on the employee doc, or read aliases from party_accounts for 'Employee:' legs.

**167. Removing a billing branch: a later edit silently moves invoices, projects and payments to the main GSTIN and re-derives place of supply; branch tiles lose the rows**

- Where: `src/pages/TaxInvoices.jsx` line 394
- Example: Not run (page code). Org in Maharashtra (27). Client primary GSTIN Delhi (07), branch Karnataka (29). Invoice 1,18,000 raised on the branch (IGST, place of supply 29). The branch is removed, then the invoice is edited to change the due date: supply stays IGST so the rules accept it, but the saved invoice now carries the Delhi GSTIN and place of supply 07, so GSTR-1 reports it against a different registration. If the branch and primary were on different sides of the state line the update is rejected by the rules and the invoice can no longer be edited. On the Clients dashboard the branch tiles then sum to less than the client total, while the public ledger shows the branch's 1,18,000 under the primary company.
- Suggested fix: Block removal of a branch that is referenced by a project, invoice, payment or PO (or mark it inactive). On edit, keep the stored company snapshot when the id no longer resolves instead of falling back to primary, and add bill_to_gstin_at_issue and place_of_supply to the invoice immutability rule.

**168. After a project is deleted its tax invoice drops out of the HSN summary and reprints with no line items**

- Where: `src/pages/Accounting.jsx` line 938
- Example: Not run (page code). Tax invoice 1,00,000 + 18,000 for one project; the project is deleted. GSTR-1 still lists taxable 1,00,000 and tax 18,000, but the HSN summary shows no sales for SAC 998599, so the two tables no longer agree. Reprinting the invoice gives an empty item table, Sub Total 0 and an 'Adjustment' of 1,18,000.
- Suggested fix: Prevent the delete (first finding). Also persist the invoice's line items at issue and print / summarise from that snapshot, falling back to gst_breakup when the project is missing.

### Entries made by the assistant (6)

**169. Assistant approves expenses dated in a locked financial year (and skips the page's other approval checks)**

- Where: `src/utils/assistant/writeOps.js` line 43
- Example: FY 2025-26 is locked. Ramesh has a Pending Travel claim of 75,000 dated 2026-03-20. Admin types 'approve expenses of Ramesh Kumar' and clicks Confirm. Repro run: card 'Approve 1 expense(s) of Ramesh Kumar, Total 75,000'; after apply the doc is `status: 'Approved'` with no approved_by, and buildAccountingSnapshot for FY 2025-26 goes from 0 to 1 journal line: Dr Expense:Travel 75,000 / Cr Employee: Ramesh Kumar 75,000 dated 2026-03-20. Correct: refused with 'financial year 2025-26 is locked', as the single-approve button on the Expenses page does. In a firm_type 'partnership' firm whose partner registry is not yet enabled, the same path also lets an admin approve their own claim, which the page blocks.
- Suggested fix: Pass lockedFYs, orgSettings, partnership and currentEmpId into AppAssistant and apply the same checks as handleApprove per item (skip and report locked-year, partner-pending and own claims); stamp approved_by. Add the FY check to handleBulkApprove too. Show date and remarks on the card.

**170. Typing 'disapprove all expenses of X', 'don't approve...' or 'disapprove leave of X' produces an APPROVE card**

- Where: `src/utils/assistant/nlu.js` line 323
- Example: Repro run with one Pending 40,000 claim and one Pending leave for Ramesh Kumar: 'disapprove all expenses of Ramesh Kumar' -> intent expenses.approve, card 'Approve 1 expense(s) of Ramesh Kumar'. Same result for 'disapprove expenses Ramesh Kumar', "don't approve expenses of Ramesh Kumar", 'do not approve Ramesh Kumar', 'unapprove expenses of Ramesh Kumar'. 'disapprove leave of Ramesh Kumar' and 'do not approve leave of Ramesh Kumar' -> 'Approve 1 leave request(s)'. 'incomplete project Concert Aug' -> 'Complete project: Concert Aug'. Correct: a Reject card (with the reason box) or 'not understood'. The user still has to press Confirm, but the card does the opposite of the typed command: the 40,000 claim posts to expenses and the leave becomes paid leave in payroll.
- Suggested fix: Match keywords on word boundaries for all lengths (not substring), add 'disapprove/unapprove/don't approve' phrases to the reject intents, and refuse write intents when a negation word precedes the verb.

**171. Action cards are frozen snapshots: Confirm overwrites the record without re-checking its current status**

- Where: `src/utils/assistant/writeOps.js` line 160
- Example: Three repro runs with the real applyPendingAction: (a) a Reject card is opened for a 5,000 claim; meanwhile the accountant approves it on the Expenses page and reimburses it (payout 5,000, type reimbursement); Confirm on the old card sets status 'Rejected'. Trial balance before: Expense:Travel Dr 5,000, Employee 0, Bank Cr 5,000. After: Expense:Travel gone, Employee: Ramesh Kumar Dr 5,000 (books now say the employee owes 5,000). (b) an Approve card confirmed after the claim was Disapproved on the page ('fake bill') -> status 'Approved', posts to P&L. (c) a 'Complete project' card (Ongoing -> Completed) confirmed after the project was Cancelled on the page -> status 'Completed' with cancelled_at still set, and the books accrue 1,00,000 Non-Invoiced Sales Revenue. Correct in all three: refuse because the record is no longer in the state the card was built for.
- Suggested fix: In applyPendingAction, re-read each document (or use a transaction) and proceed only if status still equals the expected from-status; skip and report the others. Disable the card once the underlying data has changed.

**172. Receipt recorded through the assistant is never linked to a project, and lacks the fields and FY-lock check the Finance page applies**

- Where: `src/utils/assistant/writeOps.js` line 110
- Example: Accountant types 'record payment from ACME Pvt Ltd for Wedding Spectacular' (project value 1,18,000, coordinator commission 10%), enters 118000 / UPI / 2026-03-31 while FY 2025-26 is locked. Repro run: nlu extracts projectName 'Wedding Spectacular' but the saved doc is `project_id: 'general'`, no status, no party company; getProjectCommission for that project returns paid 0, paidFraction 0, commission 0 (should be 10,000 on a net profit of 1,00,000); the receipt posts Dr Bank / Cr party dated 2026-03-31 inside the locked year. The project keeps showing as unpaid/overdue in Projects, Reports and the notification bell. Typing the same sentence again and confirming saves a second identical receipt (no duplicate check, same as the page). For a client with branch companies the receipt always falls to the primary company.
- Suggested fix: Carry the resolved project (and party company) into the action and show a project selector on the card; write the same field set as Finance.handleClientPayment (status 'Approved', recorded_by, recorded_by_role, party_company_*); block dates in a locked FY.

**173. Payment card's 'Outstanding' figure counts cancelled invoices and ignores unbilled / project-marked invoices**

- Where: `src/utils/assistant/executor.js` line 1052
- Example: ACME has invoice SI-0001 for 1,18,000 that was Cancelled and re-issued as SI-0002 for 1,18,000; no payments. Repro run: the card reads 'Record payment from ACME Pvt Ltd, Outstanding: 2,36,000'. Correct: 1,18,000. The figure is shown as the hint for the amount the user is about to type. Conversely a client whose only dues are a Completed, not-yet-invoiced project shows 'Outstanding: 0' here while the assistant's ledger for the same client shows the unbilled amount.
- Suggested fix: Compute the hint with summariseClientBilling / buildClientBillingRows (the shared client-billing helper) instead of a private sum; at minimum filter with isActiveTaxInvoice.

**174. Similar or duplicate names resolve silently to the wrong employee or party record**

- Where: `src/utils/assistant/nlu.js` line 288
- Example: Repro runs: (1) Employees 'Raj' (Pending 40,000) and 'Rajesh Kumar' (Pending 900). 'approve expenses of Rajesh' -> card 'Approve 1 expense(s) of Raj, Total 40,000'. Correct: ask which employee, or no match. (2) Two party records both named 'Sharma Events', one Vendor (id v9) and one Client (id c9, invoice 59,000). 'record payment from Sharma Events' -> card 'Record payment from Sharma Events, Outstanding: 0' with clientId v9; the receipt would credit the vendor's account and the client's 59,000 stays outstanding. (3) With 'Sharma Events' and 'Sharma Electricals' on file, 'record payment from Sharma' is safely refused ('Please mention a client name'); 'record payment from Sharma Events for Sharma Electricals job' picks 'Sharma Electricals' (longest name wins) but falls to a read-only projects list. Two projects with the same name behave like (2): the first in the list is transitioned.
- Suggested fix: Resolve to ids, not names; when more than one record matches (same name, or prefix match) return a disambiguation list instead of an action card; restrict payment.record to non-vendor parties; show a distinguishing detail (role, GSTIN, project dates) on the card.

### Attendance hours to payroll (8)

**175. Check-in time window compares the UTC clock with a window set in IST, so on-time staff are docked pay and late staff are not**

- Where: `src/pages/HRPortal.jsx` line 110
- Example: HR Settings: Enforce Time Window ON, window 08:00-11:00, grace 10, penalty 40 min. Employee checks in from HR Portal at 09:00 IST (03:30 UTC): treated as outside the window, 40 minutes docked, a 09:00-18:00 shift pays 8.33 h instead of 9 h. At Rs 100/h over 26 shifts that is about Rs 1,733 a month underpaid. An employee who arrives at 14:00 IST (08:30 UTC) is treated as inside the window and gets no penalty. From the Dashboard the 09:00 IST check-in is refused outright ('Check-in allowed only between 08:00 and 11:00'). Correct: 09:00 IST has no penalty, 14:00 IST does.
- Suggested fix: Build hm from local time (getHours/getMinutes of new Date()) in both files, and make Dashboard and HR Portal apply the same rule (penalise or block, not one each). Store the late penalty in its own field rather than adding it to geoPenaltyMinutes.

**176. Finalized payroll is not locked: Recalculate and Generate All overwrite it and set it back to Draft, while late attendance changes leave it silently stale**

- Where: `src/pages/HRPayroll.jsx` line 228
- Example: (a) June is finalized at Rs 16,000 for an employee. Someone clicks the clock icon on that row, or Generate All: the row is rewritten with today's computation and status Draft, with no warning. (b) June finalized on 1 July. On 3 July admin approves a missed-attendance request for 28 June (9 h): the log is dated June, the June row still shows 160 h, July payroll does not pick it up, so Rs 900 is never paid and nothing on screen says so. Same in reverse when a June log is deleted or shortened after finalization (overpaid), or a June-dated penalty is removed.
- Suggested fix: Refuse generate/regenerate on Finalized rows (UI and rules: no update when resource.data.status == 'Finalized' except an explicit admin un-finalize). Show a 'changed since generated' marker when stored and calculated figures differ, and block or warn on attendance, penalty and leave edits dated in a month that already has a finalized row.

**177. Force-close and correct-checkout forms pre-fill the UTC time into a local-time field, and accept a checkout before the check-in**

- Where: `src/pages/HRAttendance.jsx` line 320
- Example: Admin force-closes at 20:00 IST a shift that started 16:00 IST and accepts the default: the field shows 14:30, saved checkOut is 14:30 IST, before the check-in, so the shift pays 0 h instead of 4 h. For a shift started 09:00 it pays 5.5 h instead of 11 h (Rs 550 short at Rs 100/h). In the correction form a 23:00 checkout is shown as 17:30; saving without retyping moves the checkout 5.5 h earlier.
- Suggested fix: Pre-fill from local components (year-month-dayThh:mm built with getFullYear/getHours etc.). Reject a checkout that is not after the check-in or is in the future, and show the resulting hours before saving.

**178. Firestore rules let any employee write time logs, leave and shift-request documents directly, including their own hours and approval status**

- Where: `firestore.rules` line 532
- Example: A 'tech' or 'user' login, from the browser console with the app's own Firebase session, updates its time log to checkIn 06:00 / geoPenaltyMinutes 0, creates a time log for a day it did not work, or sets its own leave document to status 'Approved'. Payroll then pays those hours and leave days. The geo penalty that the rules mean to protect sits on the time log and can be zeroed the same way.
- Suggested fix: Add dedicated rules: an employee may create a time log only for their own employeeId with checkOut null, and may update only checkOut/gpsCheckOut/flag fields on their own open log; everything else admin/manager. Leaves and shift requests: owner may create as Pending; status and approval fields only by the approving roles.

**179. Overlapping or duplicate approved leaves are each paid, and a leave day that also has a worked shift is paid twice**

- Where: `src/utils/helpers.js` line 1095
- Example: Employee applies Casual leave 10-12 June from the portal; admin also marks the same dates from Leave Management (auto-approved), or the request is entered once as Casual and once as Sick. Both approved: payroll credits 6 paid days = 48 h = Rs 4,800 at Rs 100/h instead of 3 days = Rs 2,400, and 6 days come off the balance. Separately: approved leave on 10 June plus a 09:00-18:00 shift that day pays 9 h + 8 h = Rs 1,700 for one day.
- Suggested fix: Count distinct calendar days per employee across all approved leaves (a set of dates) before applying quotas; block or warn on overlapping requests at submit and at approval; skip or flag leave days that carry a time log.

**180. Denying location permission skips both the strict-mode geofence block and the geo penalty**

- Where: `src/pages/HRPortal.jsx` line 87
- Example: Strict Mode ON, penalty 40 min. Employee is 5 km from HQ. With location allowed the check-in is refused (or, strict off, 40 minutes are docked). With location denied in the browser the check-in is accepted as HQ with no penalty and full hours are paid.
- Suggested fix: When a geofence is configured and the location is HQ, treat a missing GPS fix as outside the fence: block in strict mode, otherwise apply the penalty or hold the log for admin approval.

**181. Employee Financial Performance drops labour cost for months without payroll, and uses net pay and whole-month payroll in partial periods**

- Where: `src/pages/HRReports.jsx` line 584
- Example: Quarter Apr-Jun, employee works 160 h a month at Rs 125 (Rs 20,000 a month). Payroll generated for April only: labour cost shows Rs 20,000; the Rs 40,000 for May and June from time logs is ignored, so net benefit is overstated by Rs 40,000. Custom period 10-20 June: the full June payroll of Rs 20,000 is charged against ten days of revenue and expenses. A payroll row with Rs 3,000 deductions counts as Rs 17,000 of cost.
- Suggested fix: Decide per month: use the payroll row where one exists, otherwise the time-log estimate for that month. Use gross pay as cost and prorate (or exclude) payroll for partially covered months.

**182. New installations dock 40 minutes from every HQ check-in until HR Settings is saved, because the default geofence is a placeholder point in New Delhi**

- Where: `src/utils/constants.js` line 118
- Example: A firm in Pune starts using attendance without opening HR Settings. Every HQ check-in is 'outside geofence', so each 9-hour shift pays 8.33 h. At Rs 100/h and 26 shifts that is about Rs 1,733 a month per employee underpaid, shown only as a small '-40m' on the log.
- Suggested fix: Ship defaults with no coordinates (or penalty 0) so the geofence is inactive until an admin sets the office location.

### Dates and year boundaries (3)

**183. The financial-year lock is skipped on many save paths, including invoice cancellation and bulk expense approval**

- Where: `src/pages/TaxInvoices.jsx` line 625
- Example: FY 2025-26 locked. Invoice dated 2026-03-20 for 1,18,000: Delete is refused, but Cancel succeeds, removing 1,00,000 revenue and 18,000 output GST from the locked year and returning the project to unbilled. Expense dated 2026-03-30 for 25,000: Approve is refused, but ticking it and pressing Bulk Approve posts it to the locked year's P&L. A PO dated 2026-03-15 can be created or edited, adding purchase cost and a vendor payable to the locked year.
- Suggested fix: Put the lock check in each of these handlers (old and new date), pass lockedFYs to Projects/Employees/Clients/Commission, and enforce it in firestore.rules and the webhook for the dated collections.

**184. Default dates use the UTC day, so entries made between midnight and 05:30 IST are dated yesterday (31 March on 1 April)**

- Where: `src/pages/TaxInvoices.jsx` line 106
- Example: 02:00 IST on 1 April 2027: the default is 2027-03-31 and getFYFromDate gives 2026-27 while the local FY is 2027-28. A tax invoice saved as offered is dated 31-03-2027, numbered SI-00NN-2026-27, falls in March's GSTR-1 and FY 2026-27, and is checked against the lock of 2026-27. A commission payout or a voucher reversal made then lands in FY 2026-27 with no way to see or change the date. A Razorpay payment received at 00:30 IST on any 1st is booked in the previous month. A new hourly rate defaults to an effective date one day early. In the 9 Aug 2026 backup 24 of 705 expenses, 3 of 18 vendor payments and 1 of 9 purchase invoices were created between 00:00 and 05:30 IST; 5 of those expenses carry the previous day's date.
- Suggested fix: Use one local-date helper (year/month/day from local getters, or Asia/Kolkata on the server) for every default; show a date field on commission payout and reversal.

**185. Chat period questions use the wrong days: 'today' is yesterday and 'last month' is the 31st to the 29th**

- Where: `src/pages/Accounting.jsx` line 2135
- Example: At 12:00 IST on 19 Dec 2026 a verbatim copy of the function, run under Asia/Kolkata, returns today = 2026-12-18, yesterday = 2026-12-17, this month = 2026-11-30 to 2026-12-18, last month = 2026-10-31 to 2026-11-29. Under UTC it returns the right days. 'Sales last month' therefore counts 31 October and omits 30 November; 'sales today' shows yesterday's.
- Suggested fix: Format from local getters instead of toISOString in computeChatPeriod and the listed places.

### Rounding and numbers stored as text (5)

**186. Tax invoice totals are added with raw `+=`; one string item total makes the saved invoice split almost all of the value into GST (not proven)**

- Where: `src/pages/TaxInvoices.jsx` line 52
- Example: Project items: {amount 100000, gst_amount 18000, total '118000'} and {amount 50000, gst_amount 9000, total 59000}. Running the real function text: totals.total = '011800059000'; the form's computed total becomes 1,18,00,05,90,000 while getProjectGrandTotal says 1,77,000. The user types the correct final amount 1,77,000: scale = 0.000015, saved taxable = 2.25, gst_amount = 1,76,997.75, final_amount 1,77,000. Correct: taxable 1,50,000, GST 27,000. With no override the invoice is saved at 1,18,00,05,90,000.
- Suggested fix: Coerce with toNum in computeProjectsTotals (or take totals from getProjectGSTBreakdown for both branches) and in the other listed accumulators; refuse to save when totals are not finite numbers.

**187. Dashboard 'Overdue > 60d' adds up every past-due invoice at full value and never deducts payments**

- Where: `src/pages/Dashboard.jsx` line 67
- Example: Invoice of 1,18,000 due 1 March, paid in full on 1 February; plus one invoice with status 'cancelled' (50,000) and one 'Voided' (70,000). Run of the real code: tile shows 3 invoice(s), 2,38,000 overdue. The books show the client's balance as 0. Correct: 0 overdue.
- Suggested fix: Derive it from the party ledger ageing (same FIFO as Reports > Ageing) or from buildClientBillingRows less receipts, and filter with isActiveTaxInvoice.

**188. A discount or round-down on a sales invoice is posted to 'Round Off' but never reaches the P&L; profit and Output GST stay at the pre-discount figures**

- Where: `src/utils/accounting.js` line 755
- Example: Invoice stored with taxable 1,00,000, gst_amount 18,000, final_amount 1,10,000. Run result with the default chart: party balance 1,10,000; Round Off 8,000 Dr; P&L revenue 1,00,000 and net profit 1,00,000 (the 8,000 is not deducted); otherEquity -8,000; Output GST Payable 18,000; integrity check ok=false. Without a 'Round Off' chart row, a +0.40 round-up also lands in otherEquity (revenue 1,00,000 instead of 1,00,000.40) and no exception is listed. Also run: final_amount '' -> total 0, the whole 1,18,000 is written off through Round Off while the client ledger row is NaN.
- Suggested fix: Present P&L accounts at their signed balance (net Round Off / Discount Allowed against income or show as expense) instead of clamping; classify 'Round Off' by name in guessAccountType; treat an empty final_amount as missing.

**189. HSN summary is built from live project lines, GSTR-1 from the stored invoice, so the two disagree whenever the invoice had an agreed total or included reimbursables**

- Where: `src/pages/Accounting.jsx` line 938
- Example: Project 1,00,000 @18% (computed 1,18,000), invoice issued at an agreed 1,10,000. Run with the real reconcile lines: stored invoice / GSTR-1 = taxable 93,220.34, GST 16,779.66; HSN summary from the live project = taxable 1,00,000, GST 18,000. The PDF item table foots GST 18,000 while its tax table shows 16,779.66. With reimbursables of 11,800 folded into a 1,18,000 invoice the stored split becomes taxable 1,10,000 / GST 19,800 while HSN still shows 1,00,000 / 18,000. Editing the project after issue also changes HSN but not GSTR-1.
- Suggested fix: Build the HSN sales side from the invoice's stored gst_breakup / taxable (scale project lines by stored taxable / live taxable), and scale PDF item lines the same way.

**190. Coordinator's commission ignores the project's real expenses as soon as they have logged one expense of their own**

- Where: `src/utils/helpers.js` line 1218
- Example: Project taxable 1,00,000, fully paid, direct_expense_total 50,000 (two expenses by other staff), referral rate 10%. Run results: see-all role -> net profit 50,000, commission 5,000; coordinator with no visible rows -> 5,000; coordinator who logged one 500 expense -> direct costs 500, net profit 99,500, commission 9,950. Correct: 5,000.
- Suggested fix: Use `Math.max(arraySum, direct_expense_total)` or always prefer the server total when the caller's role cannot see all expenses.

### Double saves and offline saves (7)

**191. Tax invoice is saved in two separate steps and the project picker ignores existing invoice documents, so a project can be invoiced twice**

- Where: `src/pages/TaxInvoices.jsx` line 561
- Example: Connection drops while 'Saving...' is showing; user reloads. The queued invoice (1,00,000 + 18,000) lands on reconnect, the project stamp batch was never issued. Project still appears under Pending Invoices and in the picker; a second invoice is raised for it. Books (sales book reads every active tax invoice) show revenue 2,00,000 and GST 36,000 for one job. Two users invoicing the same project at the same moment produce the same result.
- Suggested fix: Create the invoice doc and the project stamps in one writeBatch (pre-generate the doc id); exclude from the picker any project listed in an active tax invoice; reject a duplicate invoice_no.

**192. Project money edits made offline are invisible and overwrite each other; only the last one survives**

- Where: `src/App.jsx` line 1455
- Example: Admin in Flight Mode adds reimbursable R1 (Rs 4,000) to a project that already has R0. Screen still shows only R0 and the form does not close. He adds R2 (Rs 6,500): the write is [R0, R2]. On reconnect the last queued write wins: R1 is gone, the client is billed 6,500 less than the 10,500 entered. Same for items added to a quote (rates/totals) and logistics. Online the same loss happens if two entries are saved inside the trigger's delay (a few seconds).
- Suggested fix: While a local write is pending prefer the base doc's value for that field (check metadata.hasPendingWrites), or block money edits on projects while offline; use per-entry transactions that read project_financials.

**193. Offline, money forms freeze with no message; the audit log and later save steps are lost if the tab is closed, and the 'pending changes' indicator can never light up**

- Where: `src/pages/Finance.jsx` line 158
- Example: Accountant on a train records a Rs 75,000 vendor payment; nothing seems to happen, she closes the laptop. Next morning the payment is in the books with no audit-log entry saying who recorded it. Or: accountant adds a client with opening balance Rs 50,000 Dr offline and reloads; client master shows 50,000, Trial Balance / client ledger show 0.
- Suggested fix: Do not await the write before resetting the form when offline (or show a 'queued' toast); write the audit row in the same batch as the money doc; batch multi-doc saves; call markPendingWrite or derive it from snapshot metadata; fix the two logAction calls.

**194. FY lock is enforced only in some screens and not in the rules, so several money entries can still be saved into a locked year**

- Where: `firestore.rules` line 376
- Example: FY 2025-26 is locked. (a) On Employees, 'Give Advance' Rs 20,000 dated 2026-03-28 saves: Bank for 31-Mar-2026 drops 20,000 after closing. (b) A pending expense dated 2026-03-30 for Rs 3,500 is ticked and 'Approve Selected' is pressed: it posts to 2025-26 expenses although single Approve would have refused. (c) A manager records an on-site receipt dated 2026-03-31 from Clients.
- Suggested fix: Add the locked-FY check (on request and existing date) to the rules for all dated money collections, and call assertFYNotLocked in saveReceipt, submitAdvance, handleBulkApprove/Disapprove and the Projects handlers.

**195. A money entry saved with the date cleared has no fixed year: it moves into whichever financial year is current**

- Where: `src/utils/helpers.js` line 388
- Example: A Rs 1,18,000 receipt is saved with the date box emptied. It shows in FY 2026-27 now. On 1 April 2027 it leaves the 2026-27 books and appears in 2027-28: last year's closing bank balance falls by 1,18,000 after the year was closed, and the opening balance carried forward no longer matches. Related (ran it): a receipt mis-dated 2027-12-15 is absent from the 2026-27 books (client still owes 1,18,000) while the client ledger / reminders already show outstanding 0.
- Suggested fix: Require a valid date on every money form and in the rules; warn on dates in the future or outside the current FY; make getFYFromDate return null for blank dates instead of today's FY.

**196. A purchase invoice saved with a blank amount and linked to a PO removes that PO's cost from the books**

- Where: `src/utils/accounting.js` line 604
- Example: PO for Rs 1,00,000 + 18,000 GST. A PI is created from the PO with the amount left empty (to attach the bill later). Ran it: purchase book before = [1,18,000], after = [] ; cost of goods sold 1,00,000 becomes 0; Input GST and the vendor payable vanish from the books, while getEffectivePOCost still returns 1,18,000 for the project P&L and the vendor's outstanding. Profit overstated by 1,00,000. The same mismatch appears with a non-zero Pending PI: books use the unverified PI amount, vendor balance uses the PO amount.
- Suggested fix: Refuse a PI with amount <= 0; in getOutsourcingCost fall back to the PO cost when the linked PI total is 0 or the PI is not yet Verified/Accepted (same gate as getEffectivePOCost), in both accounting.js and books-digest.cjs.

**197. The employee balance shown on the payout form counts salary and commission payouts as advances and deducts unapproved claims, so it disagrees with the books**

- Where: `src/pages/Finance.jsx` line 267
- Example: Employee: approved claims Rs 10,000, pending claim Rs 5,000, salary payout Rs 30,000. Finance form shows 'Current Balance 15,000 (Employee has Advance)'; Expenses ledger shows 20,000 advance; the books show the company owes him 10,000. An accountant relying on the form pays no reimbursement, or records a recovery that is not due. A Rs 12,000 commission payout is likewise shown as an advance on the form and booked as Salary Expense in the books (ran it: Salary Expense 12,000).
- Suggested fix: Use one shared helper: advances + payouts of type advance/reimbursement - Approved expenses, matching the books; exclude salary and commission payouts; book commission payouts to Commission Expense.

### Statements and exported files (7)

**198. 'Export All (Excel)' and the Ledger export abort with no file and no message when two accounts share their first 31 characters or the same name**

- Where: `src/utils/accountingExports.js` line 26
- Example: Clients 'Indian Institute of Technology Delhi' and 'Indian Institute of Technology Bombay', one invoice each. Ran the real exportReport('all') and exportReport('ledger') with writeFile stubbed: both threw `Worksheet with name |Party_ Indian Institute of Tech| already exists!`, writeFile calls = 0, no toast. Same result when two party records have the identical name (client 'Sound Hire Co' id c1 and vendor 'Sound Hire Co' id v9): the ledger has two rows both called 'Party: Sound Hire Co' (118,000 Dr and 47,200 Cr), the export throws, the Ledger tab dropdown and the ledger PDF can only ever open the first one, and the chat reply for 'Sound Hire Co balance' is 'matches more than one account - did you mean: Sound Hire Co, Sound Hire Co?'. Names differing only by case ('ABC Events' / 'Abc Events') pass the library but produce two sheet names Excel treats as duplicates.
- Suggested fix: Build sheet names through a helper that truncates, sanitises and then de-duplicates case-insensitively (append ' (2)', ' (3)' within 31 chars), and wrap the export in try/catch with an error toast. For same-name parties, disambiguate the display name (e.g. append the type or a short id) and select ledgers by accountId rather than by name.

**199. Purchases tab shows a different set of purchases from the Purchase Book export and the ledger; a purchase invoice linked to a PO on a not-yet-started project or a cancelled PO is in no book at all**

- Where: `src/pages/Accounting.jsx` line 3304
- Example: PI-1 50,000 + 9,000 GST (Verified) linked to a PO on a 'Confirmed' project; PI-2 30,000 + 5,400 linked to a PO that was later Cancelled. Ran buildAccountingSnapshot: purchaseBook = [] and no Purchase Expense, Input GST or vendor payable in the ledger. The Purchases tab shows both (94,400), and the GSTR-2 list (all PIs not Rejected/Cancelled) claims 14,400 input credit for them. Conversely a PO with package cost 20,000 + 3,600 and no invoice appears in the Purchase Book sheet and ledger as PO-1 but not on the tab.
- Suggested fix: Render the tab from snapshot.purchaseBook (with a source column), and when a linked PI's PO is not processed (project status, cancelled or missing PO) fall back to booking the PI as a standalone purchase instead of dropping it.

**200. Tally Import and Journal sheets use the party name stamped on each document, so a renamed party appears as two ledgers there but one in the Ledger and Trial Balance sheets**

- Where: `src/utils/accountingExports.js` line 41
- Example: Client c1 invoiced as 'ABC Events' (SI-1, 1,18,000), then renamed 'ABC Events Pvt Ltd'; later invoice SI-2 5,000 and a receipt of 1,18,000 under the new name. Ran the real export: Tally sheet has Dr 'Party: ABC Events' 1,18,000.47 and Dr/Cr 'Party: ABC Events Pvt Ltd' 5,000 / 1,18,000, i.e. two ledgers with balances 1,18,000 Dr and 1,13,000 Cr. The Ledger sheet and Trial Balance in the same workbook show one account 'Party: ABC Events Pvt Ltd' with 5,000 Dr.
- Suggested fix: Resolve each journal leg's display name through the same id-to-current-name lookup toLedger uses before writing the Journal and Tally sheets (or store the resolved name on the journal row).

**201. Chat 'revenue', 'expenses' and 'compare' answers are built differently from the P&L: revenue includes GST and omits unbilled work, expenses count only manual journal lines**

- Where: `src/pages/Accounting.jsx` line 2320
- Example: One month: sales invoice taxable 1,00,000 + GST 18,000; purchase invoice 50,000; salary payout 30,000; approved travel claim 5,000; manual journal rent 10,000. Chat 'revenue this month' -> 1,18,000 (P&L revenue 1,00,000). Chat 'expenses this month' -> 10,000 (P&L COGS + expenses 95,000). Chat 'revenue vs expenses' -> net 1,08,000 (P&L net profit 5,000).
- Suggested fix: Compute these answers from snapshot.journal filtered by date: credits less debits on Income-type accounts for revenue, debits less credits on Expense-type accounts for expenses, using the same account typing as the P&L, built from an 'all' snapshot so the chat period is not cut by the page's FY filter.

**202. Client Management Report PDF prints three different 'outstanding' figures when receipts are booked to 'General Account' or to another project**

- Where: `src/utils/pdf/clientPdf.js` line 147
- Example: Client with two invoiced projects of 1,18,000 each (billed 2,36,000) and one receipt of 2,00,000 recorded to General Account. PDF section 1: Outstanding Rs 36,000. Section 3: Total Outstanding Rs 2,36,000, fully aged. Section 4: each project Outstanding Rs 1,18,000. The on-screen dashboard card says 36,000.
- Suggested fix: Allocate unassigned and surplus receipts to the oldest unpaid invoiced projects (FIFO) before building the ageing and per-project columns, so that the section 3 total equals the section 1 outstanding.

**203. Sales Book and Purchase Book sheets (and the GST ledger balances) do not match the GSTR-1 / GSTR-2 sheets for the same year**

- Where: `src/pages/Accounting.jsx` line 773
- Example: From the export run: project 'Gamma Old' marked Invoiced (OLD-9, 50,000 + 9,000) with no tax-invoice record, and PO-1 package 20,000 + 3,600 with no vendor invoice. Sales Book sheet and Output GST Payable include the 9,000; GSTR-1 does not. Purchase Book sheet and Input GST Credit include the 3,600; GSTR-2 and 3B do not. Ledger-based GST payable = output - input including both; GSTR-3B net payable excludes both.
- Suggested fix: Decide one rule and apply it on both sides: either do not post GST for project-stamped invoices and PO-only costs until a tax document exists, or list them in the GST workings as 'not in return' with a reconciling line between the ledger GST balance and the 3B figure.

**204. Receivable / Payable Ageing in a year view ages every rolled-forward balance from 1 April instead of from the original invoice date**

- Where: `src/pages/Accounting.jsx` line 401
- Example: Invoice 1,18,000 dated 10-Jun-2025, unpaid, FY 2025-26 closed. On 20-Apr-2026 in the default FY 2026-27 view the Ageing tab and the 'Receivable Ageing' export sheet show 1,18,000 under 0-30 days. In the 'all' view the same debt is under 90+ days (314 days old). Correct: 90+.
- Suggested fix: Compute ageing from an 'all'-period ledger regardless of the FY selected, or carry the open-item detail (invoice date, amount) forward instead of one opening line.

## Minor (71)

### Books engine (1)

**205. Income or expense heads that end the period on the 'wrong' side are left out of profit**

- Where: `src/utils/accounting.js` line 1187
- Example: Legacy invoice taxable 1,00,000 + GST 18,000 with final amount 1,15,000: Round Off is debited 3,000, P&L still shows profit 1,00,000 (correct 97,000) and 'Other / Unclassified' equity -3,000. Same mechanism: a credit note of 20,000 (Dr Sales Revenue) in a year whose other revenue sits in Non-Invoiced Sales Revenue leaves revenue overstated by 20,000. At Year Close the overstated profit goes to Retained Earnings and the difference to Opening Balance Equity.
- Suggested fix: Sum Income and Expense rows by their signed balances (income = -balance, expense = +balance) so contra balances reduce the total; keep plExceptions as a warning only.

### Sales invoices (1)

**206. Rate-wise GST breakup is rounded separately from the invoice header, and CGST can differ from SGST by a paisa**

- Where: `src/pages/TaxInvoices.jsx` line 483
- Example: Item 100.50 @18%: header GST 18.09 split CGST 9.05 / SGST 9.04 (unequal heads); breakup CGST 9.05 + SGST 9.05 = 18.10. Project 1,00,000 @18% + 20,000 @0% with final amount 1,35,000: header taxable 1,17,391.30, slab taxables 97,826.09 + 19,565.22 = 1,17,391.31. With a 10,000 reimbursable on the same project: header CGST 9,652.17 / SGST 9,652.18, breakup 9,652.17 / 9,652.17. Paise-level differences between GSTR-1 (slabs) and GSTR-3B/ledger (header), and a tax table on the PDF that does not add up to its own total row.
- Suggested fix: Compute tax per slab first (CGST = SGST = round2(slab taxable x rate / 2)), let the last slab absorb the remainder, and derive the header as the sum of the slabs.

### Purchases and vendors (1)

**207. GST is charged and input credit claimed on purchases from vendors with no GSTIN (not proven)**

- Where: `src/pages/Accounting.jsx` line 803
- Example: Vendor with no GSTIN, PO 1,00,000 at the default 18%. PO PDF shows 'Unregistered Vendor' and Total GST 18,000; vendor payable 1,18,000; the linked PI adds ITC CGST 9,000 + SGST 9,000 to GSTR-3B. Correct: payable 1,00,000 and no ITC (reverse charge aside).
- Suggested fix: Default GST to 0% when the selected vendor/company has no GSTIN, warn if GST is entered anyway, and exclude PIs without a vendor GSTIN from ITC totals (list them separately). This is a documented owner rule, so confirm before changing.

### GST returns (2)

**208. GST JSON and Excel figures are not rounded to paise; legacy invoices get a non-standard blended rate**

- Where: `src/utils/accountingExports.js` line 169
- Example: A legacy invoice with GST 100.01 and no stored split shows CGST 50.005 / SGST 50.005 in the table, Excel and JSON. A mixed-rate legacy invoice is exported under rate 12.6%, which is not a GST slab. Values with more than two decimals or an unknown rate are liable to be rejected by the offline tool / portal.
- Suggested fix: Round every exported amount to 2 decimals, use resolveSalesGst for the sales split, and refuse (or flag) an invoice whose rate cannot be resolved to a notified slab.

**209. B2C-Large test still uses the old Rs 2.5 lakh limit, and the two places that apply it disagree**

- Where: `src/utils/accountingExports.js` line 159
- Example: Inter-state invoice of Rs 1,50,000 to a buyer without a valid GSTIN: exported in B2CS (state-wise summary). Correct since Aug 2024: invoice-wise in B2CL. An invoice of exactly Rs 2,50,000 is B2CL in Reports > GSTR-1 Invoice Register but B2CS in the JSON. (Impact is limited because the app treats buyers with no GSTIN as same-state, so this only arises when a GSTIN is present but invalid.)
- Suggested fix: Use one shared classifier with a threshold of Rs 1,00,000 for invoices dated on or after 1 Aug 2024, and group B2CL invoices by place of supply.

### Client and vendor balances (2)

**210. Razorpay webhook duplicate check is not atomic, and a 'payment.captured' event arriving first loses the client link (not proven)**

- Where: `functions/index.js` line 2099
- Example: Running the real handler with a small read delay: 'payment.captured' and 'payment_link.paid' for the same pay_1 delivered together posted two receipts of 1,18,000 (one with no client). Delivered one after the other, the first (captured) is posted with client_id null and the second, which carries the right reference, is dropped as a duplicate. A Razorpay retry while the first call is still running doubles the receipt the same way. A payment made between midnight and 05:30 IST on 1 April is dated 31 March, in the previous financial year.
- Suggested fix: Write the payment with a fixed id (for example payments/rzp_<payId>) using create(), handle only payment_link.paid or put the reference in notes too, and date the receipt in IST.

**211. Public ledger: per-company balance tiles leave out the brought-forward balance when a financial year is selected**

- Where: `src/pages/PublicLedger.jsx` line 404
- Example: Client with two companies, 2,00,000 Dr carried into FY 2026-27 and one new invoice of 1,18,000. With FY 2026-27 selected the header shows Closing Balance 3,18,000 Dr but the company tiles add up to 1,18,000 Dr.
- Suggested fix: Carry the opening balance per company into the tiles, or label them as movement for the year.

### Journals and year-end closing (3)

**212. Admin hard-delete can remove one half of a reversal pair, or the closing/appropriation voucher, with no check**

- Where: `src/pages/Accounting.jsx` line 1233
- Example: JV Rent 25,000 was reversed. Admin deletes the reversal voucher. The original stays flagged reversed:true (All Entries shows 'Reversed', the Reverse button is hidden) but ran the snapshot: Rent Expense is back at 25,000. Deleting the original instead leaves a lone reversal, i.e. rent of -25,000. Deleting AP-2025-26 after a partnership close leaves next year's capital openings including a share that the closed year no longer shows.
- Suggested fix: Block hard delete of fy_closing / fy_appropriation and of any entry in a closed year; when deleting a reversal clear the flags on the original, and refuse to delete an original that has a live reversal.

**213. Rollover decides account type with a different rule than the P&L, and re-typing an account after close counts it twice**

- Where: `src/pages/Accounting.jsx` line 97
- Example: (a) 'Bank Charges - HDFC' 1,500, no chart doc: P&L treats it as expense (profit 98,500) but the rollover treats it as an asset and carries Dr 1,500 into next year, where it is expensed again; ran it: next year shows a 1,500 loss with no activity. (b) No chart docs: 'Prepaid Expenses' Dr 12,000 and 'Outstanding Expenses' Cr 30,000 give loss 42,000 instead of 30,000, prepaid 0 on the Balance Sheet. (c) 'Computer Equipment' 80,000 rolled as an asset, then re-typed to Expense: closed-year profit drops from 2,00,000 to 1,20,000 while its closing voucher stays, and next year also shows 80,000 expense from the opening balance; ran it.
- Suggested fix: Export one guessAccountType and use it in both places; classify Prepaid/Outstanding by name before the P&L test; refuse a type change on an account that has postings or rolled balances in a closed or locked year.

**214. Close checklist shows the wrong TDS due date for March, and the audit warns about every entry of a closed year**

- Where: `src/utils/aiAccountant/closeChecklist.js` line 45
- Example: TDS of 1,000 deducted on 20-Mar-2026; on 10-Apr-2026 the calendar shows 'Deposit TDS for 2026-03 - due 2026-04-07' marked overdue (ran it) although it is not due until 30-Apr-2026. After closing 2025-26 with two ordinary entries the audit reports '2 entries are dated in a closed financial year', drops the score to 88 and turns the 'Audit warnings resolved' checklist item to warn (ran it).
- Suggested fix: Use 30 April for the March TDS period; for check 12 compare each entry's created_at with the year's closed_at and skip source 'fy_closing'/'fy_appropriation'.

### Expenses, advances and payroll (4)

**215. Commission payouts are booked as Salary Expense, not Commission Expense**

- Where: `src/pages/Commission.jsx` line 46
- Example: Rs 7,300 referral commission is paid from the Commission page. Ran it: Salary Expense 7,300, Commission Expense 0. Salary cost is overstated and commission understated by 7,300 in the P&L, and the employee's own Expenses > Ledger shows the 7,300 as money received against expense claims ('Due to Company').
- Suggested fix: Save payout_type 'commission' and route it to 'Commission Expense' in accounting.js and books-digest.cjs; exclude it from salary totals and from the claims balance.

**216. Payroll filters employees on status 'Inactive', a value the app never writes**

- Where: `src/pages/HRPayroll.jsx` line 21
- Example: An employee is Deactivated on 20 Nov. He still appears in every later payroll month; 'Generate All' creates a payroll record for him each month (the confirm text and header count include him), and if he has an Approved leave in a later month he is credited leave pay (e.g. 2 days x 8 h x Rs 100 = Rs 1,600) although he has left.
- Suggested fix: Filter on the real values (exclude 'Disabled'/'Deactivated', decide on 'Suspended'), but keep an employee in months where he has time logs or an existing payroll record.

**217. Commission cost base counts unapproved claims, and the coordinator fallback is skipped as soon as he has one claim of his own**

- Where: `src/utils/helpers.js` line 1218
- Example: (a) A Rs 30,000 Pending claim on a Rs 1,00,000 project cuts commission net profit to Rs 70,000 while the P&L shows no expense; if it is later disapproved the already-paid commission was short. (b) A coordinator has his own Rs 500 claim on the project; other staff logged Rs 20,000 (direct_expense_total 20,500). His page uses 500, not 20,500, so his commission is overstated by 10% x 20,000 = Rs 2,000 against what Accounts sees. Both ran.
- Suggested fix: Use max(arraySum, direct_expense_total) for restricted roles (or always the server total), and decide one rule for claim status - Approved only, to match the books.

**218. HR Reports labour cost switches to payroll net pay as soon as any payroll exists in the range, dropping all other months**

- Where: `src/pages/HRReports.jsx` line 584
- Example: Range April-December. Payroll was generated only for November (Rs 24,000); time logs for the nine months are worth Rs 2,00,000. Labour cost shows Rs 24,000, so the employee's net benefit and ROI are overstated by Rs 1,76,000.
- Suggested fix: Per month use payroll gross where a Finalized record exists and the time-log estimate otherwise; key payroll docs as employeeId_year_month so duplicates cannot exist.

### TDS, compliance and depreciation (4)

**219. TDS deducted in March is shown as due 7 April; the correct date is 30 April**

- Where: `src/utils/aiAccountant/closeChecklist.js` line 45
- Example: TDS of Rs 5,000 deducted on 25 March 2027. On 10 April 2027 the Year Close calendar shows a red "Deposit TDS for 2027-03 (Rs 5,000) - due 2027-04-07", and the chat close-readiness answer says "Overdue: Deposit TDS for 2027-03". It is not overdue until after 30 April. The TDS Tracker's Deposit By column shows the same 2027-04-07.
- Suggested fix: Special-case March in both places: due = 30 April of the same year. Take the GST return frequency (monthly / QRMP) from organisation settings.

**220. Depreciation ignores the half-year rule: an asset bought in March gets a full year's depreciation**

- Where: `src/utils/aiAccountant/depreciation.js` line 109
- Example: Vehicle bought 12 March 2027 for Rs 10,00,000. Proposal for FY 2026-27: Vehicles @15% = 1,50,000. Correct for tax: 75,000. Profit for the year is understated by 75,000 and the next year's opening WDV is 8,50,000 instead of 9,25,000.
- Suggested fix: Split each asset account's debit entries by date: additions on or after 3 October (under 180 days to 31 March) at half rate. Show the split in the proposal table.

**221. TDS Tracker form keeps 10% when the section changes, and does not recalculate the TDS amount when the rate is edited**

- Where: `src/pages/Accounting.jsx` line 5128
- Example: Pick "194C - Contractor (1%/2%)", type base 1,00,000: TDS Amount fills as 10,000 (10%). If the user then corrects the rate to 2, the amount stays 10,000 and the voucher is posted as "TDS u/s 194C @ 2% ... Base: Rs 1,00,000" for Rs 10,000. Correct: 2,000.
- Suggested fix: Set the default rate when the section changes, recompute tds_amount on rate change as well as base change, and block or warn when tds_amount differs from base x rate by more than Rs 1.

**222. Compliance warnings misfire: "TDS applies" on money received, bill and payment both counted in the yearly total, and the cash limit is beaten by splitting**

- Where: `src/utils/aiAccountant/knowledge.js` line 226
- Example: (1) "received 300000 rent from Zenith Corp for LED wall by bank" gives intent receipt with the warning "TDS u/s 194I applies @ 10%" on our own income; "invoice Zenith Corp 250000 for consulting" gives the 194J warning. (2) A Rs 60,000 bill from Sharma Traders plus its Rs 60,000 payment makes YTD 1,20,000, so a later Rs 5,000 payment warns "194C applies (annual_cap)" when real payments are 65,000. (3) Two cash payments of Rs 9,000 to Ravi on the same day raise no warning (18,000 is over the limit), while a single payment of exactly Rs 10,000 is flagged though it is allowed.
- Suggested fix: Gate the TDS rule loop to payment/purchase/expense/rent/salary intents. Build YTD from expense/purchase legs only, or payments only, skipping reversed entries. Derive cash mode from the legs (credit to Cash / Cash In Hand) instead of a `mode` field, and use `>` for the limit.

### Bank reconciliation and assistant entries (2)

**223. Partner approval of journal drafts can be bypassed three ways**

- Where: `src/pages/Accounting.jsx` line 1655
- Example: Partnership firm. Accountant parks a Rs 1,000 draft; a partner approves it; the accountant opens Edit, changes the amount to Rs 10,00,000 and the debit account, saves, and clicks Post: it posts as 'approved'. Or: create the draft from a template and post it straight away with no approval. Or: press Post instead of Park in the chat. Correct: an edited draft should return to pending, and every route should follow the same gate.
- Suggested fix: On any content edit set approval_status back to 'pending' and clear the approver (enforce in rules: a diff touching entries/date must carry approval_status 'pending'); stamp requires_approval on template drafts; in partnership mode route chat/bank-reco posting through the same approval rule or state clearly that only parked drafts are gated.

**224. Reversals: the chat 'reverse JV-...' command can never find a voucher, and the monthly TDS deposit table still counts reversed vouchers**

- Where: `src/pages/Accounting.jsx` line 2165
- Example: 'reverse JV-0042-2026-27' -> 'Voucher JV-0042 not found' for every voucher the app has issued. A vendor payment with Rs 2,000 TDS posted in December and then reversed with the Reverse button: the TDS Payable card (from the ledger) shows 0, but 'TDS Payable - Monthly Deposit Summary' still lists 2,000 for December to deposit by 7 Jan. For March deductions the table says 7 April; the due date is 30 April.
- Suggested fix: Capture the full voucher number (JV-NNNN-YYYY-YY) and, when only the serial is given, look it up within the current FY and ask if more than one matches; in the TDS table subtract debit legs and skip reversed/cancelled vouchers; use 30 April for March.

### Recurring entries (6)

**225. Posting a template-based or zero-amount rule from the Recurring page posts nothing but marks the runs done and uses up JV numbers (not proven)**

- Where: `src/pages/RecurringEntries.jsx` line 177
- Example: Template schedule due 1 Dec. Because the cron uses the UTC date at 01:00 IST it does not draft that run until 2 Dec, so on 1 Dec the rule sits in Due Now. Post -> amount 0 -> skipped, one JV number consumed (gap in the JV series), toast 'Posted 0 runs', lastRunDate = 2026-12-01. The cron then starts from 2027-01-01 and December's draft is never created. Masked today by the page bug in the first finding.
- Suggested fix: Exclude template_id rules from the manual Post path (or post them through the template), check the amount before taking a voucher number, and only advance lastRunDate to the last run actually posted or deliberately skipped.

**226. Web-side schedule permanently drifts from the 31st to the 28th after the first short month**

- Where: `src/utils/aiAccountant/recurring.js` line 67
- Example: Month-end rule starting 2026-03-31: runs are 31 Mar, 30 Apr, 30 May, … 30 Jan, 28 Feb 2027, 28 Mar 2027, 28 Apr 2027 (ran the helper). Expected 31 Mar 2027 and 30 Apr 2027. Yearly from 2028-02-29 gives 28 Feb every year including leap year 2032. The month is still right, so period totals are unaffected, but the entry dates differ from the server's dates for the same rule (see the server finding).
- Suggested fix: Compute occurrence k as startDate + k periods (clamped), not previous run + 1 period.

**227. A paused or ended rule disappears from the page, and resuming a rule back-posts every run missed while paused**

- Where: `src/utils/aiAccountant/recurring.js` line 182
- Example: Rent rule last run 2026-06-01, paused in June because the office was vacated. partitionRules gives due 0, upcoming 0: the rule is no longer listed anywhere, so it cannot be resumed from the UI. If active is set back to true on 2026-12-19, dueRuns returns 1 Jul, 1 Aug, 1 Sep, 1 Oct, 1 Nov, 1 Dec; Post (or the cron, as six drafts) books Rs 3,00,000 of rent for months when none was payable.
- Suggested fix: List inactive/finished rules in a third section with Resume, and on resume set lastRunDate (or a resumeFrom date) so only runs on or after the resume date are due, or ask the user.

**228. Nightly job uses the UTC date at 01:00 IST, so recurring drafts and scheduled posts happen one day late**

- Where: `functions/index.js` line 91
- Example: At 01:00 IST on 1 April 2027 the job computes today = 2027-03-31 (checked the conversion). A rule due 1 April is drafted at 01:00 on 2 April; a draft with 'Auto-post on 2027-04-01' is posted by the server on 2 April. Entry dates themselves are right (the run date / draft date is used), except a draft with no date, which gets `draft.date || today` = the previous day.
- Suggested fix: Derive today in Asia/Kolkata, e.g. `new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())`.

**229. Browser 'today' is the UTC date: before 05:30 IST new rules, template drafts and {{today}} are dated yesterday**

- Where: `src/utils/aiAccountant/template-vars.js` line 29
- Example: At 02:00 IST on 1 April 2027 builtinValues returned today '2027-03-31', month 'April 2027', fy '2027-28' (ran it on this machine, offset -330). A draft created from a template at that moment is dated 31 March 2027 (FY 2026-27) with a narration saying April 2027 / FY 2027-28; a rule saved with the default start date gets its first run on 31 March. Runs due 'today' are not shown as due until 05:30.
- Suggested fix: Use one local-date helper (getFullYear/getMonth/getDate, as recurring.js toISO already does) everywhere instead of toISOString().slice(0,10).

**230. Duplicate guards in the nightly job are check-then-write, so an overlapping run can create the same draft or post the same draft twice (not proven)**

- Where: `functions/index.js` line 315
- Example: Cloud Scheduler delivers the 01:00 job twice (at-least-once delivery), or an admin calls runRecurringTemplatesNow / runScheduledDraftsNow while the cron is running. Both executions read the rule before either writes lastRunDate, both find no existing draft, both add one: two 'Office rent' drafts for 1 Dec, and 'Post selected' books Rs 50,000 twice. For scheduled drafts the same race posts the JV twice directly.
- Suggested fix: Use deterministic ids with create() (`rec_${ruleId}_${runIso}` for drafts, `sched_${draftId}` for the JV) or a transaction per run; carry recurring_rule_id / recurring_run_date onto the posted JV.

### Partnership accounts (6)

**231. If the close fails and is retried on the same screen, next year's opening capital is credited with the profit twice (not proven)**

- Where: `src/pages/Accounting.jsx` line 2632
- Example: Profit 12,00,000, A due 6,60,000, B 5,40,000. First attempt fails at commit. Second attempt on the same screen writes next-year openings of Capital A 19,20,000 (correct 12,60,000) and Capital B 14,80,000 (correct 9,40,000) with Retained Earnings 0; the 12,00,000 gap is silently absorbed by Opening Balance Equity. The year's own voucher is posted once, so closing capital of year 1 no longer equals opening capital of year 2.
- Suggested fix: Copy the rows before adjusting (`rolloverRows.map(r => ({...r}))` or have computeFyRolloverRows return copies), and check the FY lock before building the batch. Note: the run proved the helper returns the live ledger objects and that two passes double the figure; the adjustment step was copied from the page, and the trigger (a rejected commit followed by a same-screen retry) was not exercised against Firestore.

**232. The admin can switch partnership controls off by changing firm type, which is not protected by the two-signature rule**

- Where: `firestore.rules` line 719
- Example: An admin writes firm_type = 'proprietorship' to settings/organization through the SDK. Every partnership gate in the rules (registry lock, FY-close sign-off, invoice-cancel sign-off, spend threshold, no self-approval) is now off. They rewrite profit shares in settings/partnership, then set firm_type back. No partner signed anything. There is no button for this in the app; it needs a direct write.
- Suggested fix: In the settings rule, when partnershipActive is true, reject organization writes that change firm_type unless dualSigned('partnership_settings').

**233. Partner drawings post straight to the books with no threshold or second-partner approval**

- Where: `src/pages/Partnership.jsx` line 327
- Example: Threshold 50,000. A vendor payment of 50,001 goes to pending for a second partner. A partner who is also admin records a 5,00,000 drawing to themselves: it is posted immediately, Dr Drawings / Cr Bank, with no approval. Two drawings saved in the same millisecond bucket would also share a voucher number.
- Suggested fix: Route drawings above the threshold through the same pending/approve flow (or the journal_drafts approval), and take the number from generateJournalVoucherNumber.

**234. Profit-sharing and interest defaults go against section 13 of the Partnership Act**

- Where: `src/utils/partnershipAppropriation.js` line 114
- Example: Both partners saved with a blank share (stored as 0), profit 10,00,000: A gets 0, B gets 10,00,000; the page says 'sums to 0% — shares are normalised'. Correct default is 5,00,000 each. Loss year of 2,00,000 with capitals 6,00,000 and 4,00,000 at 12%: the app still credits 72,000 and 48,000 interest and enlarges the shared loss, which moves money between partners unless the deed makes interest a charge.
- Suggested fix: If total share is 0, split equally (or block the close); require shares to total 100 on save. Add a registry setting 'interest payable even without profit' and otherwise cap total interest at the available profit. The zero-share case was run; the s.13(c) point is a reading of the rule, shown by the existing loss-year test.

**235. Cash drawings are credited to an account called 'Cash', not the books' 'Cash In Hand'**

- Where: `src/pages/Partnership.jsx` line 332
- Example: Cash In Hand 1,00,000; a 40,000 cash drawing is recorded. Ledger shows Cash In Hand still 1,00,000 and a new account 'Cash' at -40,000. The balance-sheet cash total nets to 60,000, but the Cash In Hand ledger and cash book overstate cash by 40,000.
- Suggested fix: Use 'Cash In Hand' for cash drawings.

**236. A partner's capital account can land under Fixed Assets or Loans on the balance sheet because of letters in their name**

- Where: `src/utils/accounting.js` line 1243
- Example: Capital of 5,00,000 introduced by a partner named Roland Dsouza or Vinod Landge: balance sheet shows Capital 0 and Fixed Assets -5,00,000 (total assets 0, equity 0). For a partner named Sloan Mehta it shows Loans 5,00,000 under liabilities and Capital 0. For 'Asha' it correctly shows Capital 5,00,000.
- Suggested fix: In classifyBsRow, when the chart of accounts gives the account type Equity (or the account has partner_id), classify as capital/drawings before the name-based loan and fixed-asset tests; look partner accounts up by capital_account_id/drawings_account_id.

### Reports that disagree (3)

**237. Reports date range that crosses a closed year counts carried-forward party balances twice**

- Where: `src/pages/Reports.jsx` line 24
- Example: Invoice 1,18,000 dated 10-Feb-2026, unpaid, FY 2025-26 closed and rolled. Reports > Client/Vendor Balance for 01-Jan-2026 to 30-Jun-2026: Net Balance 2,36,000; true balance 1,18,000.
- Suggested fix: For a multi-year range build one snapshot with fyFilter 'all' (rollover rows excluded), or drop fy_rollover opening balances for every FY except the first in the range.

**238. Accounting overview: 'Total Income' and 'Total Spending' include GST and omit operating expenses, so they do not reconcile to the Net Profit beside them**

- Where: `src/pages/Accounting.jsx` line 364
- Example: Invoice 1,00,000 + 18,000, PO 30,000 + 5,400, claims 5,000, salaries 20,000. Tiles: Total Income 1,18,000, Total Spending 35,400, Net Profit 45,000 - but 1,18,000 - 35,400 = 82,600.
- Suggested fix: Feed the tiles from profitAndLoss.revenue and costOfGoodsSold + operatingExpenses, or relabel them as billing/purchase value including GST.

**239. Reports treat only the exact status 'Invoiced' as invoiced, so clubbed invoices fall under Not Invoiced; the Consolidated toggle does not refresh the employee ledger**

- Where: `src/pages/Reports.jsx` line 355
- Example: A project with invoice_status 'Clubbed Invoice' worth 2,36,000 is shown as invoiced in Reports > Client Ledger but is added to the 'Not Invoiced Projects' total in Client/Vendor Project Invoice Details and is hidden by the 'Invoiced Only' filter. Ticking 'Consolidated' leaves the itemised rows on screen while the PDF header says '(Consolidated View)'.
- Suggested fix: Use isProjectInvoiced for the bucket and filter; add isConsolidated to the memo dependencies.

### Server copies and access rules (1)

**240. A debt unpaid for more than three years improves the party's credit band**

- Where: `functions/credit-scoring.cjs` line 244
- Example: Party with two small invoices paid on time and one Rs 5,00,000 invoice never paid. At 1,090 days overdue: score 35, Red, 'Rs 5,00,000 in 90+ arrears (material default)'. At 1,100 days overdue, nothing else changed: 90+ arrears 0, outstanding 0, score 67, Amber. With a longer history of small paid invoices the same party reaches Green.
- Suggested fix: Keep time-barred balances in the forced-Red test (ninetyPlus + timeBarredAmt) and in the overdue and delay factors; treat 'time-barred' as an extra reason, not an exclusion.

### Project to payment flow (3)

**241. Project profit is defined two ways: logistics billed to the client counts as profit on the project page and as a cost for commission**

- Where: `src/utils/helpers.js` line 1231
- Example: Same project: Profit and Loss panel shows 1,05,000; commission and business report use 75,000. With a package price, the logistics lines are no longer billed but are still deducted.
- Suggested fix: Pick one definition. Keep logistics_costs as revenue only and take real costs from expenses and POs; leave reimbursables out of profit on both sides.

**242. Proforma number takes today's financial year, not the proforma date, and the number is used up even if the save fails**

- Where: `src/pages/Projects.jsx` line 1555
- Example: On 2 April 2027 a proforma dated 30 March 2027 is numbered PI/2027-28/0001. If the project write then fails, PI/2027-28/0001 is never stored and the next one is 0002.
- Suggested fix: Use getFYFromDate(proformaForm.date) and write the counter and the proforma in one transaction.

**243. Duplicating a project drops its billing branch, so the copy bills the client's primary GSTIN**

- Where: `src/pages/Projects.jsx` line 1046
- Example: Original is billed to the client's Bengaluru branch (GSTIN 29..., IGST). The duplicate is saved against the Delhi primary GSTIN (07...) with CGST+SGST unless the user notices and reselects the branch.
- Suggested fix: Copy party_company_id, name, GSTIN and address in handleDuplicate.

### Backup, restore and import (4)

**244. Re-running the 'safe and idempotent' employee-pay / inventory-rate backfill overwrites newer pay and rates with old values left on the base docs**

- Where: `functions/index.js` line 2549
- Example: Employee base doc still has hourlyRate 150 (backfill done, scrub not yet). Promotion saved: employee_pay has 200 with a two-step history. Backfill is clicked again: employee_pay is back to 150 with one history row. 200 hours of payroll is then 30,000 instead of 40,000. Inventory: base rate_per_day 5,000, edited to 6,500 in the sibling, backfill again -> 5,000.
- Suggested fix: Backfill only fields the sibling does not already have (or only when the sibling does not exist), and scrub in the same run.

**245. Exact-mode wipe of a large collection times out in the browser after 70 s; the collection is then skipped and left wiped (not proven)**

- Where: `src/pages/AdminTools.jsx` line 376
- Example: A tenant with 60,000 audit_logs (or timeLogs / inventory_movements) runs an Exact restore. 'Wiping audit_logs' fails with deadline-exceeded at 70 s; the 60,000 rows from the file are skipped; the server finishes deleting. Result: the audit trail (or the time logs payroll is computed from) is empty, with only a line in the error list. If a chunk of tax_invoices or journal_entries fails after the wipe, that collection is left with only the earlier 300-doc chunks while counters and the other books are restored in full.
- Suggested fix: Pass `{ timeout: 540000 }` to httpsCallable for restore calls; on a failed wipe or chunk stop and retry that collection rather than skipping it; write first and delete the leftovers afterwards instead of wipe-then-write.

**246. Overwrite restore leaves direct_expense_total stale for expenses added after the backup**

- Where: `functions/index.js` line 2832
- Example: Project has one expense of 10,000 at backup time (total 10,000). A 5,000 expense is added afterwards (total 15,000). Overwrite restore: both expenses are still there but the project shows direct_expense_total 10,000. A coordinator's commission estimate is based on costs 5,000 too low until some expense on that project is next edited or 'backfillProjectExpenseTotals' is run.
- Suggested fix: Run the backfillProjectExpenseTotals logic at the end of every restore.

**247. Project backfill and scrub callables can lose money when a base doc and its sibling disagree (not proven)**

- Where: `functions/index.js` line 2692
- Example: (a) A new 20,000 item is appended to a project whose older item (1,00,000) is already stripped on the base doc; the admin clicks Backfill before the trigger has processed that write. The sibling's older item loses its rate and amount for good: project revenue 2,70,000 instead of 3,70,000 (without the backfill in between the trigger gives 3,70,000). (b) package_cost is changed from 2,50,000 to 3,00,000 and the trigger invocation for that write fails; Scrub then deletes package_cost from the base doc because a sibling exists, and the sibling still says 2,50,000. Both need unlucky timing or a failed trigger.
- Suggested fix: Pass the existing sibling data into buildProjectFin in the backfill; in the scrubs, compare each field with the sibling and skip the doc when they differ.

### Deleting or renaming clients, vendors, employees (5)

**248. Changing a party's type between Client and Vendor hides one side of their history on the public ledger while the books and portal keep it**

- Where: `src/pages/PublicLedger.jsx` line 98
- Example: Not run (page code). Party created as Client: invoices 1,18,000, receipts 50,000, books 68,000 Dr. Type is changed to Vendor (for example after they start supplying equipment, instead of choosing Both). Public ledger link now shows no invoices or receipts and a nil balance (plus any journal rows); the portal still shows 68,000 outstanding; Accounting still shows 68,000 Dr; no further receipt can be recorded from the Finance dropdown.
- Suggested fix: When transactions of the other side exist, only allow the change to 'Both'. Alternatively drive the public ledger from the records that exist rather than from the type flag.

**249. Editing a receipt, vendor payment or payout whose client, vendor or employee was deleted crashes without saving**

- Where: `src/pages/Finance.jsx` line 134
- Example: Not run (page code). Client deleted; its 50,000 receipt remains in Finance. Click Edit, change the reference, Save: TypeError 'Cannot read properties of undefined (reading id)', no toast, nothing saved. The record can only be deleted, not corrected.
- Suggested fix: Guard the lookup and fall back to the stored id and name on the record, or show a clear message.

**250. Payroll register for past months is built from currently active employees, so marking someone Inactive or deleting them removes their finalized pay from earlier months**

- Where: `src/pages/HRPayroll.jsx` line 40
- Example: Not run (page code). April payroll finalized for 5 staff, total net 1,50,000. In May one employee (net 30,000) leaves and is set Inactive or deleted. Reopening April now shows 4 rows and total net 1,20,000, and the exported register matches the reduced figure.
- Suggested fix: For the selected month list the union of active employees and every employee id that has a stored payroll row for that month.

**251. Add Account allows a second account with the same name as a system head, which overrides the system head's type**

- Where: `src/pages/Accounting.jsx` line 977
- Example: Run: chart has system 'Sales Revenue' (Income); a second 'Sales Revenue' with type Liability is added. One invoice 1,00,000 + 18,000: P&L revenue becomes 0 and 1,00,000 appears under other liabilities.
- Suggested fix: Reject a new account whose name (case-insensitive, trimmed) already exists; when building coaByName prefer the isSystem doc.

**252. GSTIN uniqueness is checked only against the clients the current user can see, so two managers can each hold a party with the same GSTIN**

- Where: `src/pages/Clients.jsx` line 566
- Example: Not run (page code). Manager A owns 'Acme Events' with GSTIN 27ABCDE1234F1Z5. Manager B creates 'Acme Events Pvt Ltd' with the same GSTIN; the check passes. Invoices and receipts for one legal entity are now split across two party accounts (for example 1,18,000 due on one and a 50,000 advance on the other), and GSTR-1 lists the same GSTIN under two names.
- Suggested fix: Enforce uniqueness server-side (callable or trigger that checks all clients and branches), or keep a gstin-index collection written in the same transaction.

### Entries made by the assistant (4)

**253. Expense rejected through the assistant is saved as 'Rejected' with rejection_reason: it disappears from the approval tabs, shows no reason, and can never be re-opened**

- Where: `src/utils/assistant/writeOps.js` line 70
- Example: Admin rejects Ramesh's 5,000 claim in the assistant with reason 'no bill'. Repro run: doc becomes status 'Rejected', rejection_reason 'no bill', no disapproved_reason; asking the assistant to approve again answers 'No pending expenses for Ramesh Kumar'. On the Expenses page the claim is in none of the three approval tabs, Ramesh sees a red 'Rejected' badge with no reason, and nobody can reverse the decision if the bill turns up; he must file a new claim. The reverse mismatch also exists: the assistant's 'Expense breakdown' prints `Rejected` from byStatus.Rejected only, so claims disapproved on the page show as Rejected 0.
- Suggested fix: Write status 'Disapproved' with disapproved_reason / disapproved_at, exactly as the page does. Migrate existing 'Rejected' expense docs.

**254. Assistant lets a project go straight from Confirmed to Completed, which the Projects page forbids**

- Where: `src/utils/assistant/executor.js` line 994
- Example: Project 'Concert Aug' is Confirmed, package 1,00,000 + 18% GST, event dates 10-12 Jan 2027. Manager types 'complete project Concert Aug' and confirms. Repro run: card 'Confirmed -> Completed', status saved as Completed, and the books gain a Non-Invoiced Sales entry of 1,00,000 dated 2027-01-12 (FY 2026-27) for an event that has not happened. On the page the same move is rejected with 'Invalid transition: Confirmed -> Completed'.
- Suggested fix: Share PROJECT_STATE_TRANSITIONS between the page and the executor (move it to a util) so both enforce the same state machine.

**255. In an active partnership firm the assistant can never approve an expense: the rules require approved_by, which it does not write**

- Where: `src/utils/assistant/writeOps.js` line 48
- Example: Partnership firm, registry enabled, threshold 50,000. Admin types 'approve expenses of Ramesh Kumar' for a 2,000 claim and confirms -> toast 'Access denied for this action.' although the same admin can approve it on the Expenses page. The card had shown the Confirm button as available. Nothing wrong is saved.
- Suggested fix: Stamp approved_by = current employee id (fixes this and the audit-trail gap in the first finding) and pre-check partner_approval_status so the card can explain why an item is skipped.

**256. Payment card keeps Confirm disabled until mode and date are changed, although both show values; the default date is the UTC date**

- Where: `src/components/AppAssistant.jsx` line 153
- Example: Accountant receives a bank transfer today and types 'record payment from ACME Pvt Ltd', enters 50000. Confirm stays greyed out with 'Fill: mode, date'. To proceed they must pick another mode and another date and then come back; a user who simply picks 'Cash' to unlock the button books the receipt to Cash In Hand instead of Bank. Run at 01:30 IST on 1 April 2026: the pre-filled date is 2026-03-31, which is FY 2025-26, while the local date is 1 April (FY 2026-27).
- Suggested fix: Seed the message's slots with action.defaults when the card is created (or treat defaults as filled), and build the default date from local time as dates.js does.

### Attendance hours to payroll (4)

**257. HR penalties are dated by when they are typed in, so they hit the wrong month or miss payroll altogether**

- Where: `src/pages/HRAttendance.jsx` line 184
- Example: 120-minute penalty for an offence on 29 June, entered on 2 July: June gross stays Rs 900 for that day's shift, and Rs 200 is taken from July instead; if the rate rose on 1 July to Rs 120 the deduction becomes Rs 240. Or: June payroll is generated on 30 June at noon and the penalty is entered that evening; it is dated June, the June row is already stored, July does not include it, so it is never deducted.
- Suggested fix: Add an offence/effective date to the penalty and select by it; when the target month already has a payroll row, show it as stale or carry the penalty to the next open month explicitly.

**258. Paid leave is inside gross pay but is not saved on the payroll record or shown on the payslip, Excel or PDF**

- Where: `src/pages/HRPayroll.jsx` line 204
- Example: June: 10 h worked at Rs 100, 2 approved Casual days. Payslip shows Net Hours 10 h, Hourly Rate Rs 100, Gross Pay Rs 2,600. Rs 1,600 of it cannot be traced on any document or in the stored record, so the payslip, Payroll Excel and HR Reports Payroll Summary all show a gross that does not equal hours x rate, and a later reader cannot tell leave pay from an error.
- Suggested fix: Store paidLeaveDays and leavePay on the payroll document and print them as their own line on the payslip and as columns in the exports.

**259. A check-in in the last second of a month is paid in neither month**

- Where: `src/pages/HRPayroll.jsx` line 37
- Example: Check-in stamped 30 June 23:59:59.500, checkout 1 July 08:00 (8 h). June payroll: 0 h. July payroll: 0 h. HR Reports Hours Summary for June shows the 8 h. Rare (one second a month) but the shift is then unpaid with no warning.
- Suggested fix: Compare with a half-open range (d >= monthStart && d < first day of next month), or match on getFullYear/getMonth as the reports do.

**260. Daily Report and the attendance date filter file shifts by UTC date, so a shift starting between midnight and 05:30 IST lands on the previous day, and in a different month from payroll at month end**

- Where: `src/pages/DailyReport.jsx` line 31
- Example: Crew checks in at a site at 02:00 IST on 1 July (stored 2026-06-30T20:30Z). Daily Report shows the shift and its manpower cost under 30 June and not under 1 July; the attendance log's date filter for 1 July does not find it; payroll pays it in July. A shift-request log for the same time appears under 1 July.
- Suggested fix: Derive the day key from local date parts of new Date(checkIn) everywhere, and store shift-request times as ISO strings (new Date(value).toISOString()) on save.

### Dates and year boundaries (4)

**261. A manual opening balance stores a year label and a separate date that need not agree, and is saved with no lock check**

- Where: `src/pages/Accounting.jsx` line 1124
- Example: On 19 Dec 2026 add an opening balance for FY 2025-26, Bank Dr 5,00,000, leaving the date as offered. The FY 2025-26 books contain a row dated 2026-12-19 tagged 2026-27, after every transaction of that year, so the bank ledger runs without its opening figure until the last line; the row is absent from the FY 2026-27 view although dated in it. It is accepted even if 2025-26 is locked. The two manual rows in the 9 Aug 2026 backup happen to agree.
- Suggested fix: Derive the date from the chosen year (1 April) or validate that it falls inside it; add the lock check.

**262. Invoice due date is filled only when the date box is edited, and the Overdue badge ignores payments**

- Where: `src/pages/TaxInvoices.jsx` line 891
- Example: Create an invoice and keep the offered date: it is saved with no due date unless typed by hand, so it never shows Overdue and is left out of the Dashboard's 60-day overdue count. Pick the date first and then a Net 15 client: the due date stays on the 45-day default. An invoice paid in full still shows Overdue once its due date passes. Between midnight and 05:30 IST an invoice due yesterday is not yet flagged.
- Suggested fix: Compute the due date whenever date or client changes and at save if empty; decide overdue from the outstanding balance and the local date.

**263. A full timestamp in a date field falls in different financial years on the browser (IST) and the server (UTC) (not proven)**

- Where: `src/utils/helpers.js` line 389
- Example: A PO of 1,00,000 + 18,000 GST with date '2026-03-31T19:30:00.000Z': the browser books put the 1,00,000 cost in FY 2026-27, the server digest (run under UTC) puts it in FY 2025-26. A penalty applied at 01:00 IST on 1 April is listed as 31-03 but deducted in April's payroll. The 9 Aug 2026 backup has no timestamp in any PO, payment, expense or invoice date, so this is latent for the books today.
- Suggested fix: Reduce any date value to its first 10 characters (or to the IST calendar day) before deriving month or FY, in both copies.

**264. Accounting year selector can read 'All Years' while the figures are for the current year only**

- Where: `src/pages/Accounting.jsx` line 264
- Example: Early April 2027, before anything is dated in 2027-28 and with FY 2026-27 not yet closed: the header shows 'All Years' but P&L, balance sheet and ledgers are filtered to 2027-28 and are almost empty. A year whose only activity is completed projects or POs cannot be selected at all, nor chosen in the opening-balance form.
- Suggested fix: Always add the current FY, and the FYs of project end dates and PO dates, to fyOptions.

### Rounding and numbers stored as text (5)

**265. A payment amount stored as text is read four ways: full value, 1, 0 or NaN — the reminder job then emails a fully paid client for the whole invoice (not proven)**

- Where: `functions/index.js` line 1430
- Example: Invoice SI-1 for 1,18,000, one payment stored as '1,18,000'. Run results: reminder job (real source lines) -> not skipped, subject 'Payment reminder — Rs. 1,18,000.00 outstanding'; portal summary -> received 0, outstanding 1,18,000; books journal -> receipt of 1.00 (party still owes 1,17,999); getProjectPaidToDate / ledger-basis summary -> 1,18,000 received, outstanding 0. Other values: '₹500' -> toNum 500, books 0, page totals NaN; '12abc' -> toNum 0, books 12; '11800.50 ' and 1e21 agree everywhere; -500 is accepted as a negative receipt by all readers.
- Suggested fix: Use one coercion (toNum) for every reader of amount fields — at minimum the server sites in functions/index.js (1430, 1536, 1603-1624) and accounting.js round2 inputs — and have DataPortal import reject or convert non-numeric money fields.

**266. Project money stored as text: the grand total reads it with toNum, the GST breakdown and the books with parseFloat, and the package test with `> 0` (not proven)**

- Where: `src/utils/helpers.js` line 113
- Example: Run results. Item {amount '1,00,000', gst_amount '18,000', total '1,18,000'}: grand total and client ledger 1,18,000; getProjectGST 18; breakdown and books sales row taxable 1 + GST 18 = 19. package_cost '50,000' with items worth 94,400: client ledger 94,400 (package ignored), books 50 + 9 = 59. Reimbursables '1,600' and '₹500': total 2,100, ledger shows one row of 1 and outstanding 1. resolveSalesGst/resolvePurchaseGst on '1,00,000' return 0. package_cost_gst '' on a lump-sum package: helper grand total 0, books 1,00,000.
- Suggested fix: Coerce once with toNum at the top of getProjectGSTBreakdown, getProjectRevenue, getProjectGST, sumLogisticsRecord and the clientBilling row, and test the package with `toNum(project.package_cost) > 0`; mirror in the two server ports.

**267. Client ledger link and quote-approval page default a missing package GST rate to 0%; the app, portal and books default it to 18% (not proven)**

- Where: `functions/index.js` line 1754
- Example: Lump-sum project with package_cost 1,00,000 and no package_cost_gst field (older or imported record), no items. Run with the real pickLedgerProject text: served package_cost_gst = 0; public ledger row 1,00,000; in-app ledger row, portal and books 1,18,000. The quote-approval link shows 'GST @ 0%' and a total of 1,00,000 for a quote the office sees as 1,18,000.
- Suggested fix: Pass the field through unchanged (`d.package_cost_gst ?? null` / omit when absent) so the single default in getProjectGSTBreakdown applies.

**268. Journal-voucher and opening-balance amounts stored as text are kept by the books (as their leading digits) but dropped from the client's ledger link and portal (not proven)**

- Where: `functions/ledger-project.js` line 62
- Example: Run results: voucher legs debiting 'Party: Acme' with amounts '1,18,000' and '12abc' -> books party debit 13.00 (1 + 12); projectPartyJournalRows returns no rows, so the ledger link and portal show nothing. Opening balance '2,50,000' Dr -> books 2.00; projectOpeningBalance returns null. Correct: 1,18,000 and 2,50,000 in both.
- Suggested fix: Use the same tolerant coercion (toNum) in ledger-project.js and in accounting.js for journal and opening-balance amounts.

**269. 'Paid or not' is decided with different cut-offs (0.01, 0.5, 1) and against different amounts on different screens**

- Where: `src/pages/Projects.jsx` line 205
- Example: Client owes 0.75 on a 1,18,000 invoice (run): ageing report lists the client as outstanding, portal tile turns amber, reminder job treats it as settled, Projects shows the 'Paid' step. Separately: invoice agreed at 1,10,000 for a 1,18,000 project and paid in full — the Projects step never reaches 'Paid' and the bell shows 'Unpaid: 8,000 outstanding', while the client ledger is nil; the same happens when the receipt was saved with project 'general'.
- Suggested fix: One shared isSettled(balance) helper with one tolerance, and compare receipts against the invoice's final_amount (client-level, as clientBilling does) rather than the project quote.

### Double saves and offline saves (2)

**270. Queued or stale writes are applied on reconnect with no state check: an offline 'Approve' overwrites an online 'Disapprove', and stale forms overwrite newer figures**

- Where: `src/pages/Expenses.jsx` line 253
- Example: Manager approves a Rs 8,000 expense while offline. Meanwhile the accountant disapproves it (reason: duplicate bill). Manager reconnects: status becomes Approved, disapproved_reason still on the doc, and Rs 8,000 posts to Expense and to the employee's payable. Or: employee corrects his pending claim from 500 to 5,000 after the approver opened it; the approval lands on 5,000. Or: PI edited offline, on reconnect the project's purchase_orders array is replaced by the pre-flight copy and a PO raised by a colleague in between disappears from the books.
- Suggested fix: Use transactions (or rules comparing against resource.data) for status changes: approve only from Pending/Clarification and only if amount equals the amount shown; write only changed fields on edits; fix the clarification rule branch; add try/catch with an error toast.

**271. Zero and negative amounts are accepted on receipts, payouts, vendor payments, advances and expenses, and the rules do not validate amounts at all**

- Where: `src/pages/Finance.jsx` line 141
- Example: Ran buildAccountingSnapshot with a receipt of -5,000 against an 1,18,000 invoice: Bank -5,000, client account 1,23,000, trial balance still 'balanced', only the advisory 'no negative amounts' check trips; client ledger received -5,000 / outstanding 1,23,000; getProjectCommission gives paidFraction -0.042 and commission -423.73 (negative commission). A negative vendor payment is a hidden refund that also skips partner approval whatever its size. A NaN amount posts as 0 with no warning.
- Suggested fix: Require a finite amount > 0 with at most 2 decimals in every form and in the rules; record refunds through an explicit refund / credit-note flow; warn when a receipt or payment exceeds the open balance.

### Statements and exported files (4)

**272. Tally sheet labels most sales, purchases and cash/bank payments as 'Journal', includes zero-amount lines, and includes unbilled accruals, rolled-over openings and closing entries that would be double-counted on import**

- Where: `src/utils/accountingExports.js` line 41
- Example: Ran the real export on a small FY 2026-27 set. Output rows: 'Journal' OLD-9 Dr Party: Gamma / Cr Sales Revenue 50,000 and Cr Output GST Payable 9,000 (a sale); 'Journal' PO-1 Dr Purchase Expense 20,000 and Dr Input GST Credit 3,600 (a purchase); 'Journal' pay1 Dr Salary Expense / Cr Bank 30,000 and adv1 Dr Employee: Ravi / Cr Cash In Hand 5,000 (Tally by default refuses cash/bank ledgers in a Journal voucher); 'Sales' SI-2 Cr Output GST Payable amount 0; 'Journal' Project-Gamma Launch Dr Party: Gamma / Cr Non-Invoiced Sales Revenue 2,00,000 (disappears and is replaced by a Sales voucher once invoiced, so an earlier import leaves it behind); 'Journal' 2026-27_Bank Dr Bank / Cr Opening Balance Equity 75,000 (rollover opening, doubles a balance Tally already carries forward). Sheet total 6,34,800.94 equals the trial-balance total, so the sheet itself is internally consistent.
- Suggested fix: Map every source to a Tally type (Sales, Purchase, Receipt, Payment, Contra, Credit Note, Debit Note, Journal) using the accounts involved; skip zero-amount lines; put accruals, openings and closing entries on a separate, clearly labelled sheet or exclude them from the import sheet.

**273. Trial balance is reported two ways: tab, PDF and Excel total gross turnover, the chat answer totals closing balances; the PDF has no balance column**

- Where: `src/pages/Accounting.jsx` line 2315
- Example: One invoice 1,00,000 + 18,000 GST, fully received. Ran the snapshot: Trial Balance tab / PDF / Excel totals 2,36,000 Dr and 2,36,000 Cr; chat 'trial balance' answer computes 1,18,000 and 1,18,000. In the PDF the party row prints Debit 1,18,000.00 and Credit 1,18,000.00 with nothing saying the balance is nil; the Bank row of a busy year prints two turnover figures and no balance.
- Suggested fix: Print closing balances in the Dr / Cr columns of the PDF (turnover can be extra columns) and total those, and make the tab header, Excel total row and chat answer use the same closing-balance totals.

**274. Running balance in the ledger Excel sheet and on the Ledger tab is accumulated without rounding, giving values such as 180.19999999999993 and a 'Cr' side on a nil balance**

- Where: `src/utils/accountingExports.js` line 25
- Example: Party opening 1,180.30 Dr, receipts 1,000.10 and 180.20. Ran the real export: sheet rows show Balance 180.19999999999993 Dr, then 5.684341886080802e-14 with Side 'Cr'. Trial balance for the same account: 0 Dr. Ledger PDF rows: 180.2 then 0. On screen the last row shows 0.00 Cr in red.
- Suggested fix: Round the running total to paise at each step (as buildRunningLedger does) and treat an absolute value under 0.005 as nil Dr; reuse buildRunningLedger for the screen and the sheet so all three outputs agree.

**275. Public party ledger and employee statement exports write 'Balance Carried Forward' rows as real amounts, so the exported amount columns no longer add up to the closing figure or the summary**

- Where: `src/pages/PublicLedger.jsx` line 289
- Example: Party ledger, all years: FY 2025-26 invoice 1,00,000; FY 2026-27 receipt 1,00,000. Exported rows: Debit 1,00,000 (invoice), Debit 1,00,000 (carried forward), Credit 1,00,000; column totals give 1,00,000 Dr while the Balance column and the true position are nil. Employee statement, FY 2026-27 selected, with 3,00,000 paid last year and 1,00,000 this year: summary box and PDF header say Payments Received 1,00,000; the sheet's Amount column adds to 4,00,000 and Running Total ends at 4,00,000.
- Suggested fix: In the 'all years' file omit carried-forward rows (or leave their Debit / Credit cells empty and show only Balance); for the employee statement restart the running total each year or label the brought-forward row as memo and exclude it from the Amount column.

## What each reviewer did not cover

- **Books engine:** Not examined in depth (other areas or out of time): depreciation and TDS compliance logic (src/utils/aiAccountant/depreciation.js, compliance.js), bank reconciliation matching and booking, recurring entries, the AI accountant parser/validator, GST return tables (GSTR-1/2/3B) beyond noting their inputs, PDF generators, accountingExports.js, buildBooksDigest/queries content, booksAudit and closeChecklist, payroll computation in HRPayroll.jsx (noted only that finalized payroll never posts; salary reaches the books solely through payouts on payment date, and payroll deductions are never booked), partnership appropriation maths, credit scoring, PublicLedger/PublicEmployeeLedger and Finance.jsx balance formulas (seen to differ from the books: Finance employee balance counts salary payouts and pending expenses; client ledger debits unbilled work including GST and un-invoiced reimbursables, which the books do not), invoice numbering concurrency, and the reimbursable-on-invoice GST scaling in TaxInvoices.jsx:472 (reimbursable added to the final amount is split as if tax-inclusive). The full existing test suite was not re-run; only my own repro files were executed. Findings 4 and 14 rest on reading page/loader code that cannot be imported into a test.
- **Sales invoices:** Not examined: functions/books-digest.cjs and functions/client-billing.cjs line by line (relied on the existing parity tests; the package flat-rate GST is assumed to be mirrored in the server port but I did not open it), the onProjectWritten trigger and whether a save made before project_financials has loaded can produce a zero-value invoice, PublicLedger/portal pages, the proforma invoice and challan flows, HSN summary and GSTR-3B computation beyond how they read tax invoices, credit/debit note posting, Finance.jsx payment recording, and the WhatsApp/assistant readers of tax_invoices. I did not test the Firestore rules in the emulator; the statements about what the rules accept or reject come from reading firestore.rules. Nothing was checked against live data, so I cannot say how many existing invoices are affected by each issue.
- **Purchases and vendors:** Not examined: the Cloud Function that feeds the public ledger and vendor portal (functions/ledger-project.js, functions/index.js) beyond a grep; the onProjectWritten mirror of purchase_orders/vendor_allocations into project_financials and whether concurrent PO writes can lose data; firestore.rules for purchase_invoices/vendor_payments beyond the FY-lock section; BusinessReport.jsx, Analytics.jsx, DailyReport.jsx and clientPdf.js outsourcing figures (only confirmed they call getEffectivePOCost without the PI list); DocumentsHub.jsx; bank reconciliation matching of vendor payments; TDS on vendor payments (194C/194J) and debit notes to vendors (other areas); the AI invoice extraction itself (aiParse.js). No live data was inspected, so how many existing records hit each case is unknown.
- **GST returns:** functions/books-digest.cjs (server copy of accounting.js) — not compared for GST figures; parity belongs to another area. E-invoice / IRN generation (handleGenerateIRN) and e-way bill logic. Tax invoice PDFs (src/utils/pdf/taxInvoicePdf.js) — whether the printed rate-wise table equals the stored gst_breakup. The AI-chat posting path (nlu.js sales/purchase intents that post to Output/Input CGST/SGST/IGST through manual journals): such entries hit the GST ledgers but are not in GSTR-1/2, which is a likely further source of ledger-vs-return differences that I did not trace. Reverse charge, TDS/TCS under GST, advances received, exports/SEZ and composition/UIN buyers — the code has no handling for these, so they were not assessed beyond noting the JSON sections are hard-coded to zero. The exact current GSTN JSON schema (for example the 2025 split of the HSN table into B2B and B2C) was not checked against an official schema file, since no network access was allowed.

Seen but outside this area, worth a look by the invoicing reviewer: (1) with 'Include Client Reimbursable Expense' ticked, the invoice total is raised by the reimbursable amount and then scaled, so GST is carved out of the reimbursable rather than added or excluded (TaxInvoices.jsx:396 and 472-474); (2) firestore.rules make cgst/sgst/igst amounts immutable on update while the edit path in TaxInvoices.jsx recomputes them, so an edit that changes the amount may be rejected; (3) if the organisation settings read fails or the org GSTIN is blank at save time, the invoice is stored as IGST (TaxInvoices.jsx:424 and 439).
- **Client and vendor balances:** Not run against live data: I did not check how many real clients, vendors or invoices are hit by each finding. The Razorpay reference_id uniqueness rule is from memory of Razorpay's behaviour, not tested. Findings on React pages (Clients dashboard, Finance vendor project list, FY-lock gaps, pending/rejected payments, company tiles) are from reading the code, not from running the pages.

Not reviewed in my area: functions/credit-scoring.cjs and the platform credit-score functions; DataPortal bulk import of payments (possible duplicates); bank reconciliation booking and the AI-accountant chat posting receipts as journals (only noted that such journals reach the ledger and portal but not the reminders or dashboard); functions/books-digest.cjs beyond the helpers client-billing.cjs imports (parity is test-guarded); PublicReimbursable page; NotificationBell and Projects per-project paid figures; the PDF layout parts of PublicLedger and clientPdf.js. GST treatment of reimbursables when scaled into an invoice, package revenue rules in the books, and FY-close mechanics belong to the invoicing/GST and books areas and were only touched where they change a party balance.
- **Journals and year-end closing:** Not run: anything needing the Firestore emulator or a browser, so findings 3, 6, 7, 8, 9, 10, 11 and 14 are from reading the code (finding 3 is backed by the repo's existing rules test for locked-year updates). Not read in my area: the rest of Accounting.jsx outside the functions listed (GST report maths before line 836, TDS tracker tab, P&L/BS/ledger rendering, chat query handlers), BankReconciliation.jsx beyond markReconciled, DataPortal.jsx import (admin bulk import writes journal_entries/opening_balances with no lock, not traced in detail), HRPayroll.jsx, Projects.jsx money edits (only confirmed there is no lock check), Finance.jsx internals, Reports.jsx use of fiscalYearClosings, src/utils/partnership.js computeAppropriation maths, depreciation proposal, tests/close-checklist.test.js contents. Belongs to other areas and only touched in passing: sales/purchase book derivation and outsourcing cost tiers in accounting.js (lines 566-1000), tax-invoice numbering and immutability, GST split logic, P&L clamp presentation, payroll.
- **Expenses, advances and payroll:** Not read: the remaining render-only parts of Expenses.jsx (tracker table, payments view, edit modal markup) and Employees.jsx (ID card PDF, statement link modal); HRAttendance/HRPortal/Dashboard check-in/check-out and auto-close logic (how hours and geo penalties get onto a time log) beyond confirming penalties are not double-counted; HRLeaves approval flow; DataPortal import of payouts/advances/expenses; the AI assistant and WhatsApp paths that can create payouts, advances or employee journal legs (src/utils/assistant/writeOps.js, src/utils/aiAccountant, functions/whatsapp.js); Partnership page handling of above-threshold expenses. Not checked against live data: whether any employee actually lacks rate history, whether a partner-role user exists, or how many payouts are untyped. Client-side reimbursable billing (clientBilling.js / client-billing.cjs), payment status handling in the books, and project revenue helpers belong to other areas and were only read where commission depends on them.
- **TDS, compliance and depreciation:** Not examined: src/utils/aiAccountant/analyst.js, orchestrator.js (beyond the TDS hint), learning.js, party.js, reconcile.js, recurring.js; the Excel/Tally export of ageing (accountingExports.js); statementsPdf.js beyond confirming it prints the same TDS lines; PublicLedger.jsx TDS rows; tests/depreciation.test.js, compliance.test.js and books-audit.test.js beyond their opening cases. Payroll TDS (section 192 computation from salary structure) was not found in this area's files and was not searched for elsewhere. Firestore rules for journal_entries / journal_drafts were not read. Asset disposal: there is no disposal handling in the depreciation proposer at all; I did not build a scenario for it. The legal figures in the thresholds and due-date findings come from my own knowledge of Indian tax law (Finance Act 2025 limits, Rule 30, s.40A(3)); I am confident of those, less so of the Income-tax Act 2025 section renumbering from 1 April 2026, and a CA should confirm before the table is changed. Findings that touch other areas only in passing (FY-filtered views lacking opening balances until rollover, reversal vouchers dated today, party identity on manual journals generally) were reported only where they change a TDS, depreciation, ageing or audit figure.
- **Bank reconciliation and assistant entries:** Not read: functions/index.js wiring of the AI callables (auth, budget, model call), functions/books-digest.cjs and client-billing parity, src/utils/aiAccountant/party.js internals, queries.js beyond the GST/TDS answers, recurring.js / RecurringEntries.jsx, analyst.js, booksAudit.js, closeChecklist.js, depreciation.js, the existing tests' expectations (only skimmed reconcile.test.js for import style). Firestore rules were read, not executed (no emulator), so the 'accountant cannot park' finding is from reading. No React page was run; UI behaviour (double click, tabs) is from the code.

Leads outside my area, for whoever covers them:
1. FY close looks double-counted in the ledger. closeFinancialYear writes a journal voucher with source 'fy_closing' (src/pages/Accounting.jsx:2523-2534) AND stores the same transferEntry on the fiscal_year_closings doc (line 2590). buildAccountingSnapshot posts both: journal vouchers at src/utils/accounting.js:1081-1100 (no filter on source) and transferEntry at 1102-1119. In a quick run with a 1,00,000 profit and one closed year, the ledger showed Profit And Loss Closing 2,00,000 Dr and Retained Earnings 2,00,000 Cr. Needs confirmation by the FY-close reviewer.
2. 'GST at a glance' cards (src/pages/Accounting.jsx:3142, 3147) read only 'Output GST Payable' and 'Input GST Credit', while purchase invoices and AI entries with known GSTINs post to Output/Input CGST, SGST, IGST; the third card (net) includes all of them, so the three cards may not tie.
3. In the double-count run the party showed as two separate 'Party: Acme Corp' ledger rows (one from the Payments record keyed by id, one from the journal voucher keyed by name) when partyAccounts was not supplied; worth checking with real party_accounts data.
- **Recurring entries:** Nothing was executed against Firebase, so the server findings (cron timing, closed-FY bypass, overlapping runs) rest on reading the code plus the extracted pure functions; the three findings about postRule behaviour are from reading only, because the page bug in the first finding currently stops that code from running at all.

Not examined: the rest of functions/index.js beyond the scheduler/recurring parts; the VirtualAccountant chat UI (whether its preview card makes a wrong parsed date obvious before posting); parseDateRange was read but not probed for defects (it only drives assistant queries, not postings); getFYFromDate's use of `new Date('YYYY-MM-DD')` with local getters (correct in IST, wrong west of UTC) belongs to the general helpers area; the journal_drafts approval workflow and partnership rules; projectRuns has no caller in the app. tests/_audit still contains other auditors' files (journals-fy-close, partnership, purchases-vendors, tds-compliance) which I left untouched; mine (recurring-entries-repro.test.js) is deleted.
- **Partnership accounts:** Not run: firestore.rules against the emulator (the rules findings are from reading; tests/partnership-rules.test.js and tests/partnership-consent.test.js were not read line by line). functions/books-digest.cjs was only checked for the vendor-payment and closing-transfer lines, not compared end to end with accounting.js. Not examined: HRPayroll.jsx (only confirmed payouts post to Salary Expense and nothing excludes partners), TaxInvoices.jsx invoice-cancel sign-off beyond its request id, the partner-approval branch for expenses in the rules, AdminTools FY-lock screen.

Leads that belong to the year-end close area rather than partnership: (1) the closing transfer being posted twice (reported above only for its effect on a partnership balance sheet); (2) net profit used for the transfer excludes P&L accounts sitting on the wrong side, so that residue is never given to partners and ends up in Opening Balance Equity next year; (3) rollover opening-balance document ids are built from the account name with non-alphanumerics replaced by '_', so two partner accounts whose names differ only in punctuation or are written in a non-Latin script of the same length would overwrite each other; (4) closing a year whose previous year was never closed gives zero opening capital and therefore zero interest. Also not pursued: account-code allocation in Partnership.jsx nextCoaCode, which can hand the same code to a partner's capital and drawings accounts or fall into a random code once a firm has about ten partners.
- **Reports that disagree:** Not checked: functions/books-digest.cjs and functions/client-billing.cjs line by line (I relied on the stated parity; findings 1 and 7 should apply to the server copy but I did not run it); getPortalData and reminder functions; src/pages/PublicLedger.jsx beyond a grep; src/pages/DailyReport.jsx, Commission.jsx, HRReports.jsx, Finance.jsx; src/utils/accountingExports.js (Excel/Tally/GSTR JSON); projectPdf.js quotation, tax-invoice and proforma sections; Reports.jsx chart rendering. Not verified against live data: how many projects carry 'Clubbed Invoice' statuses, mixed-rate packages or stamp-only invoices. Seen but outside this area and not reproduced, worth a look by the invoicing/GST reviewer: in src/pages/TaxInvoices.jsx:396 and 471-474, ticking 'Include Client Reimbursable Expense' adds the reimbursable to final_amount and then scales taxable and GST by final/computed, so an 11,800 reimbursable on a 1,18,000 invoice is stored as 10,000 extra taxable + 1,800 extra GST rather than as a non-taxable recovery or as GST charged on top; the client ledger, GSTR-1 and the books then carry that split.
- **Server copies and access rules:** Not done:
- Firestore rules were not executed (no emulator), so every rules finding is by reading. The partnership-specific rule branches (dual sign-off, thresholds, consents) were read but not probed for bypasses.
- functions/index.js: razorpayWebhook / createPaymentLink (whether a webhook writes a payment), generateIRN, aiExtractEntry / aiExtractStatement / aiExtractInvoice and ai-sanitize.js, backup/restore, onPaymentWritten, onExpenseWritten were not audited.
- The internals of buildAccountingSnapshot (P&L and balance-sheet classification, FY closing, opening balances) were read only as far as needed for parity; they belong to the books-core area. Reports.jsx was only looked at where it calls the snapshot.
- tests/books-digest-parity.test.js and tests/client-billing-parity.test.js fixtures were not reviewed branch by branch; both pass and I relied on the direct diff instead.

Smaller things seen but not raised as findings:
- The nightly draft poster uses a UTC date (functions/index.js:90, 720) while it runs at 01:00 IST, so 'today' is yesterday: a draft scheduled for a date posts one night late, and a draft with no date would be dated the previous day (previous FY on 1 April).
- An invoice document with neither final_amount nor computed_total shows Rs 0 in the client ledger/portal and is skipped by credit scoring, while the books use taxable + GST (run: 1,18,000 vs 0). TaxInvoices.jsx always writes both, so only legacy or imported documents are affected.
- pickLedgerProject sends `package_cost_gst ?? 0` (functions/index.js:1754); a legacy package project with no GST rate stored would show 0% on the ledger link but 18% in the portal and in-app.
- The vendor side of the public ledger shows only purchase invoices ticked 'include in ledger' (default off), while the books post every non-rejected purchase invoice, so the two can differ for a vendor.
- Partner drawings in cash credit an account named 'Cash' (Partnership.jsx:331) while the chart's account is 'Cash In Hand'.
- whatsappWebhook accepts unsigned requests when app_secret is not set (functions/whatsapp.js:57).
- **Project to payment flow:** Not run: anything inside React pages (the stale-view race, confirmation edit, status demotion, logistics GST default, Razorpay link are from code reading; only their downstream effects were run where noted). No Firestore emulator, so trigger ordering and timing were not measured.

Not reviewed in my area: printChallanPDF layout code, generateFinalReportPDF and generateManagementReportPDF, the Projects list filters/export, time-log and expense panels, src/utils/assistant project transitions (writeOps.js projectTransition writes status without the page's state-machine or invoice checks; not traced further), tests/project-occupancy.

Left to other areas: Outsourcing/PO/vendor allocation writes and their mirror behaviour, PurchaseInvoices, the books (journal, GSTR, FY close), TaxInvoices internals beyond the project link, payroll, bank reconciliation, functions/client-billing.cjs and books-digest.cjs parity.

Seen but not reported as findings: confirmation_details.advance_committed is nested, so the trigger's top-level 'advance_committed' strip never applies and the figure stays readable on the base doc (it is not used in any calculation); challan lines stored on the base doc carry item rates; manager receipts marked 'Pending Review' count everywhere the same as approved ones; Leads conversion writes remarks as a string where the project page expects an array; the e-way check values goods at the rental charge rather than the goods' value, which is a GST-rule question for the accountant.
- **Backup, restore and import:** Not run against real Firestore, the emulator or the rules engine: trigger ordering and the rule outcomes for Data Portal import are from reading the code and rules. Not checked: real document sizes against the 10 MB callable / batch limits (a 300-doc chunk of large project docs could fail the same way as the timeout case); Storage backup/restore (handleStorageBackup, adminListStorage, adminReadStorageFile); backfillProjectExpenseTotals beyond reading it; platform.js tenant seeding; partnership-specific rule branches for imported payments / vendor_payments; chat subcollection restore.

Seen but outside this area and not verified: (1) buildAccountingSnapshot appears to post the year-closing transfer twice, once from the journal_entries doc with source 'fy_closing' (accounting.js 1081-1100 has no filter for it) and once from fiscal_year_closings.transferEntry (1102-1119); worth a check by whoever owns FY close. (2) adminExportData puts settings/ai (LLM API key), settings/security and employee password hashes into the downloaded backup JSON, although the rules make settings/ai unreadable even to the admin. (3) The snapshot posts every payment regardless of status (accounting.js 859).
- **Deleting or renaming clients, vendors, employees:** Not run, reasoned from code only: every page-level finding (branch removal, type change, Finance crash, payroll register, HSN summary, invoice reprint, GSTIN uniqueness) and the Cloud Function portal finding. The manager party_accounts denial was reasoned from firestore.rules, not run against the emulator.

Not read: functions/books-digest.cjs and functions/client-billing.cjs line by line (assumed to behave like the client files they port, which the parity tests cover), so the server digest / WhatsApp answers were not separately checked for the same splits. Outsourcing.jsx, PurchaseInvoices.jsx, Commission.jsx, DocumentsHub.jsx, BusinessReport.jsx, Dashboard.jsx and the AI assistant's party resolution (aiParse.js, nlu.js beyond the posting templates) were only grepped for lookups, not read. Backup/restore (adminRestoreData) and DataPortal imports, which can also remove or re-create master records, were not looked at. Bank reconciliation's use of 'Party: <name>' contra accounts was not traced.

Leads outside this area that I did not pursue: the Reports client ledger uses project totals rather than tax-invoice amounts and omits journals and opening balances; GSTR-1 lists only tax_invoices documents while the books also post Output GST for invoices stamped on a project; the public vendor ledger includes a purchase invoice only when include_in_ledger is set and excludes only Rejected, whereas the books use a different status list.
- **Entries made by the assistant:** - Did not run the Firestore rules emulator (tests/firestore-rules.test.js), so the rules behaviour in finding 9 and the manager-payment denial are read from firestore.rules, not executed.
- React components were reasoned from code, not rendered: the 'Confirm stays disabled' behaviour (finding 10) and the persistence of old cards across panel close/reopen (finding 3) were not exercised in a browser.
- Read-side assistant answers (clientLedger, clientOutstanding, reportPL / reportRevenue / reportCashPosition, expensesByStatus, vendorPayments) were only read where they touch a write card. I noticed, but did not verify, that clientLedger and clientOutstanding sum cancelled tax invoices, that 'approved/rejected expenses' can never resolve a status because detectStatus only knows project statuses, and that 'payments received from X last month' is parsed as payment.record rather than a list.
- Impersonation ('view as'): the assistant uses effectiveRole for the permission check but user.uid for approvedBy / created_by; not traced further.
- Whether managers see other managers' projects in the list handed to the assistant (and so can transition them) was not traced; the page's updateStatus has no owner check either.
- The server ports (functions/books-digest.cjs, functions/client-billing.cjs) were not re-compared here; only the triggers that react to these writes were read.
- Projects.jsx beyond the status machine (challans, stock return, invoice creation) and the Partnership page's counter-approval flow were not read.
- **Attendance hours to payroll:** - Firestore rules were read, not executed: finding 6 was not run against the emulator.
- HRReports.jsx after line 635 (rendering and CSV/PDF export code) was only grepped for the payroll and hours columns, not read line by line.
- The payroll formula itself (rate history, blended rate, overtime, deductions, where hourlyRate comes from via employee_pay / safeEmployees) belongs to the payroll reviewer; I used it only as the consumer of hours, penalties and leave. Finding 4 (finalized rows) and finding 12 (leave pay not on the payslip) overlap that area and may duplicate their report.
- Whether payroll is ever posted to the ledger (salary expense, payouts, advances) was not traced.
- Cloud Functions: I only confirmed that nothing in functions/ reads timeLogs, penalties, leaves or autoCloseHours; I did not read the functions otherwise.
- The assistant / AI write paths (src/utils/assistant/writeOps.js, executor.js) were not checked for creating time logs or leaves.
- LocationTracker and geofence distance maths were not reviewed beyond how the result feeds the penalty.
- Smaller points noticed and not written up as findings: HR Reports Hours Summary computes compliance on hours before HR penalties and with no default target, while Payroll uses net hours and a 160 h default, so the two compliance percentages differ; tech/user roles cannot read the penalties collection, so 'My Penalties' in HR Portal is always empty for them; an admin applying leave for themselves is auto-approved.
- **Dates and year boundaries:** Not examined: the chat parser, recurring-rule engine and nightly draft poster (round 1), beyond noting where they share a pattern. HRAttendance, HRLeaves, HRPortal, Schedule, DailyReport, Inventory, Leads, ChallanManager and PublicLedger pages were only grepped, not read. The PDF generators' date printing was not read. src/utils/clientBilling.js and functions/client-billing.cjs were only checked for date sorting. scripts/ was not opened. No Firebase or network access, so live data and the current locked_fys setting are unknown; data statements rest on the 9 Aug 2026 local backup only.

Page-only findings (FY-lock gaps, GST JSON period, due date/overdue, FY dropdown, proforma numbering) are from reading the code; React pages cannot be imported. The chat-period result came from a verbatim copy of the function, not the page itself.

Seen but outside this area, not investigated further: every payout in the backup has no payout_type, so commission and reimbursement payouts all post to Salary Expense; Accounting.jsx has its own guessAccountType that differs from the one in accounting.js and decides which accounts roll forward at year close; Reports' rate-wise GST report takes output tax from projects by end date while the monthly GST report takes it from tax invoices; the GST input figures use purchase invoices only while the books also post input GST from POs; TaxInvoices allows a future invoice date, which then blocks every earlier-dated invoice through the last-invoice-date rule.
- **Rounding and numbers stored as text:** Not read: functions/books-digest.cjs beyond its header and getProjectRevenue (relied on the existing parity test), functions/whatsapp.js, functions/ai-sanitize.js, src/utils/aiAccountant (orchestrator, validator, reconcile, extract), BankReconciliation.jsx, RecurringEntries.jsx, HRPayroll.jsx beyond its round2, Partnership.jsx, Commission.jsx beyond the payout save, BusinessReport/Analytics beyond the accumulators, accountingExports.js, challan.js beyond packageCostUpdate, most of projectPdf.js and clientPdf.js.

Seen but left for the purchase/GST areas, not verified further: (1) getOutsourcingCost (books, public vendor ledger) and getEffectivePOCost (Finance, Reports, Outsourcing, project P&L) can pick different tiers for the same PO — run showed 3,54,000 against 2,36,000 for an Accepted embedded vendor invoice with no invoice_no, and for a PO carrying only a Verified purchase_invoice_summary; (2) vendor ledgers in PublicLedger/Reports include only purchase invoices with include_in_ledger and status not 'Rejected', while the books include every active one; (3) the books post Input GST from PO committed cost, GSTR-2/3B only from purchase invoices; (4) getProjectOutsourcing reads only tax_amount for unlinked allocations while getVendorBilled falls back to amount (run: 5,900 against 15,900); (5) reimbursables folded into a tax invoice are treated as GST-inclusive (11,800 becomes taxable 10,000 + GST 1,800); (6) assistant clientLedger/clientOutstanding do not filter cancelled invoices in the code I read (the caller may pre-filter); (7) payments in 'Pending Review' and vendor payments awaiting partner approval are not filtered inside buildAccountingSnapshot.

Findings 2 and 15 are from reading page code only; no run.
- **Double saves and offline saves:** Not examined: Accounting.jsx journal / credit-note / TDS / reversal / year-close handlers (round 1 covered journal-draft double post, FY close and number burning); RecurringEntries.jsx; BankReconciliation.jsx; DataPortal.jsx import paths (a likely source of string or comma amounts - not checked); the AI assistant / VirtualAccountant write paths; ChallanManager and challan save in Projects.jsx beyond noting it uses a transaction; Projects.jsx main project save (lines ~760-880) and item / logistics handlers were only skimmed for the whole-array write pattern; functions/books-digest.cjs and functions/client-billing.cjs were only grepped, not compared line by line with their client twins; src/utils/offlineDraftQueue.js (round 1).

Noticed but belonging to other areas, not investigated further: (1) the Outsourcing 'transactions' read the base project doc, where purchase_orders / vendor_allocations are stripped, and fall back to client state, so they give no real protection against two users editing the same project's POs; onProjectWritten's mirror-then-strip can also drop a write that lands between its two steps. (2) On the vendor tab of Finance the project list is filtered by client_id === vendor id, so a vendor payment can practically never be linked to a project. (3) Manager 'Pending Review' receipts post to the books and count for commission before review, and there is no reject action other than delete. (4) Partner approval covers vendor payments and expenses only; employee payouts, advances and partner drawings of any size need no second signature. (5) Editing an already-approved above-threshold vendor payment for any reason (even remarks) sends it back to pending. (6) Project quick expenses store employee_id as the auth uid rather than the employee id used elsewhere, which can split the employee's account where the two differ. (7) Finance edit crashes with an unhandled TypeError if the payment's client or employee has since been deleted. (8) Double-saving a new client that has no GSTIN and no phone creates two clients each with its own opening-balance mirror.
- **Statements and exported files:** Not run, reasoned from code only: the React pages (chat handlers, ageing, Purchases tab rendering, client report PDF, public ledger / employee statement exports), so those findings are marked not reproduced. PDFs were not rendered; layout and page breaks were not checked.\n\nNot examined: functions/books-digest.cjs beyond confirming it has the same year-close loop (parity with accounting.js is another area); the server callables getLedgerData and getEmployeeStatement that feed the public pages; exportGstToExcel / exportGstrJson figures (GST reviewer's area, read only for comparison); HSN summary; Reports.jsx and BusinessReport.jsx exports; PublicLedger.jsx lines 650-780 and 930-1254 (invoice panel and detail modals); Accounting.jsx tabs for TDS, credit/debit notes, manual journal, recurring, reconcile, opening balances and the close checklist; src/utils/fyRollover.js internals.\n\nNoticed but outside this area, not verified: undoing a year close deletes the fy_closing journal entry and the rollover openings but not the 'fy_appropriation' voucher (AP-<fy>) a partnership close writes, so a re-close could post the appropriation twice. Whether Tally's own Excel import groups rows by voucher number was not tested against Tally; the Tally finding rests on the sheet content and Tally's default rule on cash/bank ledgers in Journal vouchers. The round-1 cash-balance regex issue was not re-reported; the bank-balance regex has the same shape (only an account named exactly 'Bank' or 'Bank:...' is counted).
