import { basename } from "node:path";
import type { FastifyRequest } from "fastify";
import { z } from "zod";
import type { DocumentInput } from "../domain/extraction.js";
import { InvalidDocumentError } from "../domain/errors.js";
import { isSupportedMediaType, supportedMediaTypes } from "../domain/invoice.js";

const jsonInputSchema = z.object({
  contentBase64: z.string().min(1),
  externalId: z.string().trim().min(1).max(200).optional(),
  fileName: z.string().trim().min(1).max(255),
  mediaType: z.enum(supportedMediaTypes)
});

function decodeBase64(value: string): Buffer {
  const compact = value.replace(/\s/g, "");
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(compact) || compact.length % 4 !== 0) {
    throw new InvalidDocumentError("contentBase64 must contain valid base64 data");
  }
  return Buffer.from(compact, "base64");
}

function fieldValue(fields: Record<string, unknown>, key: string): string | undefined {
  const field = fields[key];
  if (!field || typeof field !== "object" || !("value" in field)) return undefined;
  return typeof field.value === "string" ? field.value : undefined;
}

export async function parseDocumentInput(
  request: FastifyRequest,
  maxFileBytes: number
): Promise<DocumentInput> {
  if (request.isMultipart()) {
    const part = await request.file({ limits: { fileSize: maxFileBytes, files: 1 } });
    if (!part) throw new InvalidDocumentError("A document file is required");
    if (!isSupportedMediaType(part.mimetype)) {
      throw new InvalidDocumentError(`Unsupported media type: ${part.mimetype}`);
    }
    const data = await part.toBuffer();
    if (data.length === 0) throw new InvalidDocumentError("The document is empty");
    const externalId = fieldValue(part.fields, "externalId");
    return {
      data,
      fileName: basename(part.filename),
      mediaType: part.mimetype,
      ...(externalId ? { externalId } : {})
    };
  }

  const parsed = jsonInputSchema.safeParse(request.body);
  if (!parsed.success) throw new InvalidDocumentError("The JSON extraction request is invalid");
  const data = decodeBase64(parsed.data.contentBase64);
  if (data.length === 0) throw new InvalidDocumentError("The document is empty");
  if (data.length > maxFileBytes) {
    throw new InvalidDocumentError(`The document exceeds the ${maxFileBytes}-byte limit`);
  }
  return {
    data,
    fileName: basename(parsed.data.fileName),
    mediaType: parsed.data.mediaType,
    ...(parsed.data.externalId ? { externalId: parsed.data.externalId } : {})
  };
}
