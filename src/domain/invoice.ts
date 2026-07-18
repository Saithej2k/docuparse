import { z } from "zod";

const nullableText = z.string().trim().min(1).nullable();
const nullableMoney = z.number().finite().nullable();

export const addressSchema = z.object({
  line1: nullableText,
  line2: nullableText,
  city: nullableText,
  region: nullableText,
  postalCode: nullableText,
  country: nullableText
});

export const partySchema = z.object({
  name: nullableText,
  address: addressSchema,
  taxId: nullableText,
  email: z.string().trim().nullable()
});

export const lineItemSchema = z.object({
  description: z.string().trim().min(1),
  quantity: z.number().finite().nullable(),
  unitPrice: nullableMoney,
  amount: z.number().finite()
});

export const invoiceSchema = z.object({
  invoiceNumber: nullableText,
  invoiceDate: nullableText.describe("ISO 8601 date (YYYY-MM-DD) when present"),
  dueDate: nullableText.describe("ISO 8601 date (YYYY-MM-DD) when present"),
  currency: nullableText.describe("ISO 4217 currency code when identifiable"),
  purchaseOrderNumber: nullableText,
  paymentTerms: nullableText,
  vendor: partySchema,
  customer: partySchema,
  lineItems: z.array(lineItemSchema),
  subtotal: nullableMoney,
  tax: nullableMoney,
  total: z.number().finite()
});

export const fieldConfidenceSchema = z.object({
  field: z.string().trim().min(1),
  score: z.number().min(0).max(1)
});

export const invoiceExtractionSchema = z.object({
  invoice: invoiceSchema,
  fieldConfidence: z.array(fieldConfidenceSchema),
  warnings: z.array(z.string())
});

export type Invoice = z.infer<typeof invoiceSchema>;
export type InvoiceExtraction = z.infer<typeof invoiceExtractionSchema>;

export const supportedMediaTypes = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
  "text/plain"
] as const;

export type SupportedMediaType = (typeof supportedMediaTypes)[number];

export function isSupportedMediaType(value: string): value is SupportedMediaType {
  return supportedMediaTypes.includes(value as SupportedMediaType);
}
