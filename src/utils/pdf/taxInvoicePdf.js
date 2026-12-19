// Tax-invoice PDF generators — extracted from TaxInvoices.jsx to shrink the page.
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import QRCode from "qrcode";
import { formatCurrencyPDF, fmtDate, getFYFromDate, getProjectGSTBreakdown, getProjectGrandTotal, amountToWordsINR, round2 } from "../helpers";
import { GST_STATE_CODES } from "../constants";
import { BELOW_BANNER, drawBankPanel, drawColumn, drawLetterhead, drawPageBanner, drawPanel, getDefaultBank, gstinLine } from "./layout";

  // Force a breakdown item's tax into the given supply direction, preserving the
  // line's statutory rate and total tax. The invoice's stored supply_type is the
  // reported truth; the per-line split must follow it, never contradict it.
  export const rebucketGstItem = (it, isIGST) => {
    const g = round2((it.cgstAmt || 0) + (it.sgstAmt || 0) + (it.igstAmt || 0));
    const rate = it.gstRate != null ? it.gstRate : 0;
    if (isIGST) return { ...it, igstRate: rate, igstAmt: g, cgstRate: 0, sgstRate: 0, cgstAmt: 0, sgstAmt: 0 };
    const half = round2(g / 2);
    return { ...it, cgstRate: rate / 2, sgstRate: rate / 2, cgstAmt: half, sgstAmt: round2(g - half), igstRate: 0, igstAmt: 0 };
  };

  /**
   * Item lines and totals for printing a tax invoice.
   *
   * The invoice STORES its taxable value and GST when it is issued (scaled to the
   * agreed final amount, plus any reimbursables put on it). The books and GSTR-1
   * read those stored figures, so the printed totals are always the stored ones,
   * and the lines are fitted to add up to them, to the paisa:
   *
   * - Agreed amount differs from the item prices: every line is scaled.
   * - Reimbursables on the invoice: items stay at their value and the
   *   reimbursables print as their own lines, one per GST rate of the invoice
   *   (that is how they were taxed when the invoice was saved).
   * - The project no longer matches the invoice (items edited after issue):
   *   `changedSinceIssue`. The lines print as they are now and are NOT made to
   *   fit; forcing them would put tax on the wrong lines.
   * - Old invoice with nothing stored: `fromItems`, the item figures as they are.
   */
  export const fitItemsToInvoice = (invoice, rawItems, isIGST) => {
    const items = (rawItems || []).map((it) => rebucketGstItem(it, isIGST));
    const taxOf = (it) => round2((it.cgstAmt || 0) + (it.sgstAmt || 0) + (it.igstAmt || 0));
    const sum = (rows, pick) => round2(rows.reduce((s, r) => s + pick(r), 0));
    const itemsTaxable = sum(items, (it) => it.taxable || 0);
    const itemsTax = sum(items, taxOf);
    const itemsTotal = round2(itemsTaxable + itemsTax);

    if (invoice?.taxable == null || invoice?.gst_amount == null) {
      return {
        lines: items, fromItems: true, adjusted: false, changedSinceIssue: false,
        totals: { taxable: itemsTaxable, cgst: sum(items, (it) => it.cgstAmt || 0), sgst: sum(items, (it) => it.sgstAmt || 0), igst: sum(items, (it) => it.igstAmt || 0), gst: itemsTax, total: itemsTotal },
      };
    }

    const taxable = round2(invoice.taxable);
    const gst = round2(invoice.gst_amount);
    const cgst = isIGST ? 0 : (invoice.cgst_amount != null ? round2(invoice.cgst_amount) : round2(gst / 2));
    const totals = { taxable, cgst, sgst: isIGST ? 0 : round2(gst - cgst), igst: isIGST ? gst : 0, gst, total: round2(taxable + gst) };
    const result = (lines, extra = {}) => ({ lines, totals, fromItems: false, adjusted: false, changedSinceIssue: false, ...extra });
    if (!(itemsTotal > 0)) return result([]);

    // Saving scales taxable and tax by ONE factor. If the stored figures are not the
    // current lines times one factor, the project has changed since the invoice.
    const wholeScale = totals.total / itemsTotal;
    if (Math.abs(itemsTaxable * wholeScale - taxable) > 1 || Math.abs(itemsTax * wholeScale - gst) > 1) {
      return result(items, { changedSinceIssue: true });
    }

    const reimbursable = invoice.reimbursables_included ? round2(invoice.reimbursable_amount) : 0;
    const itemScale = (totals.total - reimbursable) / itemsTotal;
    const lines = items.map((it) => ({ ...it, taxable: round2((it.taxable || 0) * itemScale), tax: round2(taxOf(it) * itemScale) }));
    if (reimbursable > 0) {
      // The part of each rate's value that is the reimbursables.
      const rates = [...new Set(items.map((it) => it.gstRate ?? 0))].sort((x, y) => y - x);
      rates.forEach((rate) => {
        const group = items.filter((it) => (it.gstRate ?? 0) === rate);
        const part = { taxable: round2(sum(group, (it) => it.taxable || 0) * (wholeScale - itemScale)), tax: round2(sum(group, taxOf) * (wholeScale - itemScale)) };
        if (part.taxable <= 0 && part.tax <= 0) return;
        lines.push({ description: 'Client reimbursable expenses', hsn: '', ...part, gstRate: rate, cgstRate: isIGST ? 0 : rate / 2, sgstRate: isIGST ? 0 : rate / 2, igstRate: isIGST ? rate : 0 });
      });
    }
    // Paise left over from rounding each line: taxable on the last line, tax on the
    // last line that carries tax (never on a 0% line).
    const lastTaxed = [...lines].reverse().find((l) => l.tax > 0);
    const last = lines[lines.length - 1];
    last.taxable = round2(last.taxable + taxable - sum(lines, (l) => l.taxable));
    if (lastTaxed) lastTaxed.tax = round2(lastTaxed.tax + gst - sum(lines, (l) => l.tax));
    lines.forEach((l) => {
      l.igstAmt = isIGST ? l.tax : 0;
      l.cgstAmt = isIGST ? 0 : round2(l.tax / 2);
      l.sgstAmt = isIGST ? 0 : round2(l.tax - l.cgstAmt);
    });
    if (!isIGST && lastTaxed) {
      // Same for the CGST / SGST halves, so each head matches the invoice.
      const diff = round2(cgst - sum(lines, (l) => l.cgstAmt));
      lastTaxed.cgstAmt = round2(lastTaxed.cgstAmt + diff);
      lastTaxed.sgstAmt = round2(lastTaxed.sgstAmt - diff);
    }
    lines.forEach((l) => { l.total = round2(l.taxable + l.tax); });
    return result(lines, { adjusted: Math.abs(totals.total - reimbursable - itemsTotal) >= 1 });
  };

  // Shown under the item table when the lines are not simply the item prices.
  const fitNote = (fit) => (fit.changedSinceIssue
    ? 'The items of this project have changed since this invoice was issued. The totals below are as invoiced.'
    : fit.adjusted ? 'Item values are adjusted to the agreed invoice amount.' : '');

  export const generateClassicInvoicePDF = async (invoice, ctx) => {
  const { clients, projects, getOrgSettings, logAction, addToast } = ctx;
    try {
      // H-12: prefer the org/bill-to snapshot captured at invoice issue time so
      // PDFs reflect the company/client identity AS OF the invoice date even
      // if those master records are later edited. Fall back to live data for
      // legacy invoices that were issued before snapshotting was added.
      const liveOrg = await getOrgSettings();
      const orgSnap = invoice.org_snapshot || null;
      const org = orgSnap ? {
        // Not part of the snapshot, so these always come from the live settings.
        invoice_terms: liveOrg?.invoice_terms || liveOrg?.terms || '',
        bank_accounts: liveOrg?.bank_accounts || [],
        default_bank_id: liveOrg?.default_bank_id || '',
        name: orgSnap.name,
        gstin: orgSnap.gstin || invoice.org_gstin_at_issue || liveOrg?.gstin || '',
        pan: orgSnap.pan,
        address: orgSnap.address,
        state: orgSnap.state,
        phone: orgSnap.phone,
        email: orgSnap.email,
        logo: orgSnap.logo_url,
        bank_name: orgSnap.bank_name,
        bank_account: orgSnap.bank_account,
        ifsc: orgSnap.ifsc,
      } : liveOrg;
      const client = clients.find(c => c.id === invoice.client_id);
      const billSnap = invoice.bill_to_snapshot || null;
      const billToName = billSnap?.name || invoice.sale_company_name || client?.name || '—';
      const billToAddress = billSnap?.address || invoice.sale_company_address || client?.address || '';
      const billToGstin = billSnap?.gstin || invoice.sale_company_gstin || client?.gstin || '';
      const linkedProjects = projects.filter(p => (invoice.project_ids || []).includes(p.id));
      const pdfDoc = new jsPDF();
      const pageWidth = pdfDoc.internal.pageSize.width;
      const pageH = pdfDoc.internal.pageSize.height;
      const margin = 14;
      const invDate = invoice.invoice_date ? new Date(invoice.invoice_date).toLocaleDateString('en-IN') : '';
      const invNo = invoice.invoice_no || '—';
      const dueDate = invoice.due_date ? new Date(invoice.due_date).toLocaleDateString('en-IN') : '';

      // GST direction: the ISSUE-TIME org GSTIN (immutable on the invoice) keeps
      // the recomputed per-item split aligned with what was reported to the buyer
      // — a later org-GSTIN edit or a missing snapshot must not flip the invoice
      // between CGST+SGST and IGST on reprint. Stored supply_type wins outright.
      const splitOrgGstin = invoice.org_gstin_at_issue || org?.gstin || '';
      const firstProject = linkedProjects[0];
      const gstBD0 = firstProject
        ? getProjectGSTBreakdown(firstProject, splitOrgGstin, billToGstin || '')
        : { supplyType: 'CGST_SGST', items: [], totals: { taxable: 0, cgstAmt: 0, sgstAmt: 0, igstAmt: 0, total: 0 }, placeOfSupply: '' };
      const isIGST = invoice.supply_type ? invoice.supply_type === 'IGST' : gstBD0.supplyType === 'IGST';

      const drawCompactHeader = () => {
        if (pdfDoc.internal.getCurrentPageInfo().pageNumber === 1) return;
        drawPageBanner(pdfDoc, { margin, color: [30, 64, 175], left: org?.name || 'Company', center: 'TAX INVOICE', right: `${invNo} | ${invDate}` });
      };
      const addNewPage = () => { pdfDoc.addPage(); drawCompactHeader(); return 32; };

      const makeRoom = (height, at) => (at + height > pageH - 14 ? addNewPage() : at);

      // Org header
      let y = Math.max(drawLetterhead(pdfDoc, org, { margin, y: 20, nameColor: [30, 64, 175], textColor: [80, 80, 80] }) + 2, 44);

      // Title banner
      pdfDoc.setFillColor(30, 64, 175); pdfDoc.rect(margin, y, pageWidth - margin * 2, 10, 'F');
      pdfDoc.setFontSize(13); pdfDoc.setFont('helvetica', 'bold'); pdfDoc.setTextColor(255, 255, 255);
      pdfDoc.text('TAX INVOICE', pageWidth / 2, y + 7, { align: 'center' });
      pdfDoc.setTextColor(0, 0, 0); y += 14;

      // Invoice meta
      pdfDoc.setFontSize(9); pdfDoc.setFont('helvetica', 'normal');
      pdfDoc.text('Invoice No: ', margin, y); pdfDoc.setFont('helvetica', 'bold'); pdfDoc.text(invNo, margin + 22, y);
      pdfDoc.setFont('helvetica', 'normal'); pdfDoc.text(`Date: ${invDate}`, pageWidth - margin, y, { align: 'right' });
      y += 5;
      if (dueDate) { pdfDoc.setFontSize(8); pdfDoc.setTextColor(180, 80, 0); pdfDoc.text(`Due: ${dueDate}`, margin, y); pdfDoc.setTextColor(0,0,0); }
      const fy = getFYFromDate(invoice.invoice_date);
      pdfDoc.setFontSize(8); pdfDoc.setTextColor(100,100,100); pdfDoc.text(`FY: ${fy}`, pageWidth - margin, y, { align: 'right' }); pdfDoc.setTextColor(0,0,0); y += 5;
      // Invoice type
      if (invoice.invoice_type && invoice.invoice_type !== 'Invoice') {
        pdfDoc.setFontSize(8); pdfDoc.setFont('helvetica', 'bold'); pdfDoc.setTextColor(80,40,120);
        pdfDoc.text(`[${invoice.invoice_type}]`, margin, y); pdfDoc.setFont('helvetica', 'normal'); pdfDoc.setTextColor(0,0,0); y += 5;
      }

      // Bill To box
      const detail = (text) => ({ text, color: [60, 60, 60] });
      const heading = (text) => ({ text, style: 'bold', color: [80, 80, 80] });
      y = drawPanel(pdfDoc, {
        x: margin, y, width: pageWidth - margin * 2, dividers: true, minHeight: 34, border: [200, 200, 220],
        columns: [
          [heading('BILL TO'), { text: billToName, size: 9, style: 'bold', gap: 1 }, detail(billToAddress), detail(gstinLine(billToGstin))],
          [
            heading('PROJECTS / SUPPLY'),
            ...linkedProjects.slice(0, 6).map((p) => detail(`• ${p.project_name} (${fmtDate(p.start_date)}–${fmtDate(p.end_date)})`)),
            linkedProjects.length > 6 && detail(`+ ${linkedProjects.length - 6} more...`),
            gstBD0.placeOfSupply && { ...detail(`Place of Supply: ${gstBD0.placeOfSupply} · ${isIGST ? 'IGST' : 'CGST+SGST'}`), gap: 1.5 },
          ],
        ],
      }) + 4;

      // Aggregate items from all projects, re-bucketed into the invoice's OWN
      // supply direction. The breakdown splits each line into CGST/SGST or IGST
      // fields by GSTIN inference; when that inference disagreed with the stored
      // invoice (edited GSTIN, missing snapshot, live client data), the printed
      // columns showed 0% / ₹0.00 tax on every line — worst on the 0%/5%
      // logistics charges (transport, accommodation, travel, food).
      const rawItems = [];
      linkedProjects.forEach(p => { rawItems.push(...getProjectGSTBreakdown(p, splitOrgGstin, billToGstin || '').items); });
      // Lines and totals follow the figures STORED on the invoice (see fitItemsToInvoice).
      const fit = fitItemsToInvoice(invoice, rawItems, isIGST);
      const allItems = fit.lines;

      const colHeaders = isIGST
        ? ['#','HSN','Description','Qty','Days','Rate','Taxable','IGST%','IGST Amt','Total']
        : ['#','HSN','Description','Qty','Days','Rate','Taxable','CGST%','CGST Amt','SGST%','SGST Amt','Total'];

      const tableRows = allItems.map((item, i) =>
        isIGST
          ? [i+1, item.hsn, item.description, item.qty||1, item.days||1, item.rate ? formatCurrencyPDF(item.rate) : '—', formatCurrencyPDF(item.taxable), `${item.igstRate}%`, formatCurrencyPDF(item.igstAmt), formatCurrencyPDF(item.total)]
          : [i+1, item.hsn, item.description, item.qty||1, item.days||1, item.rate ? formatCurrencyPDF(item.rate) : '—', formatCurrencyPDF(item.taxable), `${item.cgstRate}%`, formatCurrencyPDF(item.cgstAmt), `${item.sgstRate}%`, formatCurrencyPDF(item.sgstAmt), formatCurrencyPDF(item.total)]
      );

      const colStyles = isIGST
        ? { 0:{cellWidth:7}, 1:{cellWidth:14}, 3:{halign:'center'}, 4:{halign:'center'}, 5:{halign:'right'}, 6:{halign:'right'}, 7:{halign:'center'}, 8:{halign:'right'}, 9:{halign:'right'} }
        : { 0:{cellWidth:6}, 1:{cellWidth:12}, 3:{halign:'center'}, 4:{halign:'center'}, 5:{halign:'right'}, 6:{halign:'right'}, 7:{halign:'center'}, 8:{halign:'right'}, 9:{halign:'center'}, 10:{halign:'right'}, 11:{halign:'right'} };

      autoTable(pdfDoc, {
        startY: y, head: [colHeaders], body: tableRows, theme: 'grid', margin: { top: BELOW_BANNER },
        headStyles: { fillColor: [30,64,175], fontSize: 7.5, textColor: [255,255,255] },
        styles: { fontSize: 7.5, cellPadding: 1.8 }, columnStyles: colStyles,
        didDrawPage: () => drawCompactHeader(),
      });
      y = pdfDoc.lastAutoTable.finalY + 4;

      // GST summary
      if (fitNote(fit)) {
        pdfDoc.setFontSize(7.5); pdfDoc.setFont('helvetica', 'italic'); pdfDoc.setTextColor(100, 100, 100);
        pdfDoc.text(fitNote(fit), margin, y);
        pdfDoc.setFont('helvetica', 'normal'); pdfDoc.setTextColor(0, 0, 0);
        y += 4;
      }
      const summaryRows = [['Taxable Amount', formatCurrencyPDF(fit.totals.taxable)]];
      if (isIGST) { summaryRows.push(['IGST', formatCurrencyPDF(fit.totals.igst)]); }
      else { summaryRows.push(['CGST', formatCurrencyPDF(fit.totals.cgst)]); summaryRows.push(['SGST', formatCurrencyPDF(fit.totals.sgst)]); }

      const finalAmt = invoice.final_amount != null ? invoice.final_amount : fit.totals.total;
      // Only an old invoice with nothing stored can differ from its lines here.
      if (Math.abs(finalAmt - fit.totals.total) > 0.01) {
        summaryRows.push(['Sub-Total (as calculated)', formatCurrencyPDF(fit.totals.total)]);
        summaryRows.push(['Adjustment / Agreed Amount', formatCurrencyPDF(finalAmt - fit.totals.total)]);
      }
      summaryRows.push(['GRAND TOTAL', formatCurrencyPDF(finalAmt)]);

      if (y + 40 > pageH - 20) { y = addNewPage(); }
      autoTable(pdfDoc, {
        startY: y, body: summaryRows, theme: 'plain', styles: { fontSize: 9, cellPadding: 2 },
        columnStyles: { 0:{halign:'right', fontStyle:'bold', cellWidth:130}, 1:{halign:'right'} },
        didParseCell: (data) => {
          if (data.row.index === summaryRows.length - 1) {
            data.cell.styles.fontStyle='bold'; data.cell.styles.fontSize=11.5; data.cell.styles.textColor=[30,64,175];
          }
        },
        didDrawPage: () => drawCompactHeader(),
      });
      y = pdfDoc.lastAutoTable.finalY + 6;

      // Bank details
      const defBank = getDefaultBank(org);
      if (defBank) y = drawBankPanel(pdfDoc, defBank, { title: 'Bank Details (for NEFT/RTGS)', margin, y, fallbackName: org?.name, makeRoom });

      // Remarks
      if (invoice.remarks) {
        y = drawPanel(pdfDoc, {
          x: margin, y, width: pageWidth - margin * 2, fill: [255, 249, 230], border: [220, 180, 60], makeRoom,
          columns: [[{ text: 'Remarks:', style: 'bold', color: [120, 80, 0] }, { text: invoice.remarks, color: [60, 40, 0] }]],
        }) + 5;
      }

      // Terms
      if (y + 20 > pageH - 10) { y = addNewPage(); }
      pdfDoc.setFontSize(7.5); pdfDoc.setFont('helvetica','italic'); pdfDoc.setTextColor(120,120,120);
      pdfDoc.text('This is a computer-generated Tax Invoice and is valid without a signature.', margin, y);
      const invoiceTerms = org?.invoice_terms || org?.terms || '';
      if (invoiceTerms) {
        y += 5;
        pdfDoc.setFont('helvetica','bold'); pdfDoc.setFontSize(7.5); pdfDoc.setTextColor(80,80,80);
        pdfDoc.text('Terms & Conditions:', margin, y); y += 4;
        pdfDoc.setFont('helvetica','normal'); pdfDoc.setTextColor(100,100,100);
        const termLines = pdfDoc.splitTextToSize(invoiceTerms, pageWidth - margin * 2);
        y = makeRoom(termLines.length * 3.3, y);
        pdfDoc.setFont('helvetica', 'normal'); pdfDoc.setFontSize(7.5); pdfDoc.setTextColor(100, 100, 100);
        pdfDoc.text(termLines, margin, y);
      }

      // GST e-invoice IRN + signed QR (when generated via GSP)
      if (invoice.irn) {
        try {
          pdfDoc.setFontSize(7); pdfDoc.setFont('helvetica', 'normal'); pdfDoc.setTextColor(80, 80, 80);
          pdfDoc.text(`IRN: ${invoice.irn}`, margin, pageH - 6);
          if (invoice.signed_qr) {
            const qrImg = await QRCode.toDataURL(String(invoice.signed_qr), { margin: 0, width: 160 });
            pdfDoc.addImage(qrImg, 'PNG', pageWidth - margin - 22, pageH - 30, 22, 22);
            pdfDoc.text('e-Invoice', pageWidth - margin - 11, pageH - 6, { align: 'center' });
          }
          pdfDoc.setTextColor(0, 0, 0);
        } catch (e) { /* QR optional */ }
      }

      const fileName = `TaxInvoice_${invNo.replace(/\//g,'-')}_${(client?.name||'').replace(/\s+/g,'_')}.pdf`;
      if (ctx.deliver) return { doc: pdfDoc, filename: fileName };
      pdfDoc.save(fileName);
      logAction('tax_invoices', 'print_pdf', invoice.id, {}, invoice.invoice_no);
      return { doc: pdfDoc, filename: fileName };
    } catch (err) {
      console.error('Tax Invoice PDF Error:', err);
      addToast('Failed to generate PDF', 'error');
    }
  };

  // ── Vyapar-style GST tax invoice (alternate template) ──────────────────────
  const stateLabel = (gstin) => {
    const code = String(gstin || '').slice(0, 2);
    return GST_STATE_CODES[code] ? `${code}-${GST_STATE_CODES[code]}` : '';
  };

  export const generateGSTFormatInvoicePDF = async (invoice, ctx) => {
  const { clients, projects, payments, taxInvoices, getOrgSettings, logAction, addToast } = ctx;
    try {
      const liveOrg = await getOrgSettings();
      const snap = invoice.org_snapshot || {};
      const org = {
        name: snap.name || liveOrg?.name || 'Company',
        address: snap.address || liveOrg?.address || '',
        gstin: snap.gstin || invoice.org_gstin_at_issue || liveOrg?.gstin || '',
        phone: snap.phone || liveOrg?.phone || '',
        email: snap.email || liveOrg?.email || '',
        logo: snap.logo_url || liveOrg?.logo || '',
        msme_reg: liveOrg?.msme_reg || '',
        signature: liveOrg?.signature || '',
        invoice_terms: liveOrg?.invoice_terms || liveOrg?.terms || '',
        bank_accounts: liveOrg?.bank_accounts || [],
        default_bank_id: liveOrg?.default_bank_id || '',
      };

      const client = clients.find(c => c.id === invoice.client_id);
      const billSnap = invoice.bill_to_snapshot || null;
      const billToName = billSnap?.name || invoice.sale_company_name || client?.name || '—';
      const billToAddress = billSnap?.address || invoice.sale_company_address || client?.address || '';
      const billToGstin = billSnap?.gstin || invoice.sale_company_gstin || client?.gstin || '';
      const billToContact = client?.contact_number || client?.phone || client?.mobile || '';

      const linkedProjects = projects.filter(p => (invoice.project_ids || []).includes(p.id));
      // Issue-time GSTIN for the recomputed split (immutable on the invoice) —
      // a later org-GSTIN edit must not flip the reprint's direction.
      const splitOrgGstin = invoice.org_gstin_at_issue || org.gstin || '';
      const rawItems = [];
      linkedProjects.forEach(p => { rawItems.push(...getProjectGSTBreakdown(p, splitOrgGstin, billToGstin || '').items); });

      // Supply direction: the STORED invoice decides (it was fixed at issue and
      // reported to the buyer). Legacy invoices without supply_type fall back to
      // which stored head carries the tax, then to the live-GSTIN derivation.
      const isIGST = invoice.supply_type
        ? invoice.supply_type === 'IGST'
        : (parseFloat(invoice.igst_amount || 0) > 0
           || (!parseFloat(invoice.cgst_amount || 0)
               && rawItems.reduce((s, it) => s + (it.igstAmt || 0), 0) > 0));
      // Item splits re-bucketed to that direction (rate + total tax preserved).
      // Lines and totals follow the figures STORED on the invoice (see fitItemsToInvoice).
      const fit = fitItemsToInvoice(invoice, rawItems, isIGST);
      const allItems = fit.lines;
      const finalAmt = invoice.final_amount != null ? parseFloat(invoice.final_amount) : (invoice.computed_total || 0);
      const subTotal = fit.totals.total;
      const roundOff = round2(finalAmt - subTotal);

      // Running balance — consistent with the client ledger: the client's billed
      // position EXCLUDING this invoice = other active tax invoices + delivered
      // projects NOT yet covered by any tax invoice (so project-billed revenue is
      // counted, not just tax_invoices) − all payments received.
      const cid = invoice.client_id;
      const clientPays = (payments || []).filter(p => p.client_id === cid || p.party_id === cid);
      // Payments against THIS invoice are shown as Received below, so they are not
      // part of the balance brought forward.
      const totalPaid = clientPays.filter(p => p.invoice_id !== invoice.id).reduce((s, p) => s + parseFloat(p.amount || 0), 0);
      const activeClientInvoices = (taxInvoices || []).filter(i => i.client_id === cid && i.status !== 'Cancelled');
      const otherInvTotal = activeClientInvoices
        .filter(i => i.id !== invoice.id)
        .reduce((s, i) => s + parseFloat(i.final_amount ?? i.computed_total ?? 0), 0);
      const invoicedPids = new Set();
      activeClientInvoices.forEach(i => {
        (Array.isArray(i.project_ids) ? i.project_ids : (i.project_id ? [i.project_id] : [])).forEach(pid => pid && invoicedPids.add(pid));
      });
      const projBilled = (projects || [])
        .filter(p => p.client_id === cid && ['Completed', 'Closed'].includes(p.status) && !invoicedPids.has(p.id))
        .reduce((s, p) => s + getProjectGrandTotal(p), 0);
      const previousBalance = round2(otherInvTotal + projBilled - totalPaid);
      const received = round2(clientPays.filter(p => p.invoice_id === invoice.id).reduce((s, p) => s + parseFloat(p.amount || 0), 0));
      const balance = round2(finalAmt - received);
      const currentBalance = round2(previousBalance + balance);

      // UPI QR
      const banks = org.bank_accounts || [];
      const defBank = banks.find(b => b.id === org.default_bank_id) || banks[0] || null;
      let qrDataUrl = null;
      if (defBank?.upi_id) {
        try {
          const upiStr = `upi://pay?pa=${defBank.upi_id}&pn=${encodeURIComponent(defBank.account_name || org.name)}&am=${finalAmt.toFixed(2)}&cu=INR`;
          qrDataUrl = await QRCode.toDataURL(upiStr, { margin: 1, width: 140 });
        } catch (_) { qrDataUrl = null; }
      }

      const doc = new jsPDF();
      const pageWidth = doc.internal.pageSize.width;
      const pageH = doc.internal.pageSize.height;
      const margin = 12;
      const right = pageWidth - margin;
      const invDate = invoice.invoice_date ? new Date(invoice.invoice_date).toLocaleDateString('en-IN') : '';
      const dueDate = invoice.due_date ? new Date(invoice.due_date).toLocaleDateString('en-IN') : '';

      // ── 1. Header: seller left, logo right ──
      const orgState = stateLabel(org.gstin);
      const grey = [70, 70, 70];
      const besideLogo = right - margin - (org.logo ? 38 : 0);
      let y = 14;
      const hy = drawColumn(doc, [
        { text: org.name, size: 15, style: 'bold', color: [20, 20, 20] },
        { text: org.address, size: 7.5, width: 120, color: grey },
        org.phone && { text: `Phone no.: ${org.phone}`, size: 7.5, color: grey },
        org.email && { text: `Email: ${org.email}`, size: 7.5, color: grey },
        { text: gstinLine(org.gstin), size: 7.5, color: grey },
        orgState && { text: `State: ${orgState}`, size: 7.5, color: grey },
        org.msme_reg && { text: `MSME REGD.: ${org.msme_reg}`, size: 7.5, color: grey },
      ], margin, y, besideLogo);
      if (org.logo) { try { doc.addImage(org.logo, 'PNG', right - 32, y - 2, 32, 18); } catch (_) {} }

      y = Math.max(hy + 1, 40);
      doc.setDrawColor(150); doc.setLineWidth(0.4); doc.line(margin, y, right, y); y += 5;
      doc.setFontSize(12); doc.setFont('helvetica', 'bold'); doc.setTextColor(20, 20, 20);
      doc.text('Tax Invoice', pageWidth / 2, y, { align: 'center' }); y += 5;

      // ── 2. Three-column block: Bill To | Transportation | Invoice Details ──
      const bState = stateLabel(billToGstin);
      const head = (text) => ({ text, size: 7, style: 'bold', color: [90, 90, 90] });
      const row = (label, value, style) => ({ text: `${label} ${value || ''}`, size: 7, style, color: [60, 60, 60], gap: 0.4 });
      const shortDate = (d) => (d ? new Date(d).toLocaleDateString('en-IN') : '');
      y = drawPanel(doc, {
        x: margin, y, width: right - margin, dividers: true, border: [180, 180, 180],
        columns: [
          [
            head('Bill To'), { text: billToName, size: 8, style: 'bold', color: [20, 20, 20], gap: 0.8 },
            { text: billToAddress, size: 7, color: [60, 60, 60] },
            billToContact && row('Contact No.:', billToContact), row(gstinLine(billToGstin)), bState && row('State:', bState),
          ],
          [
            head('Transportation Details'), row('Transport Name:', invoice.transport_name), row('Vehicle Number:', invoice.vehicle_number),
            row('Delivery Date:', shortDate(invoice.delivery_date)), row('Delivery Location:', invoice.delivery_location),
          ],
          [
            head('Invoice Details'), row('Invoice No.:', invoice.invoice_no || '—'), row('Date:', invDate),
            row('Place of Supply:', invoice.place_of_supply || bState), dueDate && row('Due Date:', dueDate, 'bold'),
            invoice.po_date && row('PO date:', shortDate(invoice.po_date)), invoice.po_number && row('PO number:', invoice.po_number),
          ],
        ],
      }) + 4;

      // ── 3. Items table ──
      const itemRows = allItems.map((it, i) => {
        const gstAmt = (it.cgstAmt || 0) + (it.sgstAmt || 0) + (it.igstAmt || 0);
        // Per-line statutory rate, direction-independent. Deriving it from the
        // CGST/SGST-vs-IGST split fields printed "(0%)" on EVERY line (worst on
        // 0%/5% logistics — transport, accommodation, food) whenever the
        // breakdown's live-GSTIN direction disagreed with the stored invoice.
        const rate = it.gstRate != null ? it.gstRate : (isIGST ? (it.igstRate || 0) : ((it.cgstRate || 0) + (it.sgstRate || 0)));
        return [
          i + 1,
          it.description || '',
          it.hsn || '',
          it.days != null ? it.days : '-',
          it.qty != null ? it.qty : '-',
          '-',
          it.rate ? formatCurrencyPDF(it.rate) : '-',
          `${formatCurrencyPDF(gstAmt)}\n(${rate}%)`,
          formatCurrencyPDF(it.total),
        ];
      });
      const totalGst = fit.totals.gst;
      autoTable(doc, {
        startY: y,
        head: [['#', 'Item name', 'HSN/SAC', 'DAYS', 'Quantity', 'Unit', 'Price/Unit', 'GST', 'Amount']],
        body: itemRows,
        foot: [['', 'Total', '', '', '', '', '', formatCurrencyPDF(totalGst), formatCurrencyPDF(subTotal)]],
        theme: 'grid',
        headStyles: { fillColor: [70, 110, 200], textColor: [255, 255, 255], fontSize: 7, halign: 'center' },
        footStyles: { fillColor: [235, 240, 250], textColor: [20, 20, 20], fontStyle: 'bold', fontSize: 7.5 },
        styles: { fontSize: 7, cellPadding: 1.6, valign: 'middle' },
        columnStyles: {
          0: { cellWidth: 7, halign: 'center' }, 1: { cellWidth: 'auto' }, 2: { cellWidth: 18, halign: 'center' },
          3: { cellWidth: 11, halign: 'center' }, 4: { cellWidth: 15, halign: 'center' }, 5: { cellWidth: 10, halign: 'center' },
          6: { cellWidth: 24, halign: 'right' }, 7: { cellWidth: 26, halign: 'right' }, 8: { cellWidth: 28, halign: 'right' },
        },
      });
      y = doc.lastAutoTable.finalY + 4;
      if (fitNote(fit)) {
        doc.setFontSize(7); doc.setFont('helvetica', 'italic'); doc.setTextColor(100, 100, 100);
        doc.text(fitNote(fit), margin, y);
        doc.setFont('helvetica', 'normal'); doc.setTextColor(0, 0, 0);
        y += 4;
      }

      // ── 4 & 5. Tax-type table (left) + totals stack (right) ──
      // Built from the STORED, reconciled invoice fields (taxable + GST === final
      // amount) so the tax shown always matches the invoice value — even when the
      // user entered a tax-inclusive final amount that differs from the quote.
      const txTaxable = round2(invoice.taxable || 0);
      const txCgst = round2(invoice.cgst_amount || 0);
      const txSgst = round2(invoice.sgst_amount || 0);
      const txIgst = round2(invoice.igst_amount || 0);
      const taxRows = [];
      // RATE-WISE summary from the stored gst_breakup (persisted at issue for
      // GSTR-1): one row per slab, so an invoice mixing 18% equipment with
      // 0%/5% logistics (transport / accommodation / food / travel) shows each
      // slab at its true rate. The old single BLENDED rate (gst ÷ taxable)
      // printed fictional figures like "CGST 8.6%" on the face of the invoice.
      const breakup = (Array.isArray(invoice.gst_breakup) ? invoice.gst_breakup : [])
        .filter(b => b && (b.taxable > 0 || b.cgst > 0 || b.sgst > 0 || b.igst > 0));
      if (breakup.length) {
        breakup.forEach(b => {
          if (isIGST) {
            taxRows.push([`IGST @ ${b.rate}%`, formatCurrencyPDF(b.taxable), `${b.rate}%`, formatCurrencyPDF(round2(b.igst || 0))]);
          } else {
            taxRows.push([`CGST @ ${b.rate / 2}%`, formatCurrencyPDF(b.taxable), `${b.rate / 2}%`, formatCurrencyPDF(round2(b.cgst || 0))]);
            taxRows.push([`SGST @ ${b.rate / 2}%`, formatCurrencyPDF(b.taxable), `${b.rate / 2}%`, formatCurrencyPDF(round2(b.sgst || 0))]);
          }
        });
      } else {
        // Legacy invoice without a stored breakup — blended fallback.
        const blendedRate = txTaxable > 0 ? Math.round((round2(invoice.gst_amount || 0) / txTaxable) * 100) : 18;
        if (isIGST) {
          taxRows.push(['IGST', formatCurrencyPDF(txTaxable), `${blendedRate}%`, formatCurrencyPDF(txIgst)]);
        } else {
          taxRows.push(['CGST', formatCurrencyPDF(txTaxable), `${blendedRate / 2}%`, formatCurrencyPDF(txCgst)]);
          taxRows.push(['SGST', formatCurrencyPDF(txTaxable), `${blendedRate / 2}%`, formatCurrencyPDF(txSgst)]);
        }
      }
      // Tie-out row so the table visibly sums to the invoice's statutory figures.
      if (breakup.length) {
        taxRows.push(['Total', formatCurrencyPDF(txTaxable), '', formatCurrencyPDF(isIGST ? txIgst : round2(txCgst + txSgst))]);
      }
      const taxTableTop = y;
      autoTable(doc, {
        startY: y,
        head: [['Tax type', 'Taxable amount', 'Rate', 'Tax amount']],
        body: taxRows.length ? taxRows : [['—', formatCurrencyPDF(invoice.taxable || 0), '', formatCurrencyPDF(invoice.gst_amount || 0)]],
        theme: 'grid', tableWidth: 95, margin: { left: margin },
        headStyles: { fillColor: [70, 110, 200], textColor: [255, 255, 255], fontSize: 6.5 },
        styles: { fontSize: 6.5, cellPadding: 1.3 },
      });
      const taxTableBottom = doc.lastAutoTable.finalY;

      // Totals stack on the right
      const tlx = pageWidth / 2 + 8;
      let ty = taxTableTop + 2;
      const totRow = (label, val, opts = {}) => {
        doc.setFont('helvetica', opts.bold ? 'bold' : 'normal');
        doc.setFontSize(opts.big ? 9 : 7.5);
        doc.setTextColor(opts.muted ? 120 : 30, opts.muted ? 120 : 30, opts.muted ? 120 : 30);
        doc.text(label, tlx, ty);
        doc.text(val, right, ty, { align: 'right' });
        ty += opts.big ? 6 : 4.6;
      };
      totRow('Sub Total', formatCurrencyPDF(subTotal));
      if (Math.abs(roundOff) > 0.001) totRow(Math.abs(roundOff) < 1 ? 'Round off' : 'Adjustment', formatCurrencyPDF(roundOff));
      doc.setDrawColor(200); doc.line(tlx, ty - 3.3, right, ty - 3.3);
      totRow('Total', formatCurrencyPDF(finalAmt), { bold: true, big: true });
      totRow('Received', formatCurrencyPDF(received));
      totRow('Balance', formatCurrencyPDF(balance), { bold: true });
      doc.setDrawColor(220); doc.line(tlx, ty - 3.3, right, ty - 3.3);
      totRow('Previous Balance', formatCurrencyPDF(previousBalance), { muted: true });
      totRow('Current Balance', formatCurrencyPDF(currentBalance), { bold: true });

      y = Math.max(taxTableBottom, ty) + 5;

      // ── 6. Amount in words, payment mode, terms, MSME ──
      if (y + 30 > pageH - 50) { doc.addPage(); y = 16; }
      doc.setFontSize(7.5); doc.setFont('helvetica', 'bold'); doc.setTextColor(30, 30, 30);
      doc.text('Invoice Amount In Words:', margin, y);
      doc.setFont('helvetica', 'normal');
      const wordsLines = doc.splitTextToSize(amountToWordsINR(finalAmt), right - margin - 42);
      doc.text(wordsLines, margin + 42, y); y += Math.max(4, wordsLines.length * 3.6) + 2;
      doc.setFont('helvetica', 'bold'); doc.text('Payment Mode:', margin, y);
      doc.setFont('helvetica', 'normal'); doc.text(invoice.sale_mode || 'Credit', margin + 26, y); y += 5;
      if (org.invoice_terms) {
        doc.setFont('helvetica', 'bold'); doc.setFontSize(7); doc.text('Terms and conditions:', margin, y); y += 3.6;
        doc.setFont('helvetica', 'normal'); doc.setTextColor(90, 90, 90);
        const tLines = doc.splitTextToSize(org.invoice_terms, right - margin * 2);
        doc.text(tLines, margin, y); y += tLines.length * 3.3 + 2;
      }
      if (org.msme_reg) { doc.setFont('helvetica', 'bold'); doc.setFontSize(7); doc.setTextColor(30, 30, 30); doc.text(`MSME REG : ${org.msme_reg}`, margin, y); y += 4; }
      doc.setFont('helvetica', 'italic'); doc.setFontSize(7); doc.setTextColor(110, 110, 110);
      doc.text('Thanks for doing business with us!', margin, y); y += 6;

      // ── 6b. Bank details + QR (left) | signature (right) ──
      if (y > pageH - 40) { doc.addPage(); y = 16; }
      const footTop = Math.max(y, pageH - 44);
      if (defBank) {
        const bx = margin + (qrDataUrl ? 26 : 0);
        if (qrDataUrl) { try { doc.addImage(qrDataUrl, 'PNG', margin, footTop + 2, 22, 22); } catch (_) {} }
        drawColumn(doc, [
          { text: 'Bank Details', size: 7.5, style: 'bold', color: [30, 30, 30] },
          ...[`Name: ${defBank.bank_name || ''}`, `Account No.: ${defBank.account_no || ''}`, `IFSC code: ${defBank.ifsc || ''}`, `Account Holder's Name: ${defBank.account_name || org.name}`]
            .map((text) => ({ text, size: 7, color: [60, 60, 60], gap: 0.4 })),
        ], bx, footTop, right - 72 - bx);
      }
      // Signature (right)
      const signTop = drawColumn(doc, [{ text: `For: ${org.name}`, size: 7.5, color: [40, 40, 40] }], right, footTop, 68, { align: 'right' });
      if (org.signature) { try { doc.addImage(org.signature, 'PNG', right - 40, signTop - 1, 38, 16); } catch (_) {} }
      doc.setFontSize(7.5); doc.setTextColor(40, 40, 40);
      doc.setFont('helvetica', 'bold'); doc.text('Authorized Signatory', right, signTop + 19, { align: 'right' });

      // ── 7. Page 2: Acknowledgment slip ──
      doc.addPage();
      let ay = 16;
      const aHy = drawColumn(doc, [
        { text: org.name, size: 13, style: 'bold', color: [20, 20, 20] },
        { text: org.address, size: 7.5, width: 120, color: grey },
        { text: gstinLine(org.gstin), size: 7.5, color: grey },
        orgState && { text: `State: ${orgState}`, size: 7.5, color: grey },
      ], margin, ay, besideLogo);
      if (org.logo) { try { doc.addImage(org.logo, 'PNG', right - 32, ay - 2, 32, 18); } catch (_) {} }
      ay = Math.max(aHy + 1, 42);
      doc.setDrawColor(150); doc.line(margin, ay, right, ay); ay += 6;
      doc.setFontSize(11); doc.setFont('helvetica', 'bold'); doc.text('Tax Invoice', pageWidth / 2, ay, { align: 'center' }); ay += 8;
      doc.setDrawColor(200); doc.setLineDashPattern([1, 1], 0); doc.line(margin, ay, right, ay); doc.setLineDashPattern([], 0); ay += 6;
      doc.setFontSize(10); doc.setFont('helvetica', 'bold'); doc.setTextColor(70, 110, 200);
      doc.text('Acknowledgment', pageWidth / 2, ay, { align: 'center' }); ay += 5;
      ay = drawColumn(doc, [{ text: org.name, size: 10, style: 'bold', color: [70, 110, 200] }], pageWidth / 2, ay, right - margin, { align: 'center' }) + 5.5;
      const blue = { size: 8, style: 'bold', color: [70, 110, 200] };
      const partyBottom = drawColumn(doc, [
        { text: 'Invoice To:', ...blue },
        { text: billToName, size: 8, style: 'bold', color: [30, 30, 30], gap: 1.4 },
        { text: billToAddress, size: 7.5, color: [60, 60, 60] },
        { text: gstinLine(billToGstin), size: 7.5, color: [60, 60, 60] },
      ], margin, ay, 90);
      const invoiceBottom = drawColumn(doc, [
        { text: 'Invoice Details:', ...blue },
        ...[`Invoice No. : ${invoice.invoice_no || '—'}`, `Invoice Date : ${invDate}`, `Invoice Amount : ${formatCurrencyPDF(finalAmt)}`]
          .map((text) => ({ text, size: 8, color: [40, 40, 40], gap: 1.4 })),
      ], pageWidth / 2 + 6, ay, right - pageWidth / 2 - 6);
      ay = Math.max(partyBottom, invoiceBottom) + 14;
      doc.setDrawColor(160); doc.setLineDashPattern([1, 1], 0); doc.line(right - 60, ay, right, ay); doc.setLineDashPattern([], 0);
      doc.setFontSize(7.5); doc.setTextColor(80, 80, 80); doc.text("Receiver's Seal & Sign", right - 30, ay + 4, { align: 'center' });

      const fileName = `TaxInvoice_GST_${(invoice.invoice_no || '').replace(/\//g, '-')}_${(billToName || '').replace(/\s+/g, '_')}.pdf`;
      if (ctx.deliver) return { doc, filename: fileName };
      doc.save(fileName);
      logAction('tax_invoices', 'print_pdf_gst', invoice.id, {}, invoice.invoice_no);
      return { doc, filename: fileName };
    } catch (err) {
      console.error('GST-format Invoice PDF Error:', err);
      addToast('Failed to generate GST-format PDF', 'error');
    }
  };

