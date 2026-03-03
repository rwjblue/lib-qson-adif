import { AdifParser } from 'adif-parser-ts'
import type { SimpleAdif } from 'adif-parser-ts'
import { bandForFrequency } from '@ham2k/lib-operation-data'
import type { AdifToQSONOptions, ParsedQSON, QSO, QSOReference, QSOWithMetadata } from '../types'

export function adifToQSON (str: string, options: AdifToQSONOptions = {}): ParsedQSON {
  const qson = parseADIF(str, options)
  qson.version = '0.4'
  return qson
}

function parseADIF (str: string, options: AdifToQSONOptions = {}): ParsedQSON {
  let headers: Record<string, unknown> = {}
  const qsos: QSOWithMetadata[] = []
  const errors: QSOWithMetadata[] = []

  const adif: SimpleAdif = AdifParser.parseAdi(cleanupBadADIF(str))
  headers = adif.header ?? {}

  if (headers.programid === 'LoTW') {
    options.genericQSL = false
  } else {
    options.genericQSL = 'qsl'
  }

  let qsoCount = 0
  if (!adif.records) {
    return {
      source: 'adif',
      rawHeaders: headers,
      qsos,
      errors
    }
  }

  adif.records.forEach((adifQSO) => {
    const qso = parseAdifQSO(adifQSO, options)
    if (qso) {
      qsoCount++
      qso._number = qsoCount
      if (options.source) qso._source = `${options.source}:qso-${qsoCount}`

      if (qso._error) {
        errors.push(qso)
      } else {
        qsos.push(qso)
      }
    }
  })

  qsos.sort((a, b) => {
    if ((a.startAtMillis ?? 0) !== (b.startAtMillis ?? 0)) {
      return (a.startAtMillis ?? 0) - (b.startAtMillis ?? 0)
    } else {
      return (a._number ?? 0) - (b._number ?? 0)
    }
  })

  return {
    source: 'adif',
    rawHeaders: headers,
    qsos,
    errors
  }
}

function condSet (
  src: Record<string, string>,
  dest: Record<string, unknown>,
  field: string,
  destField?: string,
  f?: (value: string) => unknown
): unknown {
  let val: unknown = src[field] ?? src[`${field}_intl`]

  if (val !== undefined) {
    val = f ? f(String(val)) : val
    dest[destField ?? field] = val
  }

  return val
}

const REGEXP_FOR_EOH = /<BR>(?=(.*)<EOH>)/gi
const REGEXP_FOR_MIXW_BAD_ADIF = /<(PROGRAMID|PROGRAMVERSION)>(.+)([\n\r]+)/gi

function cleanupBadADIF (str: string): string {
  str = str.replace(REGEXP_FOR_EOH, '')
  str = str.replace(REGEXP_FOR_MIXW_BAD_ADIF, (_match: string, p1: string, p2: string, p3: string) => `<${p1}:${p2.length}>${p2}${p3}`)
  return str
}

const REGEXP_FOR_US_COUNTRY = /(United States|Hawaii|Alaska)/i
const REGEXP_FOR_OTHER_COUNTRIES_WITH_COUNTIES = /(Puerto Rico)/i

function cleanupCounty (country: unknown, county: string): string {
  if (typeof country === 'string' && country.match(REGEXP_FOR_US_COUNTRY)) {
    return `US/${county.replace(/,\s*/, '/')}`
  } else if (typeof country === 'string' && country.match(REGEXP_FOR_OTHER_COUNTRIES_WITH_COUNTIES)) {
    return county.replace(/,\s*/, '/')
  } else {
    return `??/${county.replace(/,\s*/, '/')}`
  }
}

