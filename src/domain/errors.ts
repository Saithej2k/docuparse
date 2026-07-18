export class AppError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly statusCode: number,
    options?: ErrorOptions
  ) {
    super(message, options);
    this.name = new.target.name;
  }
}

export class InvalidDocumentError extends AppError {
  constructor(message: string) {
    super(message, "INVALID_DOCUMENT", 400);
  }
}

export class ExtractionFailedError extends AppError {
  constructor(
    readonly extractionId: string,
    cause: unknown
  ) {
    super("Invoice extraction failed", "EXTRACTION_FAILED", 502, { cause });
  }
}

export class ModelResponseError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "ModelResponseError";
  }
}
