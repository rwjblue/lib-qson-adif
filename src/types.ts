export type AdifFieldMap = Record<string, string | number | undefined>

export interface AdifToQSONOptions {
  source?: string
  genericQSL?: string | false
}

export interface StationData {
  call?: string
  operator?: string
  owner?: string
  name?: string
  continent?: string
  entityName?: string
  country?: string
  qth?: string
  city?: string
  state?: string
  regionCode?: string
  sent?: string
  county?: string
  cqZone?: number
  ituZone?: number
  dxccCode?: number
  email?: string
  grid?: string
  lat?: string
  lon?: string
  entityPrefix?: string
  power?: string
  freq?: number | string
  band?: string
  [key: string]: unknown
}

export interface QSOReference {
  type: string
  ref?: string
  island?: string
  [key: string]: unknown
}

export interface QSLMethod {
  received?: boolean
  id?: string
  receivedOn?: string
  receivedOnMillis?: number
  sentOn?: string
  sentOnMillis?: number
  [key: string]: unknown
}

export interface QSLData {
  received?: boolean
  lotw?: QSLMethod
  qrz?: QSLMethod
  eqsl?: QSLMethod
  clublog?: QSLMethod
  qsl?: QSLMethod
  [key: string]: QSLMethod | boolean | undefined
}

export interface QSO {
  our: StationData
  their: StationData
  freq?: number | string
  band?: string
  mode?: string
  startAt?: string
  startAtMillis?: number
  endAt?: string
  endAtMillis?: number
  refs?: QSOReference[]
  qsl?: QSLData
  [key: string]: unknown
}

export interface QSOWithMetadata extends QSO {
  _number?: number
  _source?: string
  _error?: string
}

export interface ParsedQSON {
  version?: string
  source: 'adif'
  rawHeaders: Record<string, unknown>
  qsos: QSOWithMetadata[]
  errors: QSOWithMetadata[]
}
