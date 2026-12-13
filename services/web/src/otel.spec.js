import { trace } from '@opentelemetry/api';
import './otel';

describe('browser telemetry', () => {
  it('registers a browser tracer provider before the app starts', () => {
    expect(trace.getTracer('web').startSpan('initialization-check').isRecording()).toBe(true);
  });
});
