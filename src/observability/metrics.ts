import { Counter, Histogram, Registry, collectDefaultMetrics } from "prom-client";

export class ServiceMetrics {
  readonly registry = new Registry();
  readonly extractions: Counter<"status">;
  readonly extractionLatency: Histogram<"status">;
  readonly retries: Counter;

  constructor(collectDefaults = true) {
    if (collectDefaults) collectDefaultMetrics({ register: this.registry, prefix: "docuparse_" });
    this.extractions = new Counter({
      name: "docuparse_extractions_total",
      help: "Invoice extraction requests by final status",
      labelNames: ["status"],
      registers: [this.registry]
    });
    this.extractionLatency = new Histogram({
      name: "docuparse_extraction_duration_seconds",
      help: "End-to-end invoice extraction latency",
      labelNames: ["status"],
      buckets: [0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60],
      registers: [this.registry]
    });
    this.retries = new Counter({
      name: "docuparse_extraction_retries_total",
      help: "Retry attempts made after extraction failures",
      registers: [this.registry]
    });
  }
}
