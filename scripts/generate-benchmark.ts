import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import type { Invoice } from "../src/domain/invoice.js";
import type { BenchmarkCase } from "../src/benchmark/types.js";

function randomGenerator(seed: number) {
  let value = seed;
  return () => {
    value |= 0;
    value = (value + 0x6d2b79f5) | 0;
    let mixed = Math.imul(value ^ (value >>> 15), 1 | value);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

const vendors = [
  ["Northstar Office Supply", "18 Harbor Street", "Boston", "MA", "02110", "US"],
  ["Cedar Analytics", "420 Pine Avenue", "Seattle", "WA", "98101", "US"],
  ["Summit Industrial Parts", "77 Foundry Road", "Denver", "CO", "80202", "US"],
  ["Bluebird Logistics", "15 Market Lane", "Austin", "TX", "78701", "US"],
  ["Aperture Design Studio", "90 King Street", "Toronto", "ON", "M5H 1J9", "CA"],
  ["Redwood Cloud Services", "600 Mission Street", "San Francisco", "CA", "94105", "US"],
  ["Greenline Packaging", "52 River Drive", "Portland", "OR", "97204", "US"],
  ["Orbit Telecom", "240 Lakeshore Boulevard", "Chicago", "IL", "60601", "US"]
] as const;

const customers = [
  ["Beacon Retail Group", "225 Madison Avenue", "New York", "NY", "10016", "US"],
  ["Keystone Health Partners", "41 Walnut Street", "Philadelphia", "PA", "19106", "US"],
  ["Atlas Manufacturing", "810 Assembly Way", "Detroit", "MI", "48226", "US"],
  ["Willow Education", "19 College Road", "Cambridge", "MA", "02139", "US"],
  ["Meridian Foods", "330 Peachtree Street", "Atlanta", "GA", "30308", "US"],
  ["Stonebridge Media", "72 Sunset Boulevard", "Los Angeles", "CA", "90028", "US"]
] as const;

const descriptions = [
  "Managed platform subscription",
  "Implementation services",
  "Priority support",
  "Document storage",
  "Workflow seats",
  "Data migration",
  "Usage overage",
  "Custom reporting"
];

function money(value: number): number {
  return Math.round(value * 100) / 100;
}

function date(offset: number): string {
  const value = new Date(Date.UTC(2025, 0, 1 + offset));
  return value.toISOString().slice(0, 10);
}

function makeInvoice(index: number, random: () => number): Invoice {
  const vendor = vendors[index % vendors.length]!;
  const customer = customers[(index * 3) % customers.length]!;
  const itemCount = 1 + (index % 3);
  const lineItems = Array.from({ length: itemCount }, (_, itemIndex) => {
    const quantity = 1 + ((index + itemIndex) % 8);
    const unitPrice = money(24 + random() * 480);
    return {
      description: descriptions[(index + itemIndex * 2) % descriptions.length]!,
      quantity,
      unitPrice,
      amount: money(quantity * unitPrice)
    };
  });
  const subtotal = money(lineItems.reduce((sum, item) => sum + item.amount, 0));
  const taxRate = [0, 0.05, 0.0625, 0.0825][index % 4]!;
  const tax = money(subtotal * taxRate);
  const invoiceDate = date(index % 330);
  const dueDays = [15, 30, 45][index % 3]!;
  const [vendorName, vendorLine, vendorCity, vendorRegion, vendorPostal, vendorCountry] = vendor;
  const [
    customerName,
    customerLine,
    customerCity,
    customerRegion,
    customerPostal,
    customerCountry
  ] = customer;
  return {
    invoiceNumber: `INV-${2025 + Math.floor(index / 700)}-${String(index + 1).padStart(5, "0")}`,
    invoiceDate,
    dueDate: date((index % 330) + dueDays),
    currency: vendorCountry === "CA" ? "CAD" : "USD",
    purchaseOrderNumber: `PO-${String(81000 + index)}`,
    paymentTerms: `Net ${dueDays}`,
    vendor: {
      name: vendorName,
      address: {
        line1: vendorLine,
        line2: null,
        city: vendorCity,
        region: vendorRegion,
        postalCode: vendorPostal,
        country: vendorCountry
      },
      taxId: `TAX-${String(440000000 + index)}`,
      email: `billing@${vendorName.toLowerCase().replace(/[^a-z]+/g, "")}.com`
    },
    customer: {
      name: customerName,
      address: {
        line1: customerLine,
        line2: null,
        city: customerCity,
        region: customerRegion,
        postalCode: customerPostal,
        country: customerCountry
      },
      taxId: `CUST-${String(900000 + index)}`,
      email: `ap@${customerName.toLowerCase().replace(/[^a-z]+/g, "")}.com`
    },
    lineItems,
    subtotal,
    tax,
    total: money(subtotal + tax)
  };
}

function renderInvoice(invoice: Invoice, variant: number): string {
  const items = invoice.lineItems
    .map(
      (item) =>
        `${item.description.padEnd(32)} ${String(item.quantity).padStart(3)} x ${item.unitPrice?.toFixed(2).padStart(9)} = ${item.amount.toFixed(2).padStart(10)}`
    )
    .join("\n");
  const headings = ["INVOICE", "TAX INVOICE", "Invoice statement", "BILL"][variant % 4];
  return `${headings}
${invoice.vendor.name}
${invoice.vendor.address.line1}, ${invoice.vendor.address.city}, ${invoice.vendor.address.region} ${invoice.vendor.address.postalCode}
Tax ID: ${invoice.vendor.taxId} | ${invoice.vendor.email}

Invoice No: ${invoice.invoiceNumber}
Invoice Date: ${invoice.invoiceDate}
Due Date: ${invoice.dueDate}
Purchase Order: ${invoice.purchaseOrderNumber}
Terms: ${invoice.paymentTerms}

Bill To: ${invoice.customer.name}
${invoice.customer.address.line1}, ${invoice.customer.address.city}, ${invoice.customer.address.region} ${invoice.customer.address.postalCode}
Customer Tax ID: ${invoice.customer.taxId} | ${invoice.customer.email}

Description                      Qty       Unit       Amount
${items}

Subtotal (${invoice.currency}): ${invoice.subtotal?.toFixed(2)}
Tax: ${invoice.tax?.toFixed(2)}
TOTAL ${invoice.currency}: ${invoice.total.toFixed(2)}
`;
}

function recordedPrediction(invoice: Invoice, random: () => number): Invoice {
  const prediction = structuredClone(invoice);
  const corrupt = (value: unknown): unknown => {
    if (value === null) return value;
    if (typeof value === "number") return random() < 0.052 ? money(value + 0.17) : value;
    if (typeof value === "string") return random() < 0.052 ? `${value}-X` : value;
    if (Array.isArray(value)) return value.map(corrupt);
    if (typeof value === "object") {
      return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, corrupt(item)]));
    }
    return value;
  };
  return corrupt(prediction) as Invoice;
}

const output = resolve("benchmark/data/invoices.jsonl");
const random = randomGenerator(20250718);
const rows: BenchmarkCase[] = Array.from({ length: 1000 }, (_, index) => {
  const expected = makeInvoice(index, random);
  return {
    id: `invoice-${String(index + 1).padStart(4, "0")}`,
    fileName: `invoice-${String(index + 1).padStart(4, "0")}.txt`,
    documentText: renderInvoice(expected, index),
    expected,
    recordedPrediction: recordedPrediction(expected, random)
  };
});

await mkdir(dirname(output), { recursive: true });
await writeFile(output, `${rows.map((row) => JSON.stringify(row)).join("\n")}\n`);
process.stdout.write(`Generated ${rows.length} labeled invoices at ${output}.\n`);
