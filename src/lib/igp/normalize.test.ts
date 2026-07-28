import { describe, it, expect } from 'vitest'
import { normalizeSismo, normalizeSismos } from './normalize'
import type { RawIgpFeature } from './types'

/**
 * Epoch tal como lo devuelve el IGP en produccion (verificado en vivo el
 * 2026-07-27: objectid 2161 trae fecha=1785128400000). Equivale a
 * 2026-07-27T05:00:00.000Z, o sea la MEDIANOCHE del 27/07 en hora peruana
 * (UTC-5). Los fixtures que usan Date.UTC(a, m, d) sin horas NO reproducen
 * este formato y por eso ocultan el desfase de 5 horas.
 */
const FECHA_REAL_IGP = 1785128400000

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

  // --- Defecto 4: desfase de zona horaria con el epoch REAL del IGP ---
  //
  // Convencion fijada por estos tests: los campos UTC del Date representan el
  // reloj de pared PERUANO. Es la convencion que ya asume la UI, que formatea
  // con getUTC* (ver formatearInstante en components/Mapa.tsx).

  it('usa medianoche del dia peruano cuando "hora" es null y "fecha" trae el epoch real del IGP', () => {
    // fecha = 2026-07-27T05:00:00Z (medianoche peruana). Sin "hora" no hay
    // informacion horaria: el instante debe quedar en medianoche del 27, no
    // en las 05:00, que seria inventar una hora que el IGP nunca reporto.
    const raw = makeRaw({ fecha: FECHA_REAL_IGP, hora: null })

    const sismo = normalizeSismo(raw)

    expect(sismo?.instante).toEqual(new Date(Date.UTC(2026, 6, 27, 0, 0, 0)))
  })

  it('no adelanta el dia cuando "hora" viene poblada y "fecha" trae el epoch real del IGP', () => {
    // Registro real: objectid 2161, fecha=1785128400000, hora="21:58:41".
    // El sismo ocurrio el 27/07 a las 21:58:41 hora peruana; el instante debe
    // reflejar ese dia y esa hora, no correrse al 28.
    const raw = makeRaw({ fecha: FECHA_REAL_IGP, hora: '21:58:41' })

    const sismo = normalizeSismo(raw)

    expect(sismo?.instante).toEqual(new Date(Date.UTC(2026, 6, 27, 21, 58, 41)))
  })

  it('mantiene el instante estable sin importar la zona horaria de la maquina', () => {
    // Determinismo: el resultado se compara contra un epoch absoluto, y la
    // implementacion solo usa setters UTC. Si alguna vez se colara un setter
    // local (setHours), este test fallaria en cualquier maquina fuera de UTC.
    const raw = makeRaw({ fecha: FECHA_REAL_IGP, hora: '00:00:00' })

    const sismo = normalizeSismo(raw)

    expect(sismo?.instante.getTime()).toBe(Date.UTC(2026, 6, 27, 0, 0, 0))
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
