/** Purchase order and vendor allocation summary — extracted from Outsourcing.jsx. */
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { formatCurrencyPDF } from '../helpers';
import { drawColumn, gstinLine } from './layout';

export const generatePurchaseOrderPDF = async (po, ctx) => {
  const { mode = 'print', getOrgSettings, clients, projects = [], selectedProject = null, addToast } = ctx;
      try {
      const doc = new jsPDF();
      const org = await getOrgSettings();
      const vendor = clients.find(c => c.id === po.vendor_id) || { name: po.vendor_name || 'Vendor', address: '' };
      const vendorHasGST = !!(vendor.gstin && vendor.gstin.trim());
      // GST is DISPLAYED whenever the PO actually carries GST (a stored gst_amount),
      // never suppressed merely because the vendor lacks a GSTIN — GST is always
      // calculated + stored, and the PDF follows the stored figure. The
      // "Unregistered Vendor" note below stays informational.
      const poGstAmount = po.gst_amount !== undefined
        ? po.gst_amount
        : (po.items || []).reduce((s, it) => s + ((parseFloat(it.tax_amount) || 0) - (parseFloat(it.amount) || 0)), 0);
      const poHasGST = (parseFloat(poGstAmount) || 0) > 0.005;
      const pageWidth = doc.internal.pageSize.width;
      const pageHeight = doc.internal.pageSize.height;
      const margin = 10;

      // Find project details if not selected
      let projectDetails = selectedProject;
      if (!projectDetails) {
          projectDetails = projects.find(p => (p.purchase_orders || []).some(order => order.id === po.id));
      }

      if (org?.logo) {
          try {
              doc.addImage(org.logo, 'JPEG', margin, 10, 25, 25);
          } catch (e) { console.warn("Logo add failed", e); }
      }

      doc.setFontSize(14); doc.text("PURCHASE ORDER", pageWidth - margin, 20, { align: 'right' });
      doc.setFontSize(8); doc.text(`PO No: ${po.po_no}`, pageWidth - margin, 30, { align: 'right' });
      doc.text(`Date: ${new Date(po.date).toLocaleDateString()}`, pageWidth - margin, 35, { align: 'right' });

      const label = (text) => ({ text, size: 9, style: 'bold' });
      const buyerBottom = drawColumn(doc, [
          label('Buyer:'), { text: org?.name || 'Company Name', gap: 1 }, { text: org?.address }, { text: gstinLine(org?.gstin) },
      ], margin, 50, 90);
      const vendorBottom = drawColumn(doc, [
          label('Vendor:'), { text: vendor.name, gap: 1 }, { text: vendor.address },
          vendorHasGST
            ? { text: gstinLine(vendor.gstin) }
            : { text: '(No GST / Unregistered Vendor)', color: [180, 80, 0] },
      ], 110, 50, pageWidth - margin - 110);

      let y = Math.max(buyerBottom, vendorBottom) + 5;

      // --- Added Project Details ---
      if (projectDetails) {
          const projectBottom = drawColumn(doc, [
              { text: 'Project Details:', style: 'bold' },
              { text: `Project: ${projectDetails.project_name}`, gap: 1 },
              { text: `Dates: ${projectDetails.start_date} to ${projectDetails.end_date}${projectDetails.setup_date ? ` | Setup: ${projectDetails.setup_date}` : ''}` },
          ], margin, y, 92);
          const venueBottom = drawColumn(doc, [{ text: `Venue: ${projectDetails.venue || '-'}` }], 110, y + 4.6, pageWidth - margin - 110);
          y = Math.max(projectBottom, venueBottom) + 5;
      }
      // -----------------------------

      y = drawColumn(doc, [{ text: `Subject: ${po.subject || '-'}` }], margin, y, pageWidth - margin * 2) + 4;

      const rows = poHasGST
        ? (po.items || []).map((item) => [
            item.item_name + (item.description ? `\n(${item.description})` : ''),
            item.qty,
            item.days,
            formatCurrencyPDF(item.rate),
            formatCurrencyPDF(item.amount),
            `${item.gst}%`,
            formatCurrencyPDF(item.tax_amount)
          ])
        : (po.items || []).map((item) => [
            item.item_name + (item.description ? `\n(${item.description})` : ''),
            item.qty,
            item.days,
            formatCurrencyPDF(item.rate),
            formatCurrencyPDF(item.amount)
          ]);

      autoTable(doc, {
          startY: y,
          head: [poHasGST
            ? ['Item', 'Qty', 'Days', 'Rate', 'Base Amt', 'GST %', 'Total Amt']
            : ['Item', 'Qty', 'Days', 'Rate', 'Amount']
          ],
          body: rows,
          theme: 'grid',
          headStyles: { fillColor: [50, 50, 50] },
          styles: { cellPadding: 2, fontSize: 7, valign: 'middle' },
          columnStyles: poHasGST ? {
              0: { cellWidth: 'auto' },
              1: { cellWidth: 12, halign: 'center' },
              2: { cellWidth: 12, halign: 'center' },
              3: { cellWidth: 25, halign: 'right' },
              4: { cellWidth: 28, halign: 'right' },
              5: { cellWidth: 12, halign: 'center' },
              6: { cellWidth: 32, halign: 'right' }
          } : {
              0: { cellWidth: 'auto' },
              1: { cellWidth: 14, halign: 'center' },
              2: { cellWidth: 14, halign: 'center' },
              3: { cellWidth: 30, halign: 'right' },
              4: { cellWidth: 35, halign: 'right' }
          },
          margin: { top: 20, bottom: 20, left: margin, right: margin }
      });

      let finalY = (doc.lastAutoTable ? doc.lastAutoTable.finalY : y) + 10;

      // Pagination Helper
      const checkAddPage = (heightNeeded) => {
          if (finalY + heightNeeded > pageHeight - 20) {
              doc.addPage();
              finalY = 20;
              return true;
          }
          return false;
      };

      // Cost Breakdown for POs with costs object
      if (po.costs) {
        checkAddPage(40);
        doc.setFontSize(8);
        doc.setFont("helvetica", "bold");
        doc.text("Cost Breakdown:", margin, finalY);
        finalY += 5;
        doc.setFont("helvetica", "normal");

        const costItems = [
            { label: po.is_package ? "Package Cost" : "Equipment Cost", value: po.costs.equipment },
            { label: "Labour Cost", value: po.costs.labour },
            { label: "Transport Cost", value: po.costs.transport },
            { label: "Travel Cost", value: po.costs.travel },
            { label: "F&B Cost", value: po.costs.fnb },
            { label: "Accommodation Cost", value: po.costs.accommodation },
            { label: "Misc Cost", value: po.costs.misc },
        ].filter(c => c.value > 0);

        costItems.forEach(c => {
            doc.text(c.label, margin, finalY);
            doc.text(formatCurrencyPDF(c.value), margin + 50, finalY, { align: 'right' });
            finalY += 4;
        });
        finalY += 5;
      }

      // Calculate Totals
      const totalBase = po.subtotal !== undefined ? po.subtotal : (po.items || []).reduce((sum, item) => sum + (parseFloat(item.amount) || 0), 0);
      const totalGST = po.gst_amount !== undefined ? po.gst_amount : (po.items || []).reduce((sum, item) => sum + ((parseFloat(item.tax_amount) || 0) - (parseFloat(item.amount) || 0)), 0);
      const grandTotal = poHasGST
        ? (po.amount !== undefined ? po.amount : (po.items || []).reduce((sum, item) => sum + (parseFloat(item.tax_amount) || 0), 0))
        : totalBase;

      checkAddPage(poHasGST ? 35 : 25);

      const boxX = pageWidth - margin - 60;

      doc.setDrawColor(200);

      if (poHasGST) {
        // Base Amount
        doc.setFillColor(250, 250, 250);
        doc.rect(boxX, finalY, 60, 8, 'FD');
        doc.setFontSize(8);
        doc.setFont("helvetica", "normal");
        doc.text("Total Base Amount:", boxX + 2, finalY + 5.5);
        doc.setFont("helvetica", "bold");
        doc.text(formatCurrencyPDF(totalBase), boxX + 58, finalY + 5.5, { align: 'right' });

        // GST
        doc.setFillColor(240, 240, 240);
        doc.rect(boxX, finalY + 8, 60, 8, 'FD');
        doc.setFont("helvetica", "normal");
        doc.text("Total GST:", boxX + 2, finalY + 13.5);
        doc.setFont("helvetica", "bold");
        doc.text(formatCurrencyPDF(totalGST), boxX + 58, finalY + 13.5, { align: 'right' });

        // Grand Total
        doc.setFillColor(230, 230, 230);
        doc.rect(boxX, finalY + 16, 60, 10, 'FD');
        doc.setFontSize(9);
        doc.setTextColor(0, 0, 0);
        doc.text("Grand Total:", boxX + 2, finalY + 22.5);
        doc.text(formatCurrencyPDF(grandTotal), boxX + 58, finalY + 22.5, { align: 'right' });

        finalY += 35;
      } else {
        // No GST — show only Grand Total
        doc.setFillColor(230, 230, 230);
        doc.rect(boxX, finalY, 60, 10, 'FD');
        doc.setFontSize(9);
        doc.setFont("helvetica", "bold");
        doc.setTextColor(0, 0, 0);
        doc.text("Total Amount:", boxX + 2, finalY + 6.5);
        doc.text(formatCurrencyPDF(grandTotal), boxX + 58, finalY + 6.5, { align: 'right' });

        finalY += 18;
      }

      checkAddPage(10);
      doc.setFontSize(8);
      doc.text("Terms & Conditions:", margin, finalY);
      finalY += 5;
      doc.setFontSize(7);
      doc.setFont("helvetica", "normal");

      const terms = doc.splitTextToSize(po.terms || '-', pageWidth - (margin * 2));
      if (checkAddPage(terms.length * 5)) {
          doc.text("Terms & Conditions (Cont.):", margin, finalY - 5);
      }
      doc.text(terms, margin, finalY);
      finalY += (terms.length * 5) + 5;

      if (po.notes) {
          checkAddPage(15);
          doc.setFontSize(10); doc.setFont("helvetica", "bold"); doc.text("Notes:", margin, finalY);
          finalY += 5;
          doc.setFontSize(9); doc.setFont("helvetica", "normal");
          const notes = doc.splitTextToSize(po.notes, pageWidth - (margin * 2));
          checkAddPage(notes.length * 5);
          doc.text(notes, margin, finalY);
          finalY += (notes.length * 5) + 5;
      }

      if (org?.po_terms) {
          doc.setFontSize(9);
          const stdTerms = doc.splitTextToSize(org.po_terms, pageWidth - (margin * 2));
          checkAddPage((stdTerms.length * 5) + 5);
          doc.setFontSize(10); doc.setFont("helvetica", "bold"); doc.text("Standard Terms:", margin, finalY);
          finalY += 5;
          doc.setFontSize(9);
          doc.setFont("helvetica", "normal");
          doc.text(stdTerms, margin, finalY);
          finalY += (stdTerms.length * 5) + 10;
      }

      // Signatures
      if (finalY + 40 > pageHeight - 20) {
          doc.addPage();
          finalY = 20;
      }

      doc.setLineWidth(0.5);
      doc.line(margin, finalY + 25, 80, finalY + 25);
      doc.setFontSize(7); doc.setFont("helvetica", "bold");
      doc.text("Authorized Signatory", margin, finalY + 30);
      doc.setFont("helvetica", "normal");
      drawColumn(doc, [{ text: org?.name || 'Company', size: 7 }], margin, finalY + 35, 85);
      doc.setFontSize(7);

      doc.line(pageWidth - 90, finalY + 25, pageWidth - margin, finalY + 25);
      doc.setFont("helvetica", "bold");
      doc.text("Vendor Acceptance", pageWidth - 90, finalY + 30);
      doc.setFont("helvetica", "normal");
      doc.text("Signature & Stamp", pageWidth - 90, finalY + 35);

      const filename = `PO_${po.po_no.replace(/\//g, '-')}.pdf`;
      if (ctx.deliver) return { doc, filename };
      if (mode === 'print') {
          doc.autoPrint();
          window.open(doc.output('bloburl'), '_blank');
      } else {
          doc.save(filename);
      }
      } catch (e) {
          console.error("PDF Generation Error", e);
          addToast("Failed to generate PDF. Check console for details.", 'error');
      }
};

