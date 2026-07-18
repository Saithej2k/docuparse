import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { MessageCreateParamsNonStreaming } from "@anthropic-ai/sdk/resources/messages/messages";
import type { DocumentInput, ExtractorResult, InvoiceExtractor } from "../domain/extraction.js";
import { ModelResponseError } from "../domain/errors.js";
import { invoiceExtractionSchema } from "../domain/invoice.js";

const systemPrompt = `You extract invoice data for an accounting ingestion service.

Rules:
- Copy identifiers exactly as printed.
- Normalize dates to YYYY-MM-DD only when the date is unambiguous.
- Use ISO 4217 currency codes.
- Preserve line-item ordering.
- Use null for absent scalar values; never guess.
- Amounts are numbers without currency symbols or thousands separators.
- Field confidence scores range from 0 to 1 and use dot paths such as vendor.name or lineItems[0].amount.
- Add a short warning for ambiguous, inconsistent, or unreadable information.`;

type MessageContent = MessageCreateParamsNonStreaming["messages"][number]["content"];

function buildContent(document: DocumentInput): MessageContent {
  const instruction = {
    type: "text" as const,
    text: "Extract the invoice fields from the supplied document."
  };

  if (document.mediaType === "text/plain") {
    return [
      instruction,
      {
        type: "text",
        text: `<document>\n${document.data.toString("utf8")}\n</document>`
      }
    ];
  }

  const data = document.data.toString("base64");
  if (document.mediaType === "application/pdf") {
    return [
      instruction,
      {
        type: "document",
        source: { type: "base64", media_type: "application/pdf", data }
      }
    ];
  }

  return [
    instruction,
    {
      type: "image",
      source: { type: "base64", media_type: document.mediaType, data }
    }
  ];
}

export class ClaudeInvoiceExtractor implements InvoiceExtractor {
  private readonly client: Anthropic;

  constructor(
    apiKey: string,
    private readonly model: string,
    client?: Anthropic
  ) {
    this.client = client ?? new Anthropic({ apiKey, maxRetries: 0, timeout: 60_000 });
  }

  async extract(document: DocumentInput): Promise<ExtractorResult> {
    try {
      const message = await this.client.messages.parse({
        model: this.model,
        max_tokens: 4096,
        system: systemPrompt,
        messages: [{ role: "user", content: buildContent(document) }],
        output_config: { format: zodOutputFormat(invoiceExtractionSchema) }
      });

      if (message.stop_reason === "refusal") {
        throw new ModelResponseError("The model refused to process the document");
      }
      if (message.stop_reason === "max_tokens") {
        throw new ModelResponseError("The model response exceeded the output token limit");
      }
      if (!message.parsed_output) {
        throw new ModelResponseError("The model did not return a schema-valid result");
      }

      return {
        ...message.parsed_output,
        model: message.model,
        usage: {
          inputTokens: message.usage.input_tokens,
          outputTokens: message.usage.output_tokens
        }
      };
    } catch (error) {
      if (error instanceof ModelResponseError) throw error;
      if (error instanceof Anthropic.APIError) throw error;
      throw new ModelResponseError("The model returned an invalid structured response", {
        cause: error
      });
    }
  }
}
