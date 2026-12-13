import { WebTracerProvider } from '@opentelemetry/sdk-trace-web';
import { BatchSpanProcessor } from '@opentelemetry/sdk-trace-base';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { registerInstrumentations } from '@opentelemetry/instrumentation';
import { FetchInstrumentation } from '@opentelemetry/instrumentation-fetch';
import { XMLHttpRequestInstrumentation } from '@opentelemetry/instrumentation-xml-http-request';
import { resourceFromAttributes } from '@opentelemetry/resources';

const serviceName = import.meta.env.VITE_OTEL_SERVICE_NAME || 'web';
const apiUrl = new URL(
  import.meta.env.VITE_API_URL || 'http://localhost:3000/api',
  window.location.origin,
);
const exporterEndpoint = new URL(
  import.meta.env.VITE_OTEL_EXPORTER_OTLP_ENDPOINT || '/otel/v1/traces',
  window.location.origin,
);

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const apiPath = apiUrl.pathname.replace(/\/+$/, '');
const apiUrlPattern = new RegExp(
  `^${escapeRegex(apiUrl.origin)}${escapeRegex(apiPath)}(?:/|$)`,
);
const exporterUrlPattern = new RegExp(
  `^${escapeRegex(exporterEndpoint.origin + exporterEndpoint.pathname)}(?:[?#]|$)`,
);

const provider = new WebTracerProvider({
  resource: resourceFromAttributes({
    'service.name': serviceName,
    'service.namespace': 'fintech-platform',
    'service.version': import.meta.env.VITE_OTEL_SERVICE_VERSION || '1.0.0',
    'deployment.environment.name': import.meta.env.MODE,
  }),
  spanProcessors: [
    new BatchSpanProcessor(new OTLPTraceExporter({ url: exporterEndpoint.toString() })),
  ],
});

provider.register();

registerInstrumentations({
  instrumentations: [
    new FetchInstrumentation({
      ignoreUrls: [exporterUrlPattern],
      propagateTraceHeaderCorsUrls: [apiUrlPattern],
    }),
    new XMLHttpRequestInstrumentation({
      ignoreUrls: [exporterUrlPattern],
      propagateTraceHeaderCorsUrls: [apiUrlPattern],
    }),
  ],
});
