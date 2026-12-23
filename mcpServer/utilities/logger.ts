import { trace } from "@opentelemetry/api";
import { logs, SeverityNumber } from "@opentelemetry/api-logs";
import { LogLevel } from "./enums/logLevel.js";

const SERVICE_NAME = "mcp-server";

type Dims = Record<string, string | number | boolean | undefined>;

function getTraceTag(): string {
  const span = trace.getActiveSpan();
  if (!span?.isRecording()) return "";
  const { traceId, spanId } = span.spanContext();
  return ` [trace:${traceId}] [span:${spanId}]`;
}

function format(level: LogLevel, context: string, message: string): string {
  return `[${new Date().toISOString()}] [${level}] [${context}]${getTraceTag()} ${message}`;
}

function activeTraceAttrs(): Dims {
  const span = trace.getActiveSpan();
  if (!span?.isRecording()) return {};
  const { traceId, spanId } = span.spanContext();
  return { "operation.id": traceId, "span.id": spanId };
}

function emit(severity: SeverityNumber, context: string, body: string, dims?: Dims): void {
  logs.getLogger(SERVICE_NAME).emit({
    severityNumber: severity,
    body,
    attributes: {
      "code.context": context,
      ...activeTraceAttrs(),
      ...dims,
    },
  });
}

export class Logger {
  static info(message: string, context = "App", dims?: Dims): void {
    console.log(format(LogLevel.INFO, context, message));
    emit(SeverityNumber.INFO, context, message, dims);
  }

  static warn(message: string, context = "App", dims?: Dims): void {
    console.warn(format(LogLevel.WARN, context, message));
    emit(SeverityNumber.WARN, context, message, dims);
  }

  /**
   * @param context  Where the error originated (e.g. "DataFetchService.fetch")
   * @param error    The caught error value
   * @param dims     Optional custom dimensions
   */
  static error(context: string, error: unknown, dims?: Dims): void {
    const message = error instanceof Error ? error.message : String(error);
    console.error(format(LogLevel.ERROR, context, message));
    if (error instanceof Error && error.stack) {
      console.error(error.stack);
    }
    emit(SeverityNumber.ERROR, context, message, {
      ...dims,
      ...(error instanceof Error && {
        "exception.type": error.name,
        "exception.stacktrace": error.stack ?? "",
      }),
    });
  }

  static debug(message: string, context = "App", dims?: Dims): void {
    if (process.env.NODE_ENV === "development") {
      console.debug(format(LogLevel.DEBUG, context, message));
      emit(SeverityNumber.DEBUG, context, message, dims);
    }
  }
}