function parseAdifQSO (adifQSO: Record<string, string>, options: AdifToQSONOptions): QSOWithMetadata {
  const qso: QSOWithMetadata = { our: {}, their: {} }
  try {
    condSet(adifQSO, qso.their, 'call', 'call', (x) => x.replace('_', '/'))
    condSet(adifQSO, qso.their, 'contacted_op', 'operator', (x) => x.replace('_', '/'))
    condSet(adifQSO, qso.their, 'eq_call', 'owner', (x) => x.replace('_', '/'))

    condSet(adifQSO, qso.our, 'operator', 'operator', (x) => x.replace('_', '/'))
    condSet(adifQSO, qso.our, 'owner_callsign', 'owner', (x) => x.replace('_', '/'))
    condSet(adifQSO, qso.our, 'operator', 'call', (x) => x.replace('_', '/'))
    condSet(adifQSO, qso.our, 'station_callsign', 'call', (x) => x.replace('_', '/'))

    qso.freq = parseFrequency(adifQSO.freq)
    qso.band = (typeof adifQSO.band === 'string' && adifQSO.band.toLowerCase()) || (typeof qso.freq === 'number' ? bandForFrequency(qso.freq) : undefined)

    if (adifQSO.freq_rx !== undefined) {
      const rx = parseFrequency(adifQSO.freq_rx)
      if (rx !== qso.freq) {
        qso.their.freq = parseFrequency(adifQSO.freq_rx)
        qso.their.band = (adifQSO.band_rx as string | undefined) || (typeof qso.their.freq === 'number' ? bandForFrequency(qso.their.freq) : undefined)
      }
    }

    qso.mode = adifQSO.mode as string | undefined

    if (adifQSO.qso_date !== undefined) {
      qso.startAt = adifDateToISO(String(adifQSO.qso_date), String(adifQSO.time_on ?? adifQSO.time_off ?? '000000'))
      qso.startAtMillis = Date.parse(qso.startAt).valueOf()
    }

    if (adifQSO.qso_date_off !== undefined) {
      qso.endAt = adifDateToISO(String(adifQSO.qso_date_off), String(adifQSO.time_off ?? '235959'))
      qso.endAtMillis = Date.parse(qso.endAt).valueOf()
    } else if (adifQSO.time_off !== undefined) {
      qso.endAt = adifDateToISO(String(adifQSO.qso_date), String(adifQSO.time_off ?? '235959'))
      qso.endAtMillis = Date.parse(qso.endAt).valueOf()
      if ((qso.endAtMillis ?? 0) < (qso.startAtMillis ?? 0)) {
        qso.endAtMillis = (qso.endAtMillis ?? 0) + (24 * 60 * 60 * 1000)
        qso.endAt = new Date(qso.endAtMillis).toISOString()
      }
    }

    if (qso.endAt === undefined && qso.startAt !== undefined) {
      qso.endAt = qso.startAt
      qso.endAtMillis = qso.startAtMillis
    }
    if (qso.startAt === undefined && qso.endAt !== undefined) {
      qso.startAt = qso.endAt
      qso.startAtMillis = qso.endAtMillis
    }

    condSet(adifQSO, qso.their, 'name', 'name')
    condSet(adifQSO, qso.their, 'cont', 'continent')
    condSet(adifQSO, qso.their, 'country', 'entityName')
    condSet(adifQSO, qso.their, 'country', 'country')
    condSet(adifQSO, qso.their, 'qth', 'qth')
    condSet(adifQSO, qso.their, 'city', 'city')
    condSet(adifQSO, qso.their, 'state', 'state')
    condSet(adifQSO, qso.their, 'region', 'regionCode')
    condSet(adifQSO, qso.their, 'rst_rcvd', 'sent')
    condSet(adifQSO, qso.their, 'cnty', 'county', (x) => cleanupCounty(qso.their.country, x))
    condSet(adifQSO, qso.their, 'cqz', 'cqZone', (x) => parseInt(x, 10))
    condSet(adifQSO, qso.their, 'cq_zone', 'cqZone', (x) => parseInt(x, 10))
    condSet(adifQSO, qso.their, 'ituz', 'ituZone', (x) => parseInt(x, 10))
    condSet(adifQSO, qso.their, 'itu_zone', 'ituZone', (x) => parseInt(x, 10))
    condSet(adifQSO, qso.their, 'dxcc', 'dxccCode', (x) => parseInt(x, 10))
    condSet(adifQSO, qso.their, 'email', 'email')
    condSet(adifQSO, qso.their, 'gridsquare', 'grid')
    condSet(adifQSO, qso.their, 'lat', 'lat')
    condSet(adifQSO, qso.their, 'lon', 'lon')
    condSet(adifQSO, qso.their, 'ituPrefix', 'entityPrefix')

    condSet(adifQSO, qso.our, 'my_name', 'name')
    condSet(adifQSO, qso.our, 'my_cont', 'continent')
    condSet(adifQSO, qso.our, 'my_country', 'entityName')
    condSet(adifQSO, qso.our, 'my_country', 'country')
    condSet(adifQSO, qso.our, 'my_qth', 'qth')
    condSet(adifQSO, qso.our, 'my_city', 'city')
    condSet(adifQSO, qso.our, 'my_state', 'state')
    condSet(adifQSO, qso.our, 'my_region', 'regionCode')
    condSet(adifQSO, qso.our, 'rst_sent', 'sent')
    condSet(adifQSO, qso.our, 'my_cnty', 'county', (x) => cleanupCounty(qso.our.country, x))
    condSet(adifQSO, qso.our, 'my_cqz', 'cqZone', (x) => parseInt(x, 10))
    condSet(adifQSO, qso.our, 'my_cq_zone', 'cqZone', (x) => parseInt(x, 10))
    condSet(adifQSO, qso.our, 'my_ituz', 'ituZone', (x) => parseInt(x, 10))
    condSet(adifQSO, qso.our, 'my_itu_zone', 'ituZone', (x) => parseInt(x, 10))
    condSet(adifQSO, qso.our, 'my_dxcc', 'dxccCode', (x) => parseInt(x, 10))
    condSet(adifQSO, qso.our, 'my_email', 'email')
    condSet(adifQSO, qso.our, 'my_gridsquare', 'grid')
    condSet(adifQSO, qso.our, 'my_lat', 'lat')
    condSet(adifQSO, qso.our, 'my_lon', 'lon')
    condSet(adifQSO, qso.our, 'my_pfx', 'entityPrefix')

    condSet(adifQSO, qso.our, 'tx_pwr', 'power')

    if (adifQSO.app_qrzlog_qsldate !== undefined) {
      qso.qsl = qso.qsl ?? {}
      qso.qsl.qrz = { received: true }
      condSet(adifQSO, qso.qsl.qrz, 'app_qrzlog_logid', 'id')
      condSet(adifQSO, qso.qsl.qrz, 'app_qrzlog_qsldate', 'receivedOn', adifDateToISO)
    }

    if (adifQSO.lotw_qslrdate !== undefined) {
      qso.qsl = qso.qsl ?? {}
      qso.qsl.lotw = { received: true }
      condSet(adifQSO, qso.qsl.lotw, 'lotw_qslrdate', 'receivedOn', adifDateToISO)
      condSet(adifQSO, qso.qsl.lotw, 'lotw_qslsdate', 'sentOn', adifDateToISO)
    } else if (adifQSO.app_lotw_rxqsl !== undefined) {
      qso.qsl = qso.qsl ?? {}
      qso.qsl.lotw = { received: true }
      condSet(adifQSO, qso.qsl.lotw, 'app_qrzlog_logid', 'id')
      condSet(adifQSO, qso.qsl.lotw, 'app_lotw_rxqsl', 'receivedOn', (x) => x.replace(/(\d+) (\d+):/, '$1T$2:') + 'Z')
      condSet(adifQSO, qso.qsl.lotw, 'app_lotw_rxqso', 'sentOn', (x) => x.replace(/(\d+) (\d+):/, '$1T$2:') + 'Z')
    } else if (adifQSO.lotw_qsl_rcvd === 'Y') {
      qso.qsl = qso.qsl ?? {}
      qso.qsl.lotw = { received: true }
    }

    if (adifQSO.eqsl_qsl_rcvd === 'Y') {
      qso.qsl = qso.qsl ?? {}
      qso.qsl.eqsl = { received: true }
      condSet(adifQSO, qso.qsl.eqsl, 'eqsl_sql_rdate', 'receivedOn', adifDateToISO)
    }

    if (adifQSO.app_dxkeeper_clublog_qsl_rcvd === 'Y') {
      qso.qsl = qso.qsl ?? {}
      qso.qsl.clublog = { received: true }
      condSet(adifQSO, qso.qsl.clublog, 'app_dxkeeper_clublog_qslrdate', 'receivedOn', adifDateToISO)
    }

    if (adifQSO.qsl_rcvd === 'Y' && options.genericQSL) {
      qso.qsl = qso.qsl ?? {}
      qso.qsl.qsl = { received: true }
      condSet(adifQSO, qso.qsl.qsl, 'qslrdate', 'receivedOn', adifDateToISO)
      condSet(adifQSO, qso.qsl.qsl, 'qslsdate', 'sentOn', adifDateToISO)
    }

    Object.keys(qso.qsl ?? {}).forEach((s) => {
      const method = qso.qsl?.[s]
      if (!method || typeof method !== 'object') return

      qso.qsl = qso.qsl ?? {}
      qso.qsl.received = Boolean(qso.qsl.received || method.received)

      if (method.receivedOn) {
        method.receivedOnMillis = Date.parse(method.receivedOn).valueOf()
      }

      if (method.sentOn) {
        method.sentOnMillis = Date.parse(method.sentOn).valueOf()
      }
    })

    if (adifQSO.contest_id !== undefined) {
      qso.refs = qso.refs ?? []
      qso.refs.push({ type: 'contest', ref: String(adifQSO.contest_id) })
    }

    if (adifQSO.iota !== undefined) {
      qso.refs = qso.refs ?? []
      const ref: QSOReference = { type: 'iota', ref: String(adifQSO.iota) }
      condSet(adifQSO, ref, 'iota_island_id', 'island')
      qso.refs.push(ref)
    }
    if (adifQSO.my_iota !== undefined) {
      qso.refs = qso.refs ?? []
      const ref: QSOReference = { type: 'iotaActivation', ref: String(adifQSO.my_iota) }
      condSet(adifQSO, ref, 'my_iota_island_id', 'island')
      qso.refs.push(ref)
    }

    if (adifQSO.sota !== undefined) {
      qso.refs = qso.refs ?? []
      qso.refs.push({ type: 'sota', ref: String(adifQSO.sota) })
    }
    if (adifQSO.my_sota !== undefined) {
      qso.refs = qso.refs ?? []
      qso.refs.push({ type: 'sotaActivation', ref: String(adifQSO.my_sota) })
    }

    if (adifQSO.sig !== undefined || adifQSO.sig_intl !== undefined || adifQSO.my_sig !== undefined || adifQSO.my_sig_intl !== undefined) {
      const sigType = String(adifQSO.sig_intl ?? adifQSO.my_sig_intl ?? adifQSO.sig ?? adifQSO.my_sig).toLowerCase()

      qso.refs = qso.refs ?? []

      const sigValue = adifQSO.sig_info_intl ?? adifQSO.sig_info
      if (sigValue !== undefined || adifQSO.sig !== undefined || adifQSO.sig_intl !== undefined) qso.refs.push({ type: sigType, ref: sigValue as string | undefined })

      const mySigValue = adifQSO.my_sig_info_intl ?? adifQSO.my_sig_info
      if (mySigValue !== undefined || adifQSO.my_sig !== undefined || adifQSO.my_sig_intl !== undefined) qso.refs.push({ type: `${sigType}Activation`, ref: mySigValue as string | undefined })
    }

    return qso
  } catch (error: unknown) {
    const e = error as Error
    qso._error = `${e.name}: ${e.message}`
    console.error(
      `Error parsing ADIF QSO - ${e.name}: ${e.message}`,
      '-- QSO Data:',
      adifQSO,
      '-- Error:',
      error
    )
    return qso
  }
}

const REGEXP_FOR_NUMERIC_FREQUENCY = /^[\d.]+$/

function parseFrequency (freq: unknown): number | string | undefined {
  if (typeof freq === 'string' && freq.match(REGEXP_FOR_NUMERIC_FREQUENCY)) {
    const n = Number.parseFloat(freq) * 1000
    return Math.round((n + Number.EPSILON) * 100) / 100
  } else if (typeof freq === 'number') {
    return freq
  } else {
    return freq as string | undefined
  }
}

function adifDateToISO (str: string, time?: string): string {
  if (time && time.indexOf(':')) {
    time = [time.substring(0, 2) || '00', time.substring(2, 4) || '00', time.substring(4, 6) || '00'].join(':')
  } else {
    time = '00:00:00'
  }
  return [str.substring(0, 4), str.substring(4, 6), str.substring(6, 8)].join('-') + `T${time}Z`
}

export type { QSO }
