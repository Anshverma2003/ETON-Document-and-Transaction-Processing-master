import { useAzureMonitor } from "@azure/monitor-opentelemetry";
import {
  trace,
  SpanStatusCode,
  type Attributes,
  type Span,
  type Tracer,
} from "@opentelemetry/api";
import { logs, SeverityNumber } from "@opentelemetry/api-logs";

const SERVICE_NAME = "mcp-tools";
let _initialized = false;

export function initTelemetry(): void {
  if (_initialized) return;
  const connectionString = process.env.APPLICATIONINSIGHTS_CONNECTION_STRING;
  if (!connectionString) {
    console.warn("[TELEMETRY] APPLICATIONINSIGHTS_CONNECTION_STRING not set — telemetry disabled");
    return;
  }
  _initialized = true;
  process.env.OTEL_SERVICE_NAME = SERVICE_NAME;
  useAzureMonitor({ azureMonitorExporterOptions: { connectionString } });
  console.log(`[TELEMETRY] Initialized — service=${SERVICE_NAME}`);
}

export function getTracer(): Tracer {
  return trace.getTracer(SERVICE_NAME);
}

export async function withSpan<T>(
  name: string,
  attributes: Attributes,
  fn: (span: Span) => Promise<T>,
): Promise<T> {
  return getTracer().startActiveSpan(name, { attributes }, async (span) => {
    try {
      const result = await fn(span);
      span.setStatus({ code: SpanStatusCode.OK });
      return result;
    } catch (err) {
      span.setStatus({
        code: SpanStatusCode.ERROR,
        message: err instanceof Error ? err.message : String(err),
      });
      span.recordException(err as Error);
      throw err;
    } finally {
      span.end();
    }
  });
}

export function enrichSpan(
  toolName: string,
  body: {
    tenantId?: string;
    documentId?: string;
    siteUrl?: string;
    documentUrl?: string;
    originalName?: string;
  },
): void {
  const attrs: Attributes = {
    "tool.name": toolName,
    ...(body.tenantId && { "tenant.id": body.tenantId }),
    ...(body.documentId && { "document.id": body.documentId }),
    ...(body.siteUrl && { "site.url": body.siteUrl }),
    ...(body.documentUrl && { "document.url": body.documentUrl }),
    ...(body.originalName && { "document.originalName": body.originalName }),
  };

  setSpanAttributes(attrs);

  logs.getLogger(SERVICE_NAME).emit({
    severityNumber: SeverityNumber.INFO,
    body: `Tool invoked: ${toolName}`,
    attributes: {
      "code.context": toolName,
      ...attrs,
    },
  });
}

export function getOperationId(): string | undefined {
  return trace.getActiveSpan()?.spanContext().traceId;
}

export function setSpanAttributes(attrs: Attributes): void {
  trace.getActiveSpan()?.setAttributes(attrs);
}

export function addSpanEvent(name: string, attrs?: Attributes): void {
  trace.getActiveSpan()?.addEvent(name, attrs);
}
