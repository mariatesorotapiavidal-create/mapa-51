// Tests de integridad de los datos verificados del sismo de Chupaca (2026-07-18).
// TDD: este archivo se escribe/actualiza ANTES que evento.ts y debe fallar hasta implementarlo.
import { describe, expect, it } from 'vitest'
import {
  DECRETOS_EMERGENCIA,
  DISTRITOS_EMERGENCIA,
  REVISIONES_SISMO,
  SISMO_PRINCIPAL,
  SISMO_PRINCIPAL_PRELIMINAR,
  VICTIMAS,
} from './evento'

describe('SISMO_PRINCIPAL (version revisada, informe tecnico final IGP)', () => {
  it('ubica el epicentro dentro del territorio peruano', () => {
    // Wikipedia publico 14.691/-92.886 (latitud NORTE, frente a Mexico): este test
    // existe para que ese error jamas pueda colarse en mapa51.
    expect(SISMO_PRINCIPAL.latitud).toBeGreaterThanOrEqual(-18)
    expect(SISMO_PRINCIPAL.latitud).toBeLessThanOrEqual(0)
    expect(SISMO_PRINCIPAL.longitud).toBeGreaterThanOrEqual(-82)
    expect(SISMO_PRINCIPAL.longitud).toBeLessThanOrEqual(-68)
  })

  it('conserva los valores REVISADOS del informe tecnico final del IGP (Tavera et al.)', () => {
    expect(SISMO_PRINCIPAL.fecha).toBe('2026-07-18')
    expect(SISMO_PRINCIPAL.horaLocal).toBe('21:24:34')
    expect(SISMO_PRINCIPAL.magnitud).toBe(5.4)
    expect(SISMO_PRINCIPAL.profundidadKm).toBe(9.5)
    expect(SISMO_PRINCIPAL.referencia).toContain('14 km')
    expect(SISMO_PRINCIPAL.revision).toBe('revisada')
    expect(SISMO_PRINCIPAL.fuente).toContain('repositorio.igp.gob.pe')
  })

  it('NO deriva coordenadas nuevas por trigonometria: conserva -12.12/-75.28 de la API', () => {
    // El informe final solo da la referencia textual "14 km al S-SO de Chupaca", sin
    // coordenadas numericas propias. Inventar unas por trigonometria seria fabricar un dato.
    expect(SISMO_PRINCIPAL.latitud).toBe(-12.12)
    expect(SISMO_PRINCIPAL.longitud).toBe(-75.28)
  })
})

describe('SISMO_PRINCIPAL_PRELIMINAR (solucion automatica, API ArcGIS del IGP)', () => {
  it('conserva los valores preliminares tal como los expone la API en vivo', () => {
    expect(SISMO_PRINCIPAL_PRELIMINAR.magnitud).toBe(5.1)
    expect(SISMO_PRINCIPAL_PRELIMINAR.profundidadKm).toBe(24)
    expect(SISMO_PRINCIPAL_PRELIMINAR.intensidad).toBe('IV-V Chupaca')
    expect(SISMO_PRINCIPAL_PRELIMINAR.referencia).toBe('7 km al S de Chupaca, Chupaca - Junín')
    expect(SISMO_PRINCIPAL_PRELIMINAR.latitud).toBe(-12.12)
    expect(SISMO_PRINCIPAL_PRELIMINAR.longitud).toBe(-75.28)
    expect(SISMO_PRINCIPAL_PRELIMINAR.revision).toBe('preliminar')
  })
})

describe('procedencia y estado de revision', () => {
  it('todo dato del evento declara su revision (preliminar | revisada) y su fuente', () => {
    for (const sismo of [SISMO_PRINCIPAL, SISMO_PRINCIPAL_PRELIMINAR]) {
      expect(REVISIONES_SISMO).toContain(sismo.revision)
      expect(typeof sismo.fuente).toBe('string')
      expect(sismo.fuente.length).toBeGreaterThan(0)
    }
  })

  it('preliminar y revisada son estados distintos, no deben coincidir', () => {
    expect(SISMO_PRINCIPAL.revision).not.toBe(SISMO_PRINCIPAL_PRELIMINAR.revision)
  })
})

describe('DISTRITOS_EMERGENCIA', () => {
  it('contiene exactamente 7 distritos', () => {
    expect(DISTRITOS_EMERGENCIA).toHaveLength(7)
  })

  it('no repite ningun distrito', () => {
    const nombres = DISTRITOS_EMERGENCIA.map((d) => d.nombre)
    expect(new Set(nombres).size).toBe(nombres.length)
  })

  it('asigna un decreto valido (106 o 111) a cada distrito, sin excepcion', () => {
    for (const distrito of DISTRITOS_EMERGENCIA) {
      expect(DECRETOS_EMERGENCIA).toContain(distrito.decreto)
    }
  })

  it('declara nombre, provincia y departamento para cada distrito', () => {
    for (const distrito of DISTRITOS_EMERGENCIA) {
      expect(distrito.nombre.length).toBeGreaterThan(0)
      expect(distrito.provincia.length).toBeGreaterThan(0)
      expect(distrito.departamento).toBe('Junín')
    }
  })

  it('ubica correctamente los distritos de la ampliacion (DS 111) del resto (DS 106)', () => {
    const porDecreto106 = DISTRITOS_EMERGENCIA.filter((d) => d.decreto === 'DS-106-2026-PCM')
    const porDecreto111 = DISTRITOS_EMERGENCIA.filter((d) => d.decreto === 'DS-111-2026-PCM')
    expect(porDecreto106.map((d) => d.nombre).sort()).toEqual(
      ['Chongos Bajo', 'Chupuro', 'Huacrapuquio', 'San Juan de Iscos', 'Viques'].sort(),
    )
    expect(porDecreto111.map((d) => d.nombre).sort()).toEqual(['Ahuac', 'Huayucachi'].sort())
  })
})

describe('VICTIMAS (COEN-INDECI Reporte N.° 36, corte 2026-07-27 20:00)', () => {
  it('obliga a declarar unidad, fechaCorte y reporte en cada cifra', () => {
    // El tipo CifraVictimas exige estos 3 campos en compilacion; esto valida el dato en runtime.
    for (const cifra of Object.values(VICTIMAS)) {
      expect(['personas', 'familias']).toContain(cifra.unidad)
      expect(cifra.fechaCorte).toBeInstanceOf(Date)
      expect(typeof cifra.reporte).toBe('string')
      expect(cifra.reporte.length).toBeGreaterThan(0)
    }
  })

  it('reporta 5 fallecidos en unidad personas (no 6: cifra corregida por INDECI)', () => {
    expect(VICTIMAS.fallecidos.cantidad).toBe(5)
    expect(VICTIMAS.fallecidos.unidad).toBe('personas')
  })

  it('reporta 71 heridos en unidad personas (Reporte N.36, no el piso de prensa ">60")', () => {
    expect(VICTIMAS.heridos.cantidad).toBe(71)
    expect(VICTIMAS.heridos.unidad).toBe('personas')
  })

  it('reporta 2764 damnificados en unidad PERSONAS (no familias: cifra corregida)', () => {
    expect(VICTIMAS.damnificados.cantidad).toBe(2764)
    expect(VICTIMAS.damnificados.unidad).toBe('personas')
  })
})
