import { checkConfig } from '@sillplate/config'
import { telemetryConfig } from '@sillplate/telemetry/config'
import type { TelemetryValues } from '@sillplate/telemetry/config'
import { startTelemetry } from '@sillplate/telemetry/otel'
import pkg from '../../package.json' with { type: 'json' }

// bin/guideline-server.js 가 다른 모듈보다 먼저 불러온다. 계측할 모듈(http 등)을 여기서 불러오면 훅이 걸리기 전에 로드된다.
// 값이 틀리면 텔레메트리 없이 넘어간다. 틀린 값은 시작할 때 설정 검사가 알린다. 주소가 비어 있으면 아무것도 불러오지 않는다.
const result = checkConfig({ core: [telemetryConfig] })
const values = result.ok ? (result.values as TelemetryValues) : {}

export const telemetry = await startTelemetry({
  serviceName: values.OTEL_SERVICE_NAME ?? 'guideline-server',
  serviceVersion: pkg.version,
  endpoint: values.OTEL_EXPORTER_OTLP_ENDPOINT,
})
