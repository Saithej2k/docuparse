import type { CompletedEvaluation, DocumentEvaluation, FieldMetric } from "../domain/evaluation.js";
import type { Invoice } from "../domain/invoice.js";

type Scalar = boolean | number | string | null;

function flatten(
  value: unknown,
  path = "",
  result = new Map<string, Scalar>()
): Map<string, Scalar> {
  if (value === null || ["boolean", "number", "string"].includes(typeof value)) {
    result.set(path, value as Scalar);
    return result;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => flatten(item, `${path}[${index}]`, result));
    if (value.length === 0) result.set(path, null);
    return result;
  }
  if (typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      flatten(item, path ? `${path}.${key}` : key, result);
    }
  }
  return result;
}

function normalizeText(value: string): string {
  return value.normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase("en-US");
}

export function fieldsMatch(expected: Scalar, actual: Scalar | undefined): boolean {
  if (actual === undefined) return false;
  if (typeof expected === "number" && typeof actual === "number") {
    return Math.abs(expected - actual) <= 0.010000001;
  }
  if (typeof expected === "string" && typeof actual === "string") {
    return normalizeText(expected) === normalizeText(actual);
  }
  return expected === actual;
}

export function scorePredictions(
  rows: Array<{ documentId: string; error?: string; expected: Invoice; prediction: Invoice | null }>
): CompletedEvaluation {
  const fieldTotals = new Map<string, { correct: number; total: number }>();
  const documents: DocumentEvaluation[] = [];

  for (const row of rows) {
    const expected = flatten(row.expected);
    const prediction = row.prediction ? flatten(row.prediction) : new Map<string, Scalar>();
    let correctFields = 0;
    for (const [field, expectedValue] of expected) {
      const correct = fieldsMatch(expectedValue, prediction.get(field));
      if (correct) correctFields += 1;
      const totals = fieldTotals.get(field) ?? { correct: 0, total: 0 };
      totals.total += 1;
      if (correct) totals.correct += 1;
      fieldTotals.set(field, totals);
    }
    documents.push({
      documentId: row.documentId,
      expected: row.expected,
      prediction: row.prediction,
      correctFields,
      totalFields: expected.size,
      exactMatch: correctFields === expected.size,
      error: row.error ?? null
    });
  }

  const fields: FieldMetric[] = [...fieldTotals.entries()]
    .map(([field, counts]) => ({
      field,
      ...counts,
      accuracy: counts.total === 0 ? 0 : counts.correct / counts.total
    }))
    .sort((left, right) => left.field.localeCompare(right.field));
  const correct = fields.reduce((sum, field) => sum + field.correct, 0);
  const total = fields.reduce((sum, field) => sum + field.total, 0);
  const exact = documents.filter((document) => document.exactMatch).length;

  return {
    fields,
    documents,
    fieldAccuracy: total === 0 ? 0 : correct / total,
    documentExactMatch: documents.length === 0 ? 0 : exact / documents.length
  };
}
