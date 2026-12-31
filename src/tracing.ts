import { isOtelEnabled } from '@/core/config/otel.config';
import { createOtelLifecycle } from '@/core/infrastructure/telemetry/otel-sdk';

// Built at import time (before express/http are required) so the
// instrumentations can patch them. With OTEL_ENABLED=false nothing is built,
// started or exported.
const otel = createOtelLifecycle(
  isOtelEnabled(),
  process.env.OTEL_EXPORTER_OTLP_ENDPOINT,
);

export const startOtel = otel.start;
export const shutdownOtel = otel.shutdown;
