// Project quotation PDF/Excel generators — extracted from Projects.jsx.
import jsPDF from "jspdf";
import { notify } from '../toast';
import autoTable from "jspdf-autotable";
import * as XLSX from "@e965/xlsx";
import { formatCurrencyPDF, getLogisticsLines, sumLogisticsRecord, calculateLEDSignalPorts, getProjectGSTBreakdown, getProjectGrandTotal, getPackageGstSummary, getLogHours, getHourlyRateForDate, fmtDate } from "../helpers";
import { LOGISTICS_TYPES } from "../constants";
import { computeChallanValue, getChallanOverride, getConsignee, isReturnable } from "../challan";
import {
  BELOW_BANNER, clipText, drawBankPanel, drawColumn, drawLetterhead, drawPageBanner, drawPairs, drawPanel, drawText,
  getDefaultBank, gstinLine, missingGstinNote
} from "./layout";

export const generateQuotationPDF = async (ctx) => {
  const { selectedProject, calculateProjectTotals, canViewProjectFinancials, clients, getOrgSettings, getProjectSalesGST, stateName, addToast } = ctx;
    if (!canViewProjectFinancials) {
      addToast('Access denied: quotation amounts are restricted.', 'error');
      return;
    }
    const doc = new jsPDF();
    const org = await getOrgSettings();
    const client = getConsignee(selectedProject, clients.find(c => c.id === selectedProject.client_id));
    const pageWidth = doc.internal.pageSize.width;
    const pageHeight = doc.internal.pageSize.height;
    const margin = 14;

    // Header
    let y = Math.max(drawLetterhead(doc, { ...org, name: org?.name || 'Quotation' }, { margin, y: 25, nameSize: 18 }) + 6, 50);

    // Client (left) and quote details (right)
    const clientBottom = drawColumn(doc, [
      { text: 'Quote To:', size: 12, style: 'bold' },
      { text: client.name, size: 10 },
      { text: client.address, size: 10 },
      { text: gstinLine(client.gstin), size: 10 },
    ], margin, y, 110);
    const quoteBottom = drawColumn(doc, [
      { text: `Quote #: ${selectedProject.id.slice(-6)}`, size: 10 },
      { text: `Date: ${new Date().toLocaleDateString('en-IN')}`, size: 10 },
    ], pageWidth - margin, y, 60, { align: 'right' });

    y = drawColumn(doc, [
      { text: `Subject: Quotation for ${selectedProject.project_name}`, size: 10, style: 'bold' },
      { text: `Venue: ${selectedProject.venue || '-'}`, size: 10 },
      { text: `Event Dates: ${selectedProject.start_date} to ${selectedProject.end_date}`, size: 10 },
    ], margin, Math.max(clientBottom, quoteBottom) + 4, pageWidth - margin * 2) + 4;

    const totals = calculateProjectTotals();

    // Table
    let head = [['#', 'Item Description', 'Qty', 'Days', 'Rate', 'GST', 'Amount']];
    let body = [];
    let grandTotal = 0;

    if (totals.use_package_cost) {
        (selectedProject.items || []).forEach((item, idx) => {
            body.push([
                idx + 1,
                item.item_name + (item.description ? `\n(${item.description})` : ''),
                item.qty,
                item.days,
                '-',
                '-',
                'Included'
            ]);
        });
        grandTotal = totals.total_revenue;
    } else {
        (selectedProject.items || []).forEach((item, idx) => {
            body.push([
                idx + 1,
                item.item_name + (item.description ? `\n(${item.description})` : ''),
                item.qty,
                item.days,
                formatCurrencyPDF(item.rate),
                `${item.gst_rate}%`,
                formatCurrencyPDF(item.total)
            ]);
        });
        (LOGISTICS_TYPES).forEach(lt => {
            const cost = selectedProject.logistics_costs?.[lt.id];
            if (!cost) return;
            // H-10: emit one PDF row per split line (or single legacy bucket).
            getLogisticsLines(lt.id, lt.label, cost).forEach(line => {
                if (!(line.amount > 0)) return;
                const total = line.amount * (1 + (line.gst || 0) / 100);
                const desc = line.description && line.description !== lt.label
                    ? `${lt.label} — ${line.description}`
                    : lt.label;
                body.push([
                    body.length + 1,
                    desc,
                    1,
                    1,
                    formatCurrencyPDF(line.amount),
                    `${line.gst || 0}%`,
                    formatCurrencyPDF(total)
                ]);
            });
        });
        grandTotal = totals.total_revenue;
    }

    autoTable(doc, {
        startY: y,
        head: head,
        body: body,
        theme: 'grid',
        headStyles: { fillColor: [41, 51, 61] },
        styles: { fontSize: 8, cellPadding: 2 },
        columnStyles: {
            0: { cellWidth: 8 },
            1: { cellWidth: 'auto' },
            2: { halign: 'center' },
            3: { halign: 'center' },
            4: { halign: 'right', cellWidth: 27 },
            5: { halign: 'center', cellWidth: 14 },
            6: { halign: 'right', cellWidth: 29 }
        }
    });

    y = doc.lastAutoTable.finalY;

    // Insert LED Wall details (if any allocations have LED metadata)
    const ledItems = (selectedProject.items || []).filter(it => it.led);
    if (ledItems.length > 0) {
      y += 6;
      doc.setFontSize(11);
      doc.setFont("helvetica", "bold");
      doc.text("LED Wall Details:", margin, y);
      y += 6;
      doc.setFontSize(9);
      doc.setFont("helvetica", "normal");
      ledItems.forEach(li => {
        const s = li.led.specs;
        if (!s) return;
        const portCalc = calculateLEDSignalPorts(s.resolution.totalPixelWidth, s.resolution.totalPixelHeight);
        const line = `${li.item_name} — ${li.led.tilesWide}×${li.led.tilesHigh} tiles | Size: ${s.physicalDimensions.totalWidthM}m × ${s.physicalDimensions.totalHeightM}m | Res: ${s.resolution.totalPixelWidth}×${s.resolution.totalPixelHeight} px | Power: ${s.power.maxPowerWatts}W / ${s.power.avgPowerWatts}W`;
        const wrapped = doc.splitTextToSize(line, pageWidth - margin * 2);
        doc.text(wrapped, margin, y);
        y += wrapped.length * 5 + 2;
        if (portCalc) {
          doc.setFont("helvetica", "italic");
          doc.setFontSize(8);
          const portLine = `Technical: CAT 6 Ports - Primary: ${portCalc.primaryPorts} | Backup: ${portCalc.backupPorts} | Total: ${portCalc.totalPortsWithBackup}`;
          doc.text(portLine, margin + 5, y);
          y += 5;
          doc.setFont("helvetica", "normal");
          doc.setFontSize(10);
        }
        if (y > doc.internal.pageSize.height - 40) { doc.addPage(); y = 20; }
      });
    }

    // Totals Table — GST split by place of supply (client GSTIN vs org state)
    const salesGst = getProjectSalesGST(selectedProject);
    const gstRows = salesGst
      ? (salesGst.supplyType === 'IGST'
          ? [['IGST', formatCurrencyPDF(salesGst.totals.igstAmt)]]
          : [['CGST', formatCurrencyPDF(salesGst.totals.cgstAmt)], ['SGST', formatCurrencyPDF(salesGst.totals.sgstAmt)]])
      : [['Total GST', formatCurrencyPDF(totals.gst_output)]];
    let summaryBody;
    if (totals.use_package_cost) {
        summaryBody = [
            ['Package Cost (excl. GST)', formatCurrencyPDF(totals.package_cost)],
            ...gstRows,
            ['Grand Total', formatCurrencyPDF(grandTotal)]
        ];
    } else {
        const subtotal = totals.equipment + totals.logistics;
        summaryBody = [
            ['Subtotal', formatCurrencyPDF(subtotal)],
            ...gstRows,
            ['Grand Total', formatCurrencyPDF(grandTotal)]
        ];
    }
    if (salesGst) {
      doc.setFontSize(8); doc.setFont('helvetica', 'normal'); doc.setTextColor(90, 90, 90);
      doc.text(`Place of Supply: ${stateName(salesGst.placeOfSupply)} · ${salesGst.supplyType === 'IGST' ? 'Inter-state (IGST)' : 'Intra-state (CGST+SGST)'}`, margin, y + 8);
      doc.setTextColor(0, 0, 0);
    }

    autoTable(doc, {
        startY: y + 5,
        body: summaryBody,
        theme: 'plain',
        tableWidth: 90,
        margin: { left: pageWidth - margin - 90 },
        styles: { fontSize: 9, cellPadding: 1.5 },
        columnStyles: {
            0: { halign: 'right', cellWidth: 50, fontStyle: 'bold' },
            1: { halign: 'right' }
        },
        didDrawCell: (data) => {
            if (data.row.index === data.table.body.length - 1) { // Grand Total row
                data.cell.styles.fontStyle = 'bold';
                data.cell.styles.fontSize = 10;
                doc.setLineWidth(0.2);
                doc.line(data.cell.x, data.cell.y, data.cell.x + data.cell.width, data.cell.y);
            }
        }
    });

    y = doc.lastAutoTable.finalY + 10;

    // Terms
    if (org?.po_terms) {
        doc.setFontSize(9);
        doc.setFont("helvetica", "bold");
        doc.text("Terms & Conditions:", margin, y);
        y += 5;
        doc.setFontSize(8);
        doc.setFont("helvetica", "normal");
        const terms = doc.splitTextToSize(org.po_terms, pageWidth - (margin * 2));
        if (y + terms.length * 4 > pageHeight - 12) { doc.addPage(); y = 20; }
        doc.text(terms, margin, y);
        y += (terms.length * 4) + 10;
    }

    // Signature
    if (y + 30 > pageHeight - 8) { doc.addPage(); y = 20; }
    doc.setFontSize(8);
    y = drawText(doc, `For ${org?.name || 'Your Company'}`, pageWidth - margin, y, 100, { align: 'right' }) + 16;
    doc.text("Authorized Signatory", pageWidth - margin, y, { align: 'right' });

    const fileName = `Quotation_${selectedProject.project_name.replace(/\s/g, '_')}.pdf`;
    if (ctx.deliver) return { doc, filename: fileName };
    doc.save(fileName);
    return { doc, filename: fileName };
  };

  export const generateQuotationExcel = (ctx) => {
  const { selectedProject, calculateProjectTotals, canViewProjectFinancials, clients, getOrgSettings, getProjectSalesGST, stateName, addToast } = ctx;
    if (!canViewProjectFinancials) {
      addToast('Access denied: quotation amounts are restricted.', 'error');
      return;
    }
    const totals = calculateProjectTotals();
    let data = [];

    if (totals.use_package_cost) {
        (selectedProject.items || []).forEach((item, idx) => {
            data.push({
                '#': idx + 1,
                'Item Description': item.item_name + (item.description ? ` (${item.description})` : ''),
                'Qty': item.qty,
                'Days': item.days,
                'Rate': 'Included',
                'GST %': '-',
                'Amount': 'Included'
            });
        });
        data.push({}); // Spacer
        data.push({ 'Item Description': 'Package Cost (excl. GST)', 'Amount': totals.package_cost });
        data.push({
            'Item Description': getPackageGstSummary(selectedProject).label, 'Amount': totals.total_revenue - totals.package_cost
        });
    } else {
        (selectedProject.items || []).forEach((item, idx) => {
            data.push({
                '#': idx + 1,
                'Item Description': item.item_name + (item.description ? ` (${item.description})` : ''),
                'Qty': item.qty,
                'Days': item.days,
                'Rate': item.rate,
                'GST %': item.gst_rate,
                'Amount': item.total
            });
        });
        (LOGISTICS_TYPES).forEach(lt => {
            const cost = selectedProject.logistics_costs?.[lt.id];
            if (!cost) return;
            // H-10: emit one Excel row per split line.
            getLogisticsLines(lt.id, lt.label, cost).forEach(line => {
                if (!(line.amount > 0)) return;
                const total = line.amount * (1 + (line.gst || 0) / 100);
                const desc = line.description && line.description !== lt.label
                    ? `${lt.label} — ${line.description}`
                    : lt.label;
                data.push({
                    '#': data.length + 1,
                    'Item Description': desc,
                    'Qty': 1,
                    'Days': 1,
                    'Rate': line.amount,
                    'GST %': line.gst || 0,
                    'Amount': total
                });
            });
        });
    }

    // Add LED details for Excel export
    const ledItemsForExcel = (selectedProject.items || []).filter(i => i.led);
    if (ledItemsForExcel.length > 0) {
      data.push({});
      data.push({ 'Item Description': 'LED Wall Details' });
      ledItemsForExcel.forEach(li => {
        const s = li.led?.specs || {};
        const portCalc = calculateLEDSignalPorts(s.resolution?.totalPixelWidth || 0, s.resolution?.totalPixelHeight || 0);
        data.push({ 'Item Description': `${li.item_name} — ${li.led.tilesWide}x${li.led.tilesHigh} tiles`, 'Qty': li.qty, 'Days': li.days, 'Rate': li.rate, 'GST %': li.gst_rate, 'Amount': li.total });
        data.push({ 'Item Description': `Size: ${s.physicalDimensions?.totalWidthM || ''}m x ${s.physicalDimensions?.totalHeightM || ''}m`, 'Amount': '' });
        data.push({ 'Item Description': `Resolution: ${s.resolution?.totalPixelWidth || ''} x ${s.resolution?.totalPixelHeight || ''} px`, 'Amount': '' });
        data.push({ 'Item Description': `Power (Max/Avg): ${s.power?.maxPowerWatts || ''} W / ${s.power?.avgPowerWatts || ''} W`, 'Amount': '' });
        if (portCalc) {
          data.push({ 'Item Description': `Technical - CAT 6 Ports (Primary: ${portCalc.primaryPorts} | Backup: ${portCalc.backupPorts} | Total: ${portCalc.totalPortsWithBackup})`, 'Amount': '' });
        }
        data.push({});
      });
    }

    data.push({}); // Spacer
    data.push({
        'Item Description': 'Grand Total',
        'Amount': totals.total_revenue
    });

    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Quotation");
    XLSX.writeFile(wb, `Quotation_${selectedProject.project_name.replace(/\s/g, '_')}.xlsx`);
  };

  export const generateFinalReportPDF = async (ctx) => {
  const { selectedProject, canViewProjectFinancials, addToast, getOrgSettings, clients, calculateProjectTotals, outsourcingRows, expenseDateRows, expenseByEmployeeCategory } = ctx;
    if (!selectedProject) return;
    if (!canViewProjectFinancials) {
      addToast('Access denied: financial report is restricted.', 'error');
      return;
    }

    const doc = new jsPDF();
    const org = await getOrgSettings();
    const client = clients.find(c => c.id === selectedProject.client_id);
    const totals = calculateProjectTotals();
    const totalRevenue = totals.equipment + totals.logistics + totals.gst_output;
    const totalCost = totals.outsourcing + totals.direct_expense + totals.gst_input;
    // Operating profit uses BASE amounts only — GST collected & paid cancel out for registered business
    const margin = (totals.equipment + totals.logistics) - (totals.outsourcing + totals.direct_expense);

    const pageWidth = doc.internal.pageSize.width;
    const marginX = 14;
    let y = 18;

    const details = (pageWidth - marginX * 2) - 45;
    y = drawColumn(doc, [
      { text: org?.name || 'Final Project Report', size: 16, style: 'bold' },
      { text: `Project: ${selectedProject.project_name}`, size: 9, width: details },
      { text: `Client: ${client?.name || '-'}`, size: 9, width: details },
      { text: `Dates: ${selectedProject.start_date || '-'} to ${selectedProject.end_date || '-'}`, size: 9, width: details },
      { text: `Generated: ${new Date().toLocaleDateString('en-IN')}`, size: 9, width: details },
    ], marginX, y, pageWidth - marginX * 2) + 2;

    autoTable(doc, {
      startY: y,
      head: [['Cost Center', 'Amount']],
      body: [
        ['Equipment Revenue (Base)', formatCurrencyPDF(totals.equipment)],
        ['Logistics Revenue (Base)', formatCurrencyPDF(totals.logistics)],
        ['Total Revenue (Base, Excl. GST)', formatCurrencyPDF(totals.equipment + totals.logistics)],
        ['Outsourcing Cost (Base)', formatCurrencyPDF(totals.outsourcing)],
        ['Direct Expenses', formatCurrencyPDF(totals.direct_expense)],
        ['Total Cost (Base)', formatCurrencyPDF(totals.outsourcing + totals.direct_expense)],
        ['Operating Profit / Loss', formatCurrencyPDF(margin)],
        ['— GST Output (Collected)', formatCurrencyPDF(totals.gst_output)],
        ['— GST Input / ITC (Paid)', formatCurrencyPDF(totals.gst_input)],
        ['— Net GST Payable to Govt', formatCurrencyPDF(totals.gst_payable)],
        ...(totals.reimbursable > 0 ? [
          ['Client Reimbursable (As Actual)', formatCurrencyPDF(totals.reimbursable)],
          ['Total Client Payable', formatCurrencyPDF(totals.total_client_payable)],
        ] : []),
      ],
      didParseCell: (data) => {
        if (data.section === 'body') {
          // Bold the profit row (index 6)
          if (data.row.index === 6) data.cell.styles.fontStyle = 'bold';
          // Bold the total client payable row (last row when reimbursable exists)
          if (totals.reimbursable > 0 && data.row.index === data.table.body.length - 1) {
            data.cell.styles.fontStyle = 'bold';
            data.cell.styles.fillColor = [240, 253, 250];
          }
        }
      },
      theme: 'grid',
      styles: { fontSize: 9, cellPadding: 2 },
      headStyles: { fillColor: [37, 99, 235] }
    });

    y = doc.lastAutoTable.finalY + 8;

    autoTable(doc, {
      startY: y,
      head: [['Vendor', 'Item', 'Qty', 'Days', 'Base', 'GST %', 'Total']],
      body: outsourcingRows.length > 0
        ? outsourcingRows.map(r => [
            r.vendor,
            r.item,
            r.qty,
            r.days,
            formatCurrencyPDF(r.base),
            `${r.gstRate}%`,
            formatCurrencyPDF(r.total)
          ])
        : [['-', '-', '-', '-', '-', '-', '-']],
      theme: 'grid',
      styles: { fontSize: 8, cellPadding: 2 },
      headStyles: { fillColor: [220, 38, 38] }
    });

    y = doc.lastAutoTable.finalY + 8;

    autoTable(doc, {
      startY: y,
      head: [['Date', 'Employee', 'Category', 'Amount', 'Remarks']],
      body: expenseDateRows.length > 0
        ? expenseDateRows.map(r => [
            r.date ? new Date(r.date).toLocaleDateString('en-IN') : '-',
            r.employee,
            r.category,
            formatCurrencyPDF(r.amount),
            r.remarks || '-'
          ])
        : [['-', '-', '-', '-', '-']],
      theme: 'grid',
      styles: { fontSize: 8, cellPadding: 2 },
      headStyles: { fillColor: [14, 116, 144] }
    });

    y = doc.lastAutoTable.finalY + 8;

    autoTable(doc, {
      startY: y,
      head: [['Employee', 'Category', 'Total']],
      body: expenseByEmployeeCategory.length > 0
        ? expenseByEmployeeCategory.map(r => [r.employee, r.category, formatCurrencyPDF(r.total)])
        : [['-', '-', '-']],
      theme: 'grid',
      styles: { fontSize: 8, cellPadding: 2 },
      headStyles: { fillColor: [16, 185, 129] }
    });

    const fileName = `Final_Report_${selectedProject.project_name.replace(/\s/g, '_')}.pdf`;
    if (!ctx.deliver) doc.save(fileName);
    return { doc, filename: fileName };
  };

  export const generateTaxInvoicePDF = async (ctx) => {
  const { canManageProjectInvoices, addToast, getOrgSettings, clients, selectedProject, logAction } = ctx;
    if (!canManageProjectInvoices) {
      addToast('Access denied: invoice documents are restricted.', 'error');
      return;
    }
    try {
      const pdfDoc = new jsPDF();
      const org = await getOrgSettings();
      const client = getConsignee(selectedProject, clients.find(c => c.id === selectedProject.client_id));
      const pageWidth = pdfDoc.internal.pageSize.width;
      const pageH = pdfDoc.internal.pageSize.height;
      const margin = 14;
      const invDate = selectedProject.invoice_date
        ? new Date(selectedProject.invoice_date).toLocaleDateString('en-IN')
        : new Date().toLocaleDateString('en-IN');
      const invNo = selectedProject.invoice_no || '—';

      // GST breakdown
      const gstBD = getProjectGSTBreakdown(selectedProject, org?.gstin || '', client?.gstin || '');
      const isIGST = gstBD.supplyType === 'IGST';

      // --- draw compact header on pages 2+ ---
      const drawCompactHeader = () => {
        if (pdfDoc.internal.getCurrentPageInfo().pageNumber === 1) return;
        drawPageBanner(pdfDoc, { margin, color: [30, 64, 175], left: org?.name || 'Company', center: 'TAX INVOICE', right: `${invNo}  |  ${invDate}` });
      };
      const addNewPage = () => { pdfDoc.addPage(); drawCompactHeader(); return 32; };

      const makeRoom = (height, at) => (at + height > pageH - 14 ? addNewPage() : at);

      // --- PAGE 1 HEADER ---
      let y = Math.max(drawLetterhead(pdfDoc, org, { margin, y: 20, nameColor: [30, 64, 175], textColor: [80, 80, 80] }) + 2, 44);

      // Title Banner
      pdfDoc.setFillColor(30, 64, 175);
      pdfDoc.rect(margin, y, pageWidth - margin * 2, 10, 'F');
      pdfDoc.setFontSize(13); pdfDoc.setFont('helvetica', 'bold'); pdfDoc.setTextColor(255, 255, 255);
      pdfDoc.text('TAX INVOICE', pageWidth / 2, y + 7, { align: 'center' });
      pdfDoc.setTextColor(0, 0, 0);
      y += 14;

      // Invoice meta row
      pdfDoc.setFontSize(9); pdfDoc.setFont('helvetica', 'normal');
      pdfDoc.text('Invoice No: ', margin, y); pdfDoc.setFont('helvetica', 'bold'); pdfDoc.text(invNo, margin + 22, y);
      pdfDoc.setFont('helvetica', 'normal'); pdfDoc.text(`Date: ${invDate}`, pageWidth - margin, y, { align: 'right' });
      y += 5;
      // Due date & FY
      const invDueDate = selectedProject.invoice_due_date
        ? new Date(selectedProject.invoice_due_date).toLocaleDateString('en-IN') : '';
      if (invDueDate) { pdfDoc.setFontSize(8); pdfDoc.setTextColor(180, 80, 0); pdfDoc.text(`Due: ${invDueDate}`, margin, y); pdfDoc.setTextColor(0,0,0); }
      const fy = selectedProject.invoice_date
        ? (() => { const d = new Date(selectedProject.invoice_date); const m = d.getMonth(); const yr = d.getFullYear(); return m < 3 ? `${yr-1}-${String(yr).slice(-2)}` : `${yr}-${String(yr+1).slice(-2)}`; })()
        : '';
      if (fy) { pdfDoc.setFontSize(8); pdfDoc.setTextColor(100, 100, 100); pdfDoc.text(`Financial Year: ${fy}`, pageWidth - margin, y, { align: 'right' }); pdfDoc.setTextColor(0,0,0); }
      y += 4;

      // Bill To / Supply Info Box
      const detail = (text) => ({ text, color: [60, 60, 60] });
      const heading = (text) => ({ text, style: 'bold', color: [80, 80, 80] });
      y = drawPanel(pdfDoc, {
        x: margin, y, width: pageWidth - margin * 2, dividers: true, minHeight: 30, border: [200, 200, 220],
        columns: [
          [heading('BILL TO'), { text: client.name || '—', size: 9, style: 'bold', gap: 1 }, detail(client.address), detail(gstinLine(client.gstin))],
          [
            heading('SUPPLY DETAILS'),
            { ...detail(`Project: ${selectedProject.project_name}`), gap: 1 },
            detail(`Venue: ${selectedProject.venue || '—'}`),
            detail(`Period: ${selectedProject.start_date || '—'} to ${selectedProject.end_date || '—'}`),
            detail(`Place of Supply: ${gstBD.placeOfSupply || '—'} · ${isIGST ? 'IGST (Inter-State)' : 'CGST+SGST (Intra-State)'}`),
          ],
        ],
      }) + 4;

      // --- ITEM TABLE ---
      const colHeaders = isIGST
        ? ['#', 'HSN', 'Description', 'Qty', 'Days', 'Rate', 'Taxable', 'IGST %', 'IGST Amt', 'Total']
        : ['#', 'HSN', 'Description', 'Qty', 'Days', 'Rate', 'Taxable', 'CGST %', 'CGST Amt', 'SGST %', 'SGST Amt', 'Total'];

      const tableRows = gstBD.items.map((item, i) => {
        const base = isIGST
          ? [i + 1, item.hsn, item.description, item.qty || 1, item.days || 1,
              item.rate ? formatCurrencyPDF(item.rate) : '—',
              formatCurrencyPDF(item.taxable),
              `${item.igstRate}%`, formatCurrencyPDF(item.igstAmt),
              formatCurrencyPDF(item.total)]
          : [i + 1, item.hsn, item.description, item.qty || 1, item.days || 1,
              item.rate ? formatCurrencyPDF(item.rate) : '—',
              formatCurrencyPDF(item.taxable),
              `${item.cgstRate}%`, formatCurrencyPDF(item.cgstAmt),
              `${item.sgstRate}%`, formatCurrencyPDF(item.sgstAmt),
              formatCurrencyPDF(item.total)];
        return base;
      });

      const colStyles = isIGST
        ? { 0: { cellWidth: 7 }, 1: { cellWidth: 16 }, 3: { halign: 'center' }, 4: { halign: 'center' }, 5: { halign: 'right' }, 6: { halign: 'right' }, 7: { halign: 'center' }, 8: { halign: 'right' }, 9: { halign: 'right' } }
        : { 0: { cellWidth: 6 }, 1: { cellWidth: 14 }, 3: { halign: 'center' }, 4: { halign: 'center' }, 5: { halign: 'right' }, 6: { halign: 'right' }, 7: { halign: 'center' }, 8: { halign: 'right' }, 9: { halign: 'center' }, 10: { halign: 'right' }, 11: { halign: 'right' } };

      autoTable(pdfDoc, {
        startY: y,
        head: [colHeaders],
        body: tableRows,
        theme: 'grid',
        margin: { top: BELOW_BANNER },
        headStyles: { fillColor: [30, 64, 175], fontSize: 7.5, textColor: [255, 255, 255] },
        styles: { fontSize: 7.5, cellPadding: 1.8 },
        columnStyles: colStyles,
        didDrawPage: () => { drawCompactHeader(); }
      });
      y = pdfDoc.lastAutoTable.finalY + 4;

      // --- GST SUMMARY TABLE ---
      const summaryRows = [];
      if (isIGST) {
        summaryRows.push(['Taxable Amount', formatCurrencyPDF(gstBD.totals.taxable)]);
        summaryRows.push([`IGST`, formatCurrencyPDF(gstBD.totals.igstAmt)]);
      } else {
        summaryRows.push(['Taxable Amount', formatCurrencyPDF(gstBD.totals.taxable)]);
        summaryRows.push([`CGST`, formatCurrencyPDF(gstBD.totals.cgstAmt)]);
        summaryRows.push([`SGST`, formatCurrencyPDF(gstBD.totals.sgstAmt)]);
      }
      summaryRows.push(['GRAND TOTAL', formatCurrencyPDF(gstBD.totals.total)]);

      if (y + 40 > pageH - 20) { y = addNewPage(); }
      autoTable(pdfDoc, {
        startY: y,
        body: summaryRows,
        theme: 'plain',
        styles: { fontSize: 9, cellPadding: 2 },
        columnStyles: { 0: { halign: 'right', fontStyle: 'bold', cellWidth: 130 }, 1: { halign: 'right' } },
        didParseCell: (data) => {
          if (data.row.index === summaryRows.length - 1) {
            data.cell.styles.fontStyle = 'bold'; data.cell.styles.fontSize = 11.5;
            data.cell.styles.textColor = [30, 64, 175];
          }
        },
        didDrawPage: () => { drawCompactHeader(); }
      });
      y = pdfDoc.lastAutoTable.finalY + 6;

      // --- BANK DETAILS ---
      const defBank = getDefaultBank(org);
      if (defBank) y = drawBankPanel(pdfDoc, defBank, { title: 'Bank Details (for NEFT/RTGS)', margin, y, fallbackName: org?.name, makeRoom });

      // --- REMARKS ---
      if (selectedProject.invoice_remarks) {
        y = drawPanel(pdfDoc, {
          x: margin, y, width: pageWidth - margin * 2, fill: [255, 249, 230], border: [220, 180, 60], makeRoom,
          columns: [[{ text: 'Remarks:', style: 'bold', color: [120, 80, 0] }, { text: selectedProject.invoice_remarks, color: [60, 40, 0] }]],
        }) + 5;
      }

      // --- TERMS ---
      if (y + 20 > pageH - 10) { y = addNewPage(); }
      pdfDoc.setFontSize(7.5); pdfDoc.setFont('helvetica', 'italic'); pdfDoc.setTextColor(120, 120, 120);
      pdfDoc.text('This is a computer-generated Tax Invoice and is valid without a signature.', margin, y);
      const invoiceTerms = org?.invoice_terms || org?.terms || '';
      if (invoiceTerms) {
        y += 5;
        pdfDoc.setFont('helvetica', 'bold'); pdfDoc.setFontSize(7.5); pdfDoc.setTextColor(80, 80, 80);
        pdfDoc.text('Terms & Conditions:', margin, y);
        y += 4;
        pdfDoc.setFont('helvetica', 'normal'); pdfDoc.setTextColor(100, 100, 100);
        const termLines = pdfDoc.splitTextToSize(invoiceTerms, pageWidth - margin * 2);
        y = makeRoom(termLines.length * 3.3, y);
        pdfDoc.setFont('helvetica', 'normal'); pdfDoc.setFontSize(7.5); pdfDoc.setTextColor(100, 100, 100);
        pdfDoc.text(termLines, margin, y);
      }

      const safeName = (selectedProject.project_name || 'project').replace(/\s+/g, '_').replace(/[^a-zA-Z0-9_-]/g, '');
      const fileName = `TaxInvoice_${invNo.replace(/\//g, '-')}_${safeName}.pdf`;
      if (ctx.deliver) return { doc: pdfDoc, filename: fileName };
      pdfDoc.save(fileName);
      logAction('projects', 'generate_tax_invoice_pdf', selectedProject.id, { invoice_no: invNo }, selectedProject.project_name);
    } catch (err) {
      console.error('Tax Invoice PDF Error:', err);
      addToast('Failed to generate Tax Invoice PDF', 'error');
    }
  };


  export const generateProformaInvoicePDF = async (piData, ctx) => {
  const { canManageProjectInvoices, addToast, getOrgSettings, clients, selectedProject } = ctx;
    if (!canManageProjectInvoices) {
      addToast('Access denied: proforma documents are restricted.', 'error');
      return;
    }
    try {
      const pdfDoc = new jsPDF();
      const org = await getOrgSettings();
      const client = getConsignee(selectedProject, clients.find(c => c.id === selectedProject.client_id));
      const pageWidth = pdfDoc.internal.pageSize.width;
      const pageH = pdfDoc.internal.pageSize.height;
      const margin = 14;
      const piDate = piData.date ? new Date(piData.date).toLocaleDateString('en-IN') : new Date().toLocaleDateString('en-IN');
      let y = 15;

      // ── Compact header drawn on every page except page 1 ──────────────────
      const drawCompactHeader = () => {
        if (pdfDoc.internal.getCurrentPageInfo().pageNumber === 1) return;
        drawPageBanner(pdfDoc, { margin, color: [41, 51, 61], left: org?.name || 'Company', center: 'PROFORMA INVOICE', right: `${piData.pi_no}  |  ${piDate}`, sub: selectedProject.project_name });
      };

      // Helper: add page + compact header, returns starting y for content
      const addNewPage = () => {
        pdfDoc.addPage();
        drawCompactHeader();
        return BELOW_BANNER + 4;
      };
      const makeRoom = (height, at) => (at + height > pageH - 12 ? addNewPage() : at);

      // ── PAGE 1 FULL HEADER ─────────────────────────────────────────────────
      y = Math.max(drawLetterhead(pdfDoc, org, { margin, nameSize: 14 }) + 2, 46);

      // Title banner
      pdfDoc.setFillColor(41, 51, 61);
      pdfDoc.rect(margin, y, pageWidth - margin * 2, 10, 'F');
      pdfDoc.setFontSize(13);
      pdfDoc.setFont('helvetica', 'bold');
      pdfDoc.setTextColor(255, 255, 255);
      pdfDoc.text('PROFORMA INVOICE', pageWidth / 2, y + 7, { align: 'center' });
      pdfDoc.setTextColor(0, 0, 0);
      y += 14;

      // PI number / date row
      pdfDoc.setFontSize(9);
      pdfDoc.setFont('helvetica', 'normal');
      pdfDoc.text('PI No: ', margin, y);
      pdfDoc.setFont('helvetica', 'bold');
      pdfDoc.text(piData.pi_no, margin + 12, y);
      pdfDoc.setFont('helvetica', 'normal');
      pdfDoc.text(`Date: ${piDate}`, pageWidth - margin, y, { align: 'right' });
      y += 6;

      // Client & Project Info box
      y = drawPanel(pdfDoc, {
        x: margin, y, width: pageWidth - margin * 2, minHeight: 24,
        columns: [
          [{ text: 'Bill To:', style: 'bold' }, { text: client.name || '—', gap: 1 }, { text: client.address }, { text: gstinLine(client.gstin) }],
          [
            { text: 'Project:', style: 'bold' }, { text: selectedProject.project_name, gap: 1 },
            { text: `Venue: ${selectedProject.venue || '—'}` },
            { text: `Event: ${selectedProject.start_date || ''} to ${selectedProject.end_date || ''}` },
          ],
        ],
      }) + 4;

      // ── ITEMS TABLE ───────────────────────────────────────────────────────
      const snapshotItems = piData.items_snapshot || [];
      const snapshotLogistics = piData.logistics_snapshot || {};
      const usePkgCost = piData.package_cost && piData.package_cost > 0;
      // Same GST the tax invoice will carry: the package split over the rates of
      // the items and logistics it covers, as they stood when the proforma was made.
      const pkgSummary = getPackageGstSummary({ package_cost: piData.package_cost, package_cost_gst: piData.package_cost_gst, items: snapshotItems, logistics_costs: snapshotLogistics });
      let tableBody = [];
      let grandTotal = 0;

      if (usePkgCost) {
        snapshotItems.forEach((item, idx) => {
          tableBody.push([idx + 1, item.item_name + (item.description ? `\n(${item.description})` : ''), item.qty, item.days, '—', '—', 'Included']);
        });
        grandTotal = pkgSummary.total;
      } else {
        snapshotItems.forEach((item, idx) => {
          tableBody.push([idx + 1, item.item_name + (item.description ? `\n(${item.description})` : ''), item.qty, item.days, formatCurrencyPDF(item.rate), `${item.gst_rate}%`, formatCurrencyPDF(item.total)]);
          grandTotal += item.total || 0;
        });
        // One row per logistics line. A cost can be split into several lines
        // ({ lines: [...] }); reading only its old single amount left those
        // lines off the proforma and under-billed the client.
        LOGISTICS_TYPES.forEach(lt => {
          const cost = snapshotLogistics[lt.id];
          if (!cost) return;
          getLogisticsLines(lt.id, lt.label, cost).forEach(line => {
            if (!(line.amount > 0)) return;
            const ltTotal = line.amount * (1 + (line.gst || 0) / 100);
            const desc = line.description && line.description !== lt.label ? `${lt.label} — ${line.description}` : lt.label;
            tableBody.push([tableBody.length + 1, desc, 1, 1, formatCurrencyPDF(line.amount), `${line.gst || 0}%`, formatCurrencyPDF(ltTotal)]);
            grandTotal += ltTotal;
          });
        });
      }

      autoTable(pdfDoc, {
        startY: y,
        head: [['#', 'Description', 'Qty', 'Days', 'Rate', 'GST %', 'Amount']],
        body: tableBody,
        theme: 'grid',
        margin: { top: BELOW_BANNER },
        headStyles: { fillColor: [41, 51, 61], fontSize: 8 },
        styles: { fontSize: 8, cellPadding: 2 },
        columnStyles: { 0: { cellWidth: 8 }, 2: { halign: 'center' }, 3: { halign: 'center' }, 4: { halign: 'right', cellWidth: 27 }, 5: { halign: 'center', cellWidth: 14 }, 6: { halign: 'right', cellWidth: 29 } },
        didDrawPage: () => { drawCompactHeader(); }
      });
      y = pdfDoc.lastAutoTable.finalY + 4;

      // Totals summary
      let summaryBody;
      if (usePkgCost) {
        summaryBody = [
          ['Package Cost (excl. GST)', formatCurrencyPDF(piData.package_cost)],
          [pkgSummary.label, formatCurrencyPDF(pkgSummary.gst)],
          ['Grand Total', formatCurrencyPDF(grandTotal)]
        ];
      } else {
        const subtotal = snapshotItems.reduce((a, i) => a + (i.amount || 0), 0) + LOGISTICS_TYPES.reduce((a, lt) => a + sumLogisticsRecord(snapshotLogistics[lt.id]).amount, 0);
        const totalGst = grandTotal - subtotal;
        summaryBody = [
          ['Subtotal (excl. GST)', formatCurrencyPDF(subtotal)],
          ['Total GST', formatCurrencyPDF(totalGst)],
          ['Grand Total', formatCurrencyPDF(grandTotal)]
        ];
      }

      autoTable(pdfDoc, {
        startY: y,
        body: summaryBody,
        theme: 'plain',
        margin: { top: BELOW_BANNER },
        styles: { fontSize: 9, cellPadding: 2 },
        columnStyles: { 0: { halign: 'right', fontStyle: 'bold', cellWidth: 120 }, 1: { halign: 'right', fontStyle: 'normal' } },
        didParseCell: (data) => {
          if (data.row.index === summaryBody.length - 1) {
            data.cell.styles.fontStyle = 'bold';
            data.cell.styles.fontSize = 11;
            data.cell.styles.textColor = [79, 70, 229];
          }
        },
        didDrawPage: () => { drawCompactHeader(); }
      });
      y = pdfDoc.lastAutoTable.finalY + 8;

      // ── BANK DETAILS ──────────────────────────────────────────────────────
      if (y + 90 > pageH - 12) { y = addNewPage(); }
      const defBank = getDefaultBank(org);
      if (defBank) {
        y = drawBankPanel(pdfDoc, defBank, { title: 'Payment Bank Details:', margin, y, fallbackName: org?.name, makeRoom });
      } else {
        addToast('No bank account is saved, so this Proforma Invoice has no bank details. Add one in Admin Tools → Bank Account Details, then press Save Bank Settings.', 'info');
      }

      const gstinNote = missingGstinNote(org, client);
      if (gstinNote) addToast(gstinNote, 'info');

      // Notes
      if (piData.notes) {
        pdfDoc.setFontSize(8);
        y = makeRoom(pdfDoc.splitTextToSize(`Notes: ${piData.notes}`, pageWidth - margin * 2).length * 4, y);
        pdfDoc.setFontSize(8);
        pdfDoc.setFont('helvetica', 'italic');
        pdfDoc.setTextColor(100, 100, 100);
        const noteLines = pdfDoc.splitTextToSize(`Notes: ${piData.notes}`, pageWidth - margin * 2);
        pdfDoc.text(noteLines, margin, y);
        pdfDoc.setTextColor(0, 0, 0);
        y += noteLines.length * 4 + 4;
      }

      // Disclaimer
      if (y + 8 > pageH - 12) { y = addNewPage(); }
      pdfDoc.setFontSize(8);
      pdfDoc.setFont('helvetica', 'italic');
      pdfDoc.setTextColor(150, 150, 150);
      pdfDoc.text('* This is a Proforma Invoice only and is NOT a Tax Invoice. Actual invoice will be raised after project completion.', margin, y);
      pdfDoc.setTextColor(0, 0, 0);
      y += 8;

      // Reference to T&C
      if (y + 50 > pageH - 12) { y = addNewPage(); }
      pdfDoc.setFontSize(8);
      pdfDoc.setFont('helvetica', 'italic');
      pdfDoc.setTextColor(80, 80, 80);
      pdfDoc.text('* Please read the Payment Terms and Conditions below before signing.', margin, y);
      pdfDoc.setTextColor(0, 0, 0);
      y += 6;

      // ── SIGNATURES ────────────────────────────────────────────────────────
      pdfDoc.setLineWidth(0.5);
      pdfDoc.setDrawColor(0, 0, 0);
      pdfDoc.line(margin, y + 15, margin + 60, y + 15);
      pdfDoc.setFont('helvetica', 'normal');
      pdfDoc.setFontSize(8);
      pdfDoc.text('Authorized Signatory', margin, y + 20);
      drawText(pdfDoc, `For ${org?.name || 'Company'}`, margin, y + 25, 85);
      pdfDoc.line(pageWidth - margin - 60, y + 15, pageWidth - margin, y + 15);
      pdfDoc.text("Client's Signature & Acceptance", pageWidth - margin - 60, y + 20);
      y += 32;

      // ── PAYMENT TERMS & CONDITIONS BOX ───────────────────────────────────
      const terms = piData.payment_terms || org?.payment_terms || '';
      if (terms) {
        pdfDoc.setFontSize(8);
        const termLines = pdfDoc.splitTextToSize(terms, pageWidth - margin * 2 - 8);
        const boxH = termLines.length * 4.5 + 14;
        y = makeRoom(boxH, y);
        pdfDoc.setFillColor(255, 251, 235);
        pdfDoc.setDrawColor(210, 180, 80);
        pdfDoc.setLineWidth(0.4);
        pdfDoc.rect(margin, y, pageWidth - margin * 2, boxH, 'FD');
        pdfDoc.setFontSize(8.5);
        pdfDoc.setFont('helvetica', 'bold');
        pdfDoc.setTextColor(120, 80, 0);
        pdfDoc.text('PAYMENT TERMS AND CONDITIONS', margin + 3, y + 7);
        pdfDoc.setLineWidth(0.2);
        pdfDoc.line(margin + 3, y + 9, margin + (pageWidth - margin * 2) - 3, y + 9);
        pdfDoc.setFont('helvetica', 'normal');
        pdfDoc.setFontSize(8);
        pdfDoc.setTextColor(60, 40, 0);
        pdfDoc.text(termLines, margin + 4, y + 13);
        pdfDoc.setTextColor(0, 0, 0);
        pdfDoc.setDrawColor(0, 0, 0);
      }

      // ── PAGE NUMBERS (post-process all pages) ────────────────────────────
      const totalPages = pdfDoc.internal.getNumberOfPages();
      for (let pg = 1; pg <= totalPages; pg++) {
        pdfDoc.setPage(pg);
        pdfDoc.setFontSize(7.5);
        pdfDoc.setFont('helvetica', 'normal');
        pdfDoc.setTextColor(140, 140, 140);
        pdfDoc.text(
          `Page ${pg} of ${totalPages}`,
          pageWidth - margin,
          pageH - 4,
          { align: 'right' }
        );
        pdfDoc.text(
          clipText(pdfDoc, `${piData.pi_no}  |  ${selectedProject.project_name}`, pageWidth - margin * 2 - 25),
          margin,
          pageH - 4
        );
        pdfDoc.setTextColor(0, 0, 0);
      }

      const fileName = `ProformaInvoice_${piData.pi_no.replace(/\//g, '-')}_${selectedProject.project_name.replace(/\s/g, '_')}.pdf`;
      if (ctx.deliver) return { doc: pdfDoc, filename: fileName };
      pdfDoc.save(fileName);
      return { doc: pdfDoc, filename: fileName };
    } catch (err) {
      console.error('Proforma Invoice PDF Error:', err);
      addToast('Failed to generate Proforma Invoice PDF', 'error');
    }
  };

  // Amounts in the challan tables: the column headers already say "Rs.".
  const plainAmount = (n) => formatCurrencyPDF(n).replace('Rs. ', '');

  /**
   * Delivery / return challan. ctx.canViewAmounts must be true for prices and GST
   * to be printed (challans → view_amounts). An unsaved entered total comes in as
   * ctx.override; otherwise the total saved for the challan is used.
   */
  export const printChallanPDF = async (challanData, ctx) => {
  const { getOrgSettings, clients, selectedProject, inventory, canViewAmounts = false } = ctx;
    try {
        const pdfDoc = new jsPDF();
        const pageWidth = pdfDoc.internal.pageSize.width;
        const pageHeight = pdfDoc.internal.pageSize.height;
        const orgSettings = await getOrgSettings();
        const isReturn = challanData.type === 'return';
        const displayChallanNo = isReturn ? `RET/${challanData.challan_no}` : challanData.challan_no;
        const todayStr = new Date(challanData.date).toLocaleDateString('en-IN');
        const consignee = getConsignee(selectedProject, clients.find(c => c.id === selectedProject?.client_id));
        const override = ctx.override !== undefined ? ctx.override : getChallanOverride(selectedProject, challanData).override;
        const value = computeChallanValue({
            items: challanData.items || [], projectItems: selectedProject?.items || [], override,
            orgGstin: orgSettings?.gstin, clientGstin: consignee.gstin,
        });

        // --- Header Section (Org Details) ---
        let y = 15;
        if (orgSettings?.logo) {
            try {
                pdfDoc.addImage(orgSettings.logo, 'JPEG', 14, 10, 25, 25);
            } catch (e) { console.warn("Logo add failed", e); }
        }

        const headerBottom = drawColumn(pdfDoc, [
            { text: orgSettings?.name || "RENTAL OPS", size: 16, style: 'bold' },
            { text: orgSettings?.address, size: 9 },
            { text: `${gstinLine(orgSettings?.gstin)}${orgSettings?.pan ? `     PAN: ${orgSettings.pan}` : ''}`, size: 9 },
        ], 45, 18, 80);
        y = Math.max(40, headerBottom + 1);

        // Title
        pdfDoc.setFontSize(14);
        pdfDoc.setFont("helvetica", "bold");
        pdfDoc.text(isReturn ? "RETURN CHALLAN" : "DELIVERY CHALLAN", pageWidth - 14, 20, { align: 'right' });
        pdfDoc.setFontSize(8);
        pdfDoc.setFont("helvetica", "normal");
        pdfDoc.text(isReturn ? "(Material Returning from Project)" : "(Authority to carry inventory for Project Execution)", pageWidth - 14, 25, { align: 'right' });

        pdfDoc.setFontSize(10);
        pdfDoc.text(`Challan No: ${displayChallanNo}`, pageWidth - 14, 32, { align: 'right' });
        pdfDoc.text(`Date: ${todayStr}`, pageWidth - 14, 37, { align: 'right' });

        pdfDoc.setLineWidth(0.5); pdfDoc.line(14, y, pageWidth - 14, y);
        y += 5;

        // --- Consignee & Transport Details ---
        const transport = challanData.transport || {};

        // Left: Consignee
        const consigneeBottom = drawColumn(pdfDoc, [
            { text: isReturn ? "Received From (Client):" : "Consignee (Client):", size: 10, style: 'bold' },
            { text: consignee.name || '-', size: 10 },
            { text: consignee.address || "Address not available", size: 10 },
            { text: gstinLine(consignee.gstin), size: 10 },
        ], 14, y, 90);

        // Right: Transport & Project
        const returnTo = orgSettings?.address ? 'Warehouse / Office' : 'Warehouse';
        const projectBottom = drawColumn(pdfDoc, [
            { text: `Project: ${selectedProject?.project_name || '-'}`, size: 10 },
            { text: `Venue: ${selectedProject?.venue || '-'}`, size: 10 },
            { text: isReturn ? `Return To: ${returnTo}` : `Dispatch To: ${transport.dispatch_address || selectedProject?.venue || '-'}`, size: 10 },
        ], 110, y, pageWidth - 14 - 110);

        y = drawPanel(pdfDoc, {
            x: 14, y: Math.max(consigneeBottom, projectBottom) + 1, width: pageWidth - 28, border: [0, 0, 0],
            columns: [
                [{ text: `Transport Mode: ${transport.mode || '-'}`, size: 9 }, { text: `Driver: ${transport.driver_name || '-'} (${transport.driver_mobile || '-'})`, size: 9, gap: 1 }],
                [{ text: `Vehicle No: ${transport.vehicle_no || '-'}`, size: 9 }],
                [{ text: `E-Way Bill: ${transport.eway_bill || '-'}`, size: 9 }],
            ],
        }) + 6;

        // --- Inventory Table ---
        const marks = value.lines.map(l => isReturnable(l, inventory.find(inv => inv.id === l.item_id)));
        const rows = value.lines.map((l, idx) => {
            const invItem = inventory.find(inv => inv.id === l.item_id);
            const serials = (l.serial_numbers || []).length > 0 ? l.serial_numbers.join(', ') : (invItem?.serial_number || '-');
            const description = [l.item_name, `SN: ${serials}`];
            if (!isReturn) description.push(marks[idx] ? 'Returnable (on rent)' : 'Not returnable');
            const base = [idx + 1, description.join('\n'), invItem?.hsn_code || '-', l.qty, l.days || '-'];
            if (!canViewAmounts) return base;
            return [...base, value.overridden ? '-' : plainAmount(l.rate), plainAmount(l.taxable), `${l.gstRate}%`, plainAmount(l.gstAmt), plainAmount(l.total)];
        });

        const baseHead = ['#', 'Description', 'HSN/SAC', 'Qty', 'Days'];
        autoTable(pdfDoc, {
            startY: y,
            head: [canViewAmounts ? [...baseHead, 'Rate (Rs.)', 'Taxable (Rs.)', 'GST %', 'GST (Rs.)', 'Total (Rs.)'] : baseHead],
            body: rows,
            theme: 'grid',
            margin: { left: 14, right: 14 },
            styles: { fontSize: 7.5, cellPadding: 1.5, overflow: 'linebreak' },
            headStyles: { fillColor: [50, 50, 50], textColor: 255 },
            columnStyles: canViewAmounts ? {
                0: { cellWidth: 7 },
                1: { cellWidth: 44 },
                2: { cellWidth: 16 },
                3: { cellWidth: 10, halign: 'center' },
                4: { cellWidth: 11, halign: 'center' },
                5: { cellWidth: 18, halign: 'right' },
                6: { cellWidth: 22, halign: 'right' },
                7: { cellWidth: 13, halign: 'center' },
                8: { cellWidth: 18, halign: 'right' },
                9: { cellWidth: 23, halign: 'right' }
            } : {
                0: { cellWidth: 10 },
                2: { cellWidth: 25 },
                3: { cellWidth: 18, halign: 'center' },
                4: { cellWidth: 18, halign: 'center' }
            }
        });
        y = pdfDoc.lastAutoTable.finalY + 5;

        // --- GST total for each rate ---
        if (canViewAmounts) {
            const heads = value.isIntra ? ['CGST (Rs.)', 'SGST (Rs.)'] : ['IGST (Rs.)'];
            const taxCells = (r) => (value.isIntra ? [plainAmount(r.cgst), plainAmount(r.sgst)] : [plainAmount(r.igst)]);
            autoTable(pdfDoc, {
                startY: y,
                head: [['GST Rate', 'Taxable (Rs.)', ...heads, 'Total GST (Rs.)', 'Total (Rs.)']],
                body: value.byRate.map(r => [`${r.rate}%`, plainAmount(r.taxable), ...taxCells(r), plainAmount(r.gst), plainAmount(r.total)]),
                foot: [['Total', plainAmount(value.totals.taxable), ...taxCells(value.totals), plainAmount(value.totals.gst), plainAmount(value.totals.total)]],
                theme: 'grid',
                pageBreak: 'avoid',
                margin: { left: 14, right: 14 },
                styles: { fontSize: 7.5, cellPadding: 1.5, halign: 'right' },
                headStyles: { fillColor: [50, 50, 50], textColor: 255 },
                footStyles: { fillColor: [235, 235, 235], textColor: 0, fontStyle: 'bold' },
                columnStyles: { 0: { halign: 'left' } }
            });
            y = pdfDoc.lastAutoTable.finalY + 4;
            pdfDoc.setFontSize(7.5);
            pdfDoc.setFont("helvetica", "italic");
            const note = value.overridden ? 'Item values are shares of the agreed total for this challan. ' : '';
            pdfDoc.text(`${note}This is not a tax invoice.`, 14, y);
            pdfDoc.setFont("helvetica", "normal");
        }

        let finalY = y + 8;
        const makeRoom = (height) => {
            if (finalY + height > pageHeight - 10) { pdfDoc.addPage(); finalY = 20; }
        };

        if (orgSettings?.challan_terms) {
            pdfDoc.setFontSize(8);
            const terms = pdfDoc.splitTextToSize(orgSettings.challan_terms, pageWidth - 28);
            makeRoom(10 + (terms.length * 3.5));
            pdfDoc.setFontSize(9);
            pdfDoc.setFont("helvetica", "bold");
            pdfDoc.text("Terms & Conditions:", 14, finalY);
            pdfDoc.setFont("helvetica", "normal");
            pdfDoc.setFontSize(8);
            pdfDoc.text(terms, 14, finalY + 5);
            finalY += 10 + (terms.length * 3.5);
        }

        // --- Footer / Declarations ---
        let declaration;
        if (isReturn) {
            declaration = ['1. Material returning from project site to warehouse.', '2. Not for sale.'];
        } else if (marks.every(Boolean)) {
            declaration = ['1. The goods are being transported for project execution purpose only and not for sale.', '2. The goods will be returned to the consignor after completion of the project.'];
        } else if (marks.some(Boolean)) {
            declaration = ['1. The goods are being transported for project execution. Returnable items are not for sale.', '2. Items marked "Returnable" will be returned to the consignor after completion of the project.'];
        } else {
            declaration = ['1. The goods are being transported for project execution.', '2. The items on this challan are not returnable.'];
        }
        makeRoom(42);
        pdfDoc.setFontSize(8);
        pdfDoc.text("Declaration:", 14, finalY);
        pdfDoc.text(declaration[0], 14, finalY + 5);
        pdfDoc.text(declaration[1], 14, finalY + 9);

        pdfDoc.setLineWidth(0.5);
        pdfDoc.line(14, finalY + 25, 80, finalY + 25);
        pdfDoc.text("Authorized Signatory", 14, finalY + 30);
        drawText(pdfDoc, `For ${orgSettings?.name || 'Company'}`, 14, finalY + 34, 90);

        pdfDoc.line(pageWidth - 90, finalY + 25, pageWidth - 14, finalY + 25);
        pdfDoc.text(isReturn ? "Sender's Signature (Client)" : "Receiver's Signature & Stamp", pageWidth - 90, finalY + 30);

        const gstinNote = missingGstinNote(orgSettings, consignee);
        if (gstinNote) notify(gstinNote, 'info');

        const filename = `${isReturn ? 'Return' : 'Delivery'}_Challan_${displayChallanNo.replace(/\//g, '-')}.pdf`;
        if (!ctx.deliver) pdfDoc.save(filename);
        return { doc: pdfDoc, filename };
    } catch (error) {
        console.error("Challan PDF Error:", error);
        notify("Failed to generate Challan PDF. See console for details.", 'error');
    }
  };

  /** E-way bill file contents, using the same values and GST as the challan. */
  export const buildEWayBillData = ({ org, client, project, items, override = null, transport = {}, inventory = [] }) => {
    const consignee = getConsignee(project, client);
    const value = computeChallanValue({ items, projectItems: project?.items || [], override, orgGstin: org.gstin, clientGstin: consignee.gstin });
    return {
        "supplyType": "O",
        "subSupplyType": "8", // Exhibition or Fairs
        "docType": "CHL",
        "docNo": "DRAFT",
        "docDate": new Date().toLocaleDateString('en-IN'),
        "fromGstin": org.gstin || "URP",
        "fromTrdName": org.name || "",
        "fromAddr1": org.address || "",
        "fromPlace": "",
        "fromPincode": 100000, // Placeholder
        "toGstin": consignee.gstin || "URP",
        "toTrdName": consignee.name || "",
        "toAddr1": consignee.address || "",
        "toPlace": "",
        "toPincode": 100000, // Placeholder
        "itemList": value.lines.map(line => ({
            "productName": line.item_name,
            "hsnCode": parseInt(inventory.find(i=>i.id===line.item_id)?.hsn_code || 0),
            "quantity": parseInt(line.qty),
            "qtyUnit": "NOS",
            "taxableAmount": line.taxable,
            "sgstRate": value.isIntra ? line.gstRate / 2 : 0,
            "cgstRate": value.isIntra ? line.gstRate / 2 : 0,
            "igstRate": value.isIntra ? 0 : line.gstRate
        })),
        "transMode": transport.mode === 'Road' ? 1 : ['Rail', 'Train'].includes(transport.mode) ? 2 : transport.mode === 'Air' ? 3 : 4,
        "transDistance": 0,
        "transporterName": "",
        "transDocNo": transport.eway_bill || "",
        "transDocDate": new Date().toLocaleDateString('en-IN'),
        "vehicleNo": transport.vehicle_no || ""
    };
  };

  export const downloadEWayBillJSON = async (ctx) => {
  const { getOrgSettings, clients, selectedProject, items, override, inventory, challanForm } = ctx;
    const orgSettings = await getOrgSettings();
    const client = clients.find(c => c.id === selectedProject.client_id);

    if (!orgSettings || !client) return notify("Organization or Client details missing.", 'error');
    if (items.length === 0) return notify("Select items first.", 'error');

    const ewayData = buildEWayBillData({ org: orgSettings, client, project: selectedProject, items, override, transport: challanForm, inventory });

    const blob = new Blob([JSON.stringify(ewayData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `EWayBill_${selectedProject.challan_no || 'Draft'}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

export const generateManagementReportPDF = async (ctx) => {
  const {
    selectedProject, canViewProjectFinancials, addToast, getOrgSettings, clients,
    calculateProjectTotals, outsourcingRows, expenseByEmployeeCategory,
    payments, timeLogs, employees, lifecycle,
  } = ctx;
  if (!selectedProject) return;
  if (!canViewProjectFinancials) {
    addToast('Access denied: management report is restricted.', 'error');
    return;
  }
  try {
    const doc = new jsPDF();
    const org = await getOrgSettings();
    const client = (clients || []).find(c => c.id === selectedProject.client_id);
    const totals = calculateProjectTotals();
    const pageW = doc.internal.pageSize.width;
    const pageH = doc.internal.pageSize.height;
    const mX = 14;

    const empName = (id) => (employees || []).find(e => e.id === id)?.name || id || '—';
    const empObj = (id) => (employees || []).find(e => e.id === id) || {};

    const drawCompactHeader = () => {
      const pg = doc.internal.getCurrentPageInfo().pageNumber;
      if (pg === 1) return;
      doc.setFillColor(37, 99, 235);
      doc.rect(mX, 6, pageW - mX * 2, 12, 'F');
      doc.setFontSize(9); doc.setFont('helvetica', 'bold'); doc.setTextColor(255, 255, 255);
      doc.text('Project Management Report', mX + 3, 14);
      doc.text(clipText(doc, selectedProject.project_name, 110), pageW - mX - 3, 14, { align: 'right' });
      doc.setTextColor(0, 0, 0); doc.setFont('helvetica', 'normal');
    };
    const sectionTitle = (title, yy) => {
      if (yy + 16 > pageH - 14) { doc.addPage(); drawCompactHeader(); yy = 24; }
      doc.setFillColor(37, 99, 235);
      doc.rect(mX, yy, pageW - mX * 2, 7, 'F');
      doc.setFontSize(10); doc.setFont('helvetica', 'bold'); doc.setTextColor(255, 255, 255);
      doc.text(title, mX + 2, yy + 5);
      doc.setTextColor(0, 0, 0); doc.setFont('helvetica', 'normal');
      return yy + 11;
    };

    // ── Title block ──
    let y = 16;
    if (org?.logo) { try { doc.addImage(org.logo, 'JPEG', mX, y - 4, 22, 22); } catch (e) { /* no logo */ } }
    const titleX = mX + (org?.logo ? 26 : 0);
    y = Math.max(drawColumn(doc, [
      { text: org?.name || 'Company', size: 15, style: 'bold', color: [37, 99, 235] },
      { text: 'PROJECT MANAGEMENT REPORT', size: 13, style: 'bold', gap: 1 },
    ], titleX, y + 3, pageW - mX - titleX), org?.logo ? 36 : 0);
    doc.setDrawColor(200); doc.line(mX, y, pageW - mX, y); y += 6;

    doc.setFontSize(9);
    const leftInfo = [['Project', selectedProject.project_name], ['Client', client?.name], ['Venue', selectedProject.venue]];
    const rightInfo = [['Status', selectedProject.status], ['Period', `${fmtDate(selectedProject.start_date)} - ${fmtDate(selectedProject.end_date)}`], ['Generated', new Date().toLocaleDateString('en-IN')]];
    const half = (pageW - mX * 2) / 2;
    y = Math.max(drawPairs(doc, leftInfo, mX, y, 18, half - 4), drawPairs(doc, rightInfo, pageW / 2, y, 22, half)) + 4;

    // ── Lifecycle strip ──
    if (lifecycle && Array.isArray(lifecycle.stages)) {
      const stages = lifecycle.stages;
      const segW = (pageW - mX * 2) / stages.length;
      stages.forEach((st, i) => {
        const active = !lifecycle.cancelled && i <= lifecycle.current;
        if (active) doc.setFillColor(37, 99, 235); else doc.setFillColor(226, 232, 240);
        doc.roundedRect(mX + i * segW + 1, y, segW - 2, 6, 1, 1, 'F');
        doc.setFontSize(7.5); doc.setFont('helvetica', active ? 'bold' : 'normal');
        if (active) doc.setTextColor(255, 255, 255); else doc.setTextColor(100, 116, 139);
        doc.text(st, mX + i * segW + segW / 2, y + 4, { align: 'center' });
      });
      doc.setTextColor(0, 0, 0); doc.setFont('helvetica', 'normal');
      y += 12;
    }

    // ── 1. Profitability & Payment ──
    y = sectionTitle('1. Profitability & Payment Status', y);
    const revenueBase = totals.equipment + totals.logistics;
    const costBase = totals.outsourcing + totals.direct_expense;
    const opMargin = revenueBase - costBase;
    const marginPct = revenueBase > 0 ? (opMargin / revenueBase * 100).toFixed(1) : '0.0';
    const grand = getProjectGrandTotal(selectedProject);
    const received = (payments || []).filter(p => p.project_id === selectedProject.id).reduce((s, p) => s + parseFloat(p.amount || 0), 0);
    const outstanding = grand - received;
    autoTable(doc, {
      margin: { top: 24 },
      startY: y,
      head: [['Financial Summary', 'Amount']],
      body: [
        ['Equipment Revenue (base)', formatCurrencyPDF(totals.equipment)],
        ['Logistics Revenue (base)', formatCurrencyPDF(totals.logistics)],
        ['Total Revenue (excl. GST)', formatCurrencyPDF(revenueBase)],
        ['Outsourcing Cost (base)', formatCurrencyPDF(totals.outsourcing)],
        ['Direct Expenses', formatCurrencyPDF(totals.direct_expense)],
        ['Total Cost (excl. GST)', formatCurrencyPDF(costBase)],
        [`Operating Profit / Loss  (Margin ${marginPct}%)`, formatCurrencyPDF(opMargin)],
        ['Invoice Grand Total (incl. GST)', formatCurrencyPDF(grand)],
        ['Received', formatCurrencyPDF(received)],
        ['Outstanding', formatCurrencyPDF(outstanding)],
        ['Net GST Payable', formatCurrencyPDF(totals.gst_payable)],
      ],
      didParseCell: (d) => {
        if (d.section !== 'body') return;
        if ([2, 5].includes(d.row.index)) d.cell.styles.fontStyle = 'bold';
        if (d.row.index === 6) { d.cell.styles.fontStyle = 'bold'; d.cell.styles.fillColor = [240, 253, 250]; }
        if (d.row.index === 9 && d.column.index === 1) { d.cell.styles.fontStyle = 'bold'; d.cell.styles.textColor = outstanding > 0.5 ? [185, 28, 28] : [5, 150, 105]; }
      },
      theme: 'grid', styles: { fontSize: 8.5, cellPadding: 1.8 }, headStyles: { fillColor: [37, 99, 235] },
      columnStyles: { 1: { halign: 'right' } },
      didDrawPage: drawCompactHeader,
    });
    y = doc.lastAutoTable.finalY + 6;

    // ── 2. Equipment & Resources Allocated ──
    y = sectionTitle('2. Equipment & Resources Allocated', y);
    const items = selectedProject.items || [];
    const itemRows = items.map(it => [it.item_name || '—', it.qty || 0, it.days || 0, formatCurrencyPDF(it.rate || 0), formatCurrencyPDF(it.total || 0)]);
    const itemQty = items.reduce((s, it) => s + (parseInt(it.qty) || 0), 0);
    const itemsTotal = items.reduce((s, it) => s + (it.total || 0), 0);
    autoTable(doc, {
      margin: { top: 24 },
      startY: y,
      head: [['Equipment / Item', 'Qty', 'Days', 'Rate', 'Value']],
      body: itemRows.length ? itemRows : [['No equipment allocated', '', '', '', '']],
      foot: itemRows.length ? [['Total', itemQty, '', '', formatCurrencyPDF(itemsTotal)]] : undefined,
      theme: 'grid', styles: { fontSize: 8, cellPadding: 1.6 }, headStyles: { fillColor: [37, 99, 235] },
      footStyles: { fillColor: [239, 246, 255], textColor: [30, 64, 175], fontStyle: 'bold' },
      columnStyles: { 1: { halign: 'center' }, 2: { halign: 'center' }, 3: { halign: 'right' }, 4: { halign: 'right' } },
      didDrawPage: drawCompactHeader,
    });
    y = doc.lastAutoTable.finalY + 6;

    // ── 3. Outsourced Resources (Vendors) ──
    y = sectionTitle('3. Outsourced Resources (Vendors)', y);
    const vRows = (outsourcingRows || []).map(r => [r.vendor, r.item, r.qty, r.days, formatCurrencyPDF(r.base), `${r.gstRate}%`, formatCurrencyPDF(r.total)]);
    const vTotal = (outsourcingRows || []).reduce((s, r) => s + (r.total || 0), 0);
    autoTable(doc, {
      margin: { top: 24 },
      startY: y,
      head: [['Vendor', 'Item', 'Qty', 'Days', 'Base', 'GST%', 'Total']],
      body: vRows.length ? vRows : [['No outsourcing', '', '', '', '', '', '']],
      foot: vRows.length ? [['Total', '', '', '', '', '', formatCurrencyPDF(vTotal)]] : undefined,
      theme: 'grid', styles: { fontSize: 8, cellPadding: 1.6 }, headStyles: { fillColor: [220, 38, 38] },
      footStyles: { fillColor: [254, 242, 242], textColor: [153, 27, 27], fontStyle: 'bold' },
      columnStyles: { 2: { halign: 'center' }, 3: { halign: 'center' }, 4: { halign: 'right' }, 5: { halign: 'center' }, 6: { halign: 'right' } },
      didDrawPage: drawCompactHeader,
    });
    y = doc.lastAutoTable.finalY + 6;

    // ── 4. Human Resources — Deployment & Execution ──
    y = sectionTitle('4. Human Resources - Deployment & Execution', y);
    // Attendance attribution: (a) logs explicitly tagged to this project (Site
    // check-in with the project selected), plus (b) an assigned employee's logs
    // that fall within the project window even if they forgot to tag it — so the
    // execution picture is complete. Deduped by log id.
    const assignedSet = new Set(selectedProject.assigned_employees || []);
    const winStart = new Date(selectedProject.setup_date || selectedProject.start_date || 0);
    winStart.setHours(0, 0, 0, 0);
    const winEnd = new Date(selectedProject.end_date || selectedProject.start_date || 0);
    winEnd.setHours(23, 59, 59, 999);
    const projLogs = (timeLogs || []).filter(l => {
      const id = l.employeeId || l.employee_id;
      if (l.project_id === selectedProject.id) return true;
      if (!l.project_id && id && assignedSet.has(id)) {
        const t = new Date(l.checkIn || l.date || 0);
        return t >= winStart && t <= winEnd;
      }
      return false;
    });
    // Hours on-site = check-in to check-out; Hours worked = net of geo/late penalties.
    const grossLogHours = (l) => (l?.checkIn && l?.checkOut)
      ? Math.max(0, (new Date(l.checkOut) - new Date(l.checkIn)) / 3600000) : 0;
    const hrMap = new Map();
    projLogs.forEach(l => {
      const id = l.employeeId || l.employee_id;
      if (!id) return;
      const worked = getLogHours(l);       // net hours actually used on the show
      const onsite = grossLogHours(l);     // total hours present at the show
      const rate = getHourlyRateForDate(empObj(id), l.checkIn || l.date || new Date());
      if (!hrMap.has(id)) hrMap.set(id, { shifts: 0, onsite: 0, worked: 0, cost: 0, rate });
      const m = hrMap.get(id);
      m.shifts += 1; m.onsite += onsite; m.worked += worked; m.cost += worked * (rate || 0); m.rate = rate;
    });
    (selectedProject.assigned_employees || []).forEach(id => {
      if (!hrMap.has(id)) hrMap.set(id, { shifts: 0, onsite: 0, worked: 0, cost: 0, rate: getHourlyRateForDate(empObj(id), selectedProject.start_date) });
    });
    const hrRows = Array.from(hrMap.entries()).map(([id, m]) => [
      empName(id), m.shifts, m.onsite.toFixed(1), m.worked.toFixed(1), formatCurrencyPDF(m.rate || 0), formatCurrencyPDF(m.cost),
    ]);
    const totOnsite = Array.from(hrMap.values()).reduce((s, m) => s + m.onsite, 0);
    const totWorked = Array.from(hrMap.values()).reduce((s, m) => s + m.worked, 0);
    const totalLabour = Array.from(hrMap.values()).reduce((s, m) => s + m.cost, 0);
    autoTable(doc, {
      margin: { top: 24 },
      startY: y,
      head: [['Employee', 'Days', 'Hrs On-Site', 'Hrs Worked', 'Rate/Hr', 'Cost to Project']],
      body: hrRows.length ? hrRows : [['No staff deployed', '', '', '', '', '']],
      foot: hrRows.length ? [['Total', projLogs.length, totOnsite.toFixed(1), totWorked.toFixed(1), '', formatCurrencyPDF(totalLabour)]] : undefined,
      theme: 'grid', styles: { fontSize: 8, cellPadding: 1.6 }, headStyles: { fillColor: [124, 58, 237] },
      footStyles: { fillColor: [245, 243, 255], textColor: [91, 33, 182], fontStyle: 'bold' },
      columnStyles: { 1: { halign: 'center' }, 2: { halign: 'center' }, 3: { halign: 'center' }, 4: { halign: 'right' }, 5: { halign: 'right' } },
      didDrawPage: drawCompactHeader,
    });
    y = doc.lastAutoTable.finalY + 3;
    if (y + 6 > pageH - 14) { doc.addPage(); drawCompactHeader(); y = 24; }
    doc.setFontSize(7); doc.setFont('helvetica', 'italic'); doc.setTextColor(120, 120, 120);
    doc.text('Hrs On-Site = check-in to check-out; Hrs Worked = net of penalties; Cost = Hrs Worked x Rate (indicative, excluded from P&L).', mX, y + 2);
    y += 3.5;
    doc.text('Sourced from attendance tagged to this project, plus assigned staff who checked in during the project dates. 0 hrs = no attendance captured for that person.', mX, y + 2);
    doc.setTextColor(0, 0, 0); doc.setFont('helvetica', 'normal');
    y += 8;

    // ── 5. Execution & Delivery Timeline ──
    y = sectionTitle('5. Execution & Delivery Timeline', y);
    const challans = selectedProject.challans || [];
    const chRows = challans.map(c => [
      (c.type === 'return' ? 'RET/' : '') + (c.challan_no || '—'),
      c.type === 'return' ? 'Return' : 'Delivery',
      fmtDate(c.date),
      (c.items || []).length,
      c.transport?.vehicle_no || '—',
    ]);
    autoTable(doc, {
      margin: { top: 24 },
      startY: y,
      head: [['Challan No', 'Type', 'Date', '# Items', 'Vehicle']],
      body: chRows.length ? chRows : [['No challans issued', '', '', '', '']],
      theme: 'grid', styles: { fontSize: 8, cellPadding: 1.6 }, headStyles: { fillColor: [2, 132, 199] },
      columnStyles: { 3: { halign: 'center' } },
      didDrawPage: drawCompactHeader,
    });
    y = doc.lastAutoTable.finalY + 4;
    if (y + 6 > pageH - 14) { doc.addPage(); drawCompactHeader(); y = 24; }
    doc.setFontSize(8);
    doc.text(`Milestones -  Setup: ${fmtDate(selectedProject.setup_date)}   |   Start: ${fmtDate(selectedProject.start_date)}   |   End: ${fmtDate(selectedProject.end_date)}`, mX, y + 2);
    y += 8;

    // ── 6. Expense Breakdown ──
    y = sectionTitle('6. Expense Breakdown (by Employee & Category)', y);
    const exRows = (expenseByEmployeeCategory || []).map(r => [r.employee, r.category, formatCurrencyPDF(r.total)]);
    const exTotal = (expenseByEmployeeCategory || []).reduce((s, r) => s + (r.total || 0), 0);
    autoTable(doc, {
      margin: { top: 24 },
      startY: y,
      head: [['Employee', 'Category', 'Amount']],
      body: exRows.length ? exRows : [['No expenses recorded', '', '']],
      foot: exRows.length ? [['Total', '', formatCurrencyPDF(exTotal)]] : undefined,
      theme: 'grid', styles: { fontSize: 8, cellPadding: 1.6 }, headStyles: { fillColor: [16, 185, 129] },
      footStyles: { fillColor: [236, 253, 245], textColor: [6, 95, 70], fontStyle: 'bold' },
      columnStyles: { 2: { halign: 'right' } },
      didDrawPage: drawCompactHeader,
    });

    // ── Page numbers ──
    const totalPages = doc.internal.getNumberOfPages();
    for (let pg = 1; pg <= totalPages; pg++) {
      doc.setPage(pg);
      doc.setFontSize(7.5); doc.setFont('helvetica', 'normal'); doc.setTextColor(140, 140, 140);
      doc.text(`Page ${pg} of ${totalPages}`, pageW - mX, pageH - 5, { align: 'right' });
      doc.text(`${org?.name || ''} - Management Report`, mX, pageH - 5);
      doc.setTextColor(0, 0, 0);
    }

    const safe = (selectedProject.project_name || 'project').replace(/\s+/g, '_').replace(/[^a-zA-Z0-9_-]/g, '');
    const fileName = `Management_Report_${safe}.pdf`;
    if (ctx.deliver) return { doc, filename: fileName };
    doc.save(fileName);
    return { doc, filename: fileName };
  } catch (err) {
    console.error('Management Report PDF Error:', err);
    addToast('Failed to generate Management Report PDF', 'error');
  }
};