export const generateVendorAllocationPDF = async (ctx) => {
  const { groups, showAmounts, getOrgSettings, clients, selectedProject, addToast } = ctx;
      try {
        const doc = new jsPDF();
        const org = await getOrgSettings();
        const pageWidth = doc.internal.pageSize.width;
        const pageHeight = doc.internal.pageSize.height;

        let isFirst = true;

        for (const group of groups) {
            if (!isFirst) doc.addPage();
            isFirst = false;

            // Header (Org)
            if (org?.logo) {
                try { doc.addImage(org.logo, 'JPEG', 14, 10, 25, 25); } catch (e) { console.warn('Logo error', e); }
            }
            const orgBottom = drawColumn(doc, [
                { text: org?.name || "RENTAL OPS", size: 16, style: 'bold' }, { text: org?.address, size: 9 }, { text: gstinLine(org?.gstin), size: 9 },
            ], 45, 18, 70);

            // Title
            doc.setFontSize(14); doc.setFont("helvetica", "bold");
            doc.text("VENDOR ALLOCATION SUMMARY", pageWidth - 14, 20, { align: 'right' });
            doc.setFontSize(10); doc.setFont("helvetica", "normal");
            doc.text(`Date: ${new Date().toLocaleDateString('en-IN')}`, pageWidth - 14, 26, { align: 'right' });

            let y = Math.max(40, orgBottom + 1);
            doc.setLineWidth(0.5); doc.line(14, y, pageWidth - 14, y); y += 10;

            // Project & Vendor Info
            const vendorDetails = clients.find(c => c.id === group.id);
            const info = (text) => ({ text, size: 10 });
            const projectBottom = drawColumn(doc, [
                { text: 'Project Details:', size: 11, style: 'bold' },
                info(`Project: ${selectedProject.project_name}`), info(`Venue: ${selectedProject.venue || '-'}`),
                info(`Dates: ${selectedProject.start_date} to ${selectedProject.end_date}`),
            ], 14, y, 90);
            const vendorBottom = drawColumn(doc, [
                { text: 'Vendor Details:', size: 11, style: 'bold' },
                info(`Vendor: ${group.name}`), info(vendorDetails?.address), info(gstinLine(vendorDetails?.gstin)),
            ], 110, y, pageWidth - 14 - 110);
            y = Math.max(projectBottom, vendorBottom) + 5;

            // Table
            const rows = group.items.map((item, i) => [
                i + 1,
                item.item_name + (item.description ? `\n(${item.description})` : ''),
                item.qty,
                item.days,
                showAmounts ? formatCurrencyPDF(item.rate) : '-',
                showAmounts ? formatCurrencyPDF(item.amount) : '-'
            ]);

            autoTable(doc, {
                startY: y,
                head: [['#', 'Item', 'Qty', 'Days', 'Rate', 'Amount']],
                body: rows,
                theme: 'grid',
                headStyles: { fillColor: [70, 70, 70] },
                styles: { fontSize: 9, cellPadding: 3 },
                columnStyles: {
                    4: { halign: 'right' },
                    5: { halign: 'right' }
                }
            });

            y = doc.lastAutoTable.finalY + 10;

            // Totals
            if (showAmounts) {
                doc.setFontSize(10); doc.setFont("helvetica", "bold");
                doc.text(`Total Base: ${formatCurrencyPDF(group.totalBase)}`, pageWidth - 14, y, { align: 'right' });
                y += 5;
                doc.text(`Total GST: ${formatCurrencyPDF(group.totalGst)}`, pageWidth - 14, y, { align: 'right' });
                y += 5;
                doc.text(`Grand Total: ${formatCurrencyPDF(group.totalAmount)}`, pageWidth - 14, y, { align: 'right' });
                y += 10;
            }

            // Terms
            if (org?.po_terms) {
                if (y + 30 > pageHeight) { doc.addPage(); y = 20; }
                doc.setFontSize(10); doc.setFont("helvetica", "bold");
                doc.text("Terms & Conditions:", 14, y);
                y += 5;
                doc.setFontSize(8); doc.setFont("helvetica", "normal");
                const terms = doc.splitTextToSize(org.po_terms, pageWidth - 28);
                doc.text(terms, 14, y);
                y += (terms.length * 3.5) + 10;
            }

            // Signatures
            if (y + 40 > pageHeight) { doc.addPage(); y = 20; }

            doc.setLineWidth(0.5);
            doc.line(14, y + 25, 80, y + 25);
            doc.setFontSize(9); doc.setFont("helvetica", "bold");
            doc.text("Authorized Signatory", 14, y + 30);
            doc.setFont("helvetica", "normal");
            drawColumn(doc, [{ text: org?.name || 'Company', size: 9 }], 14, y + 35, 85);

            doc.line(110, y + 25, 180, y + 25);
            doc.setFont("helvetica", "bold");
            doc.text("Supplier Acknowledgement", 110, y + 30);
            doc.setFont("helvetica", "normal");
            doc.text("Signature & Stamp", 110, y + 35);
        }

        const filename = `Outsourcing_Summary_${selectedProject.project_name.replace(/\s+/g, '_')}.pdf`;
        if (!ctx.deliver) doc.save(filename);
        return { doc, filename };
      } catch (e) {
          console.error(e);
          addToast("Failed to generate PDF", 'error');
      }
};
