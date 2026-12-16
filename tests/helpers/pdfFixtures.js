// Sample data for document tests: `long` stresses every free-text field.
const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
export const ORG_GSTIN = '07AAAAA0000A1Z5';
export const CLIENT_GSTIN = '07BBBBB0000B1Z3';
const LONG_ADDRESS = 'Plot No. 221-B, Second Floor, Backside Entrance, Near Old Government Senior Secondary School and Community Centre, Okhla Industrial Estate Phase 3 Extension, Opposite Metro Pillar Number 345, Village Tekhand, Post Office Kalkaji, Tehsil Defence Colony, South East Delhi District, New Delhi, National Capital Territory of Delhi 110020, India';
const LONG_PARTY = 'International Federation of Exhibition Organisers and Conference Planners Private Limited (North Zone)';
const LONG_EVENT = 'Annual International Conference on Renewable Energy, Electric Mobility and Sustainable Infrastructure Development 2026-27 (Main Plenary)';

export const makeFixtures = (long) => {
  const org = {
    name: long ? 'Shree Balaji Audio Visual Rentals and Event Production Solutions Private Limited' : 'Test Rentals',
    address: long ? LONG_ADDRESS : '12 Main Road, New Delhi 110020', gstin: ORG_GSTIN, pan: 'AAAAA0000A', logo: PIXEL,
    phone: long ? '+91 98000 00000, +91 98000 00001, 011 4000 0000' : '9800000000', email: 'accounts@example.com', msme_reg: 'UDYAM-DL-00-0000000',
    po_terms: 'Payment within 30 days.', invoice_terms: 'Interest at 18% after the due date.', challan_terms: 'Goods remain our property.', payment_terms: '50% advance.',
    bank_accounts: [{
      id: 'b1', bank_name: long ? 'The Example Industrial and Commercial Co-operative Bank of India Limited' : 'Example Bank',
      account_name: long ? 'Shree Balaji Audio Visual Rentals and Event Production Solutions Private Limited' : 'Current Account',
      account_no: '000123456789', ifsc: 'EXAM0000001', branch: long ? 'Okhla Industrial Estate Phase 3 Extension Corporate Banking Branch' : 'Okhla', upi_id: 'rentals@example',
    }], default_bank_id: 'b1',
  };
  const client = { id: 'c1', name: long ? LONG_PARTY : 'Acme Events', address: long ? LONG_ADDRESS : '45 Park Street, New Delhi 110019', gstin: CLIENT_GSTIN, phone: '9811111111' };
  const item = (id, name, qty, rate, days, gst) => {
    const amount = qty * rate * days; const gst_amount = amount * gst / 100;
    return { id, item_id: id, item_name: name, qty, rate, days, gst_rate: gst, amount, gst_amount, total: amount + gst_amount, description: long ? 'Including operator, cabling, spare units and on-site technical support for the full event' : '' };
  };
  const project = {
    id: 'project-000001', client_id: 'c1', status: 'Completed', project_name: long ? LONG_EVENT : 'Annual Conference',
    venue: long ? `Hall 5 and Foyer, ${LONG_ADDRESS}` : 'Hall 5', start_date: '2026-12-20', end_date: '2026-12-22', setup_date: '2026-12-19',
    items: [item('i1', 'LED Wall Panel', 48, 450, 3, 18), item('i2', 'Line Array Speaker', 4, 2500, 3, 18), item('i3', 'Carpet', 40, 55, 1, 5)],
    logistics_costs: {}, invoice_no: 'INV/2026-27/0001', invoice_date: '2026-12-23', invoice_due_date: '2027-01-22',
    invoice_remarks: long ? `${LONG_ADDRESS} ${LONG_ADDRESS}` : 'Thank you.',
  };
  const inventory = project.items.map((i) => ({ id: i.item_id, hsn_code: '85285900' }));
  const invoice = {
    id: 'inv1', client_id: 'c1', project_ids: [project.id], invoice_no: 'INV/2026-27/0001', invoice_date: '2026-12-23', due_date: '2027-01-22',
    supply_type: 'CGST_SGST', place_of_supply: '07', taxable: 97000, cgst_amount: 8587, sgst_amount: 8587, igst_amount: 0, gst_amount: 17174, final_amount: 114174,
    transport_name: long ? 'Speedy Example Roadways and Logistics Corporation' : 'Example Roadways', vehicle_number: 'DL 01 AB 1234', delivery_date: '2026-12-19',
    delivery_location: project.venue, po_number: long ? 'PO/INTL/CONF/2026-27/NORTH/000000123456/REV-2' : 'PO-1', po_date: '2026-12-01', remarks: project.invoice_remarks,
    invoice_type: 'Invoice', status: 'Active',
  };
  const ctx = (over = {}) => ({
    getOrgSettings: async () => org, clients: [client], projects: [project], selectedProject: project, inventory, payments: [], taxInvoices: [],
    addToast: () => {}, logAction: () => {}, canManageProjectInvoices: true, canViewProjectFinancials: true, canViewAmounts: true, deliver: true, ...over,
  });
  return { org, client, project, inventory, invoice, ctx };
};
