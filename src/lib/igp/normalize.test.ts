import { describe, it, expect } from 'vitest'
import { normalizeSismo, normalizeSismos } from './normalize'
import type { RawIgpFeature } from './types'

// Helper: construye un RawIgpFeature valido, con overrides puntuales por test.
function makeRaw(overrides: Partial<RawIgpFeature> = {}): RawIgpFeature {
  return {
    objectid: 1,
    fecha: Date.UTC(2026, 6, 18), // 2026-07-18 medianoche UTC
    hora: '21:24:34',
    lat: -12.12,
    lon: -75.28,
    prof: 24,
    magnitud: 5.1,
    ref: '7 km al S de Chupaca, Chupaca - Junín',
    int_: 'IV-V Chupaca',
    departamento: null,
    ...overrides,
  }
}

describe('normalizeSismo', () => {
  it('normaliza un registro valido combinando fecha (dia) + hora en el instante', () => {
    const raw = makeRaw()

    const sismo = normalizeSismo(raw)

    expect(sismo).not.toBeNull()
    expect(sismo?.id).toBe(1)
    expect(sismo?.instante).toEqual(new Date(Date.UTC(2026, 6, 18, 21, 24, 34)))
    expect(sismo?.lat).toBe(-12.12)
    expect(sismo?.lon).toBe(-75.28)
    expect(sismo?.profundidadKm).toBe(24)
    expect(sismo?.magnitud).toBe(5.1)
    expect(sismo?.referencia).toBe('7 km al S de Chupaca, Chupaca - Junín')
    expect(sismo?.intensidad).toBe('IV-V Chupaca')
  })

  it('descarta el registro si lat es null', () => {
    const raw = makeRaw({ lat: null })

    expect(normalizeSismo(raw)).toBeNull()
  })

  it('descarta el registro si fecha es null (registro sucio real de la API)', () => {
    const raw = makeRaw({ fecha: null })

    expect(normalizeSismo(raw)).toBeNull()
  })

  it('descarta el registro si lon es null', () => {
    const raw = makeRaw({ lon: null })

    expect(normalizeSismo(raw)).toBeNull()
  })

  it('descarta el registro si magnitud es null', () => {
    const raw = makeRaw({ magnitud: null })

    expect(normalizeSismo(raw)).toBeNull()
  })

  it('usa medianoche del dia de "fecha" cuando "hora" es null', () => {
    const raw = makeRaw({ hora: null })

    const sismo = normalizeSismo(raw)

    expect(sismo?.instante).toEqual(new Date(Date.UTC(2026, 6, 18, 0, 0, 0)))
  })

  it('usa medianoche del dia de "fecha" cuando "hora" es string vacio', () => {
    const raw = makeRaw({ hora: '' })

    const sismo = normalizeSismo(raw)

    expect(sismo?.instante).toEqual(new Date(Date.UTC(2026, 6, 18, 0, 0, 0)))
  })

  it('conserva intensidad null cuando int_ no viene reportado', () => {
    const raw = makeRaw({ int_: null })

    const sismo = normalizeSismo(raw)

    expect(sismo?.intensidad).toBeNull()
  })
})

describe('normalizeSismos', () => {
  it('filtra registros invalidos y ordena por instante descendente', () => {
    // Mismo dia (misma "fecha"), horas distintas: si se ordenara solo por
    // "fecha" (granularidad de dia) este caso NO revelaria diferencia alguna,
    // por eso el ordenamiento debe usar el instante combinado (fecha + hora).
    const mismoDia = Date.UTC(2026, 6, 20)
    const masTemprano = makeRaw({ objectid: 10, fecha: mismoDia, hora: '08:00:00' })
    const masTarde = makeRaw({ objectid: 11, fecha: mismoDia, hora: '15:30:00' })
    const registroSucio = makeRaw({ objectid: 99, fecha: null, lat: null, lon: null, ref: null })

    const sismos = normalizeSismos([masTemprano, registroSucio, masTarde])

    expect(sismos).toHaveLength(2)
    expect(sismos[0].id).toBe(11) // el mas tarde va primero (descendente)
    expect(sismos[1].id).toBe(10)
  })
})
