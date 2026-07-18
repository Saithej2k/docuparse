import type { ExtractorResult } from "../src/domain/extraction.js";
import type { Invoice } from "../src/domain/invoice.js";

export const sampleInvoice: Invoice = {
  invoiceNumber: "INV-2025-00001",
  invoiceDate: "2025-01-15",
  dueDate: "2025-02-14",
  currency: "USD",
  purchaseOrderNumber: "PO-81001",
  paymentTerms: "Net 30",
  vendor: {
    name: "Northstar Office Supply",
    address: {
      line1: "18 Harbor Street",
      line2: null,
      city: "Boston",
      region: "MA",
      postalCode: "02110",
      country: "US"
    },
    taxId: "TAX-440000001",
    email: "billing@northstar.com"
  },
  customer: {
    name: "Beacon Retail Group",
    address: {
      line1: "225 Madison Avenue",
      line2: null,
      city: "New York",
      region: "NY",
      postalCode: "10016",
      country: "US"
    },
    taxId: "CUST-900001",
    email: "ap@beacon.com"
  },
  lineItems: [{ description: "Document storage", quantity: 2, unitPrice: 50, amount: 100 }],
  subtotal: 100,
  tax: 8.25,
  total: 108.25
};

export const sampleExtractorResult: ExtractorResult = {
  invoice: sampleInvoice,
  fieldConfidence: [
    { field: "invoiceNumber", score: 0.99 },
    { field: "total", score: 0.98 }
  ],
  warnings: [],
  model: "test-model",
  usage: { inputTokens: 125, outputTokens: 80 }
};
