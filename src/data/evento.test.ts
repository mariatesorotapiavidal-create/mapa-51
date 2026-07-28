// Tests de integridad de los datos verificados del sismo de Chupaca (2026-07-18).
// TDD: este archivo se escribe/actualiza ANTES que evento.ts y debe fallar hasta implementarlo.
import { describe, expect, it } from 'vitest'
import * as evento from './evento'
import {
  DECRETOS_EMERGENCIA,
  DISTRITOS_EMERGENCIA,
  LOCALIDADES_AFECTADAS,
  PROFUNDIDAD_REPLICAS_KM,
  REVISIONES_SISMO,
  SECUENCIA_SISMICA,
  SECUENCIA_SISMICA_CORTE,
  SISMO_PRINCIPAL,
  SISMO_PRINCIPAL_PRELIMINAR,
  VICTIMAS,
  fechaLocalPeruana,
} from './evento'

/** Fecha en zona horaria de Lima (UTC-5), calculada por Intl y no por aritmetica propia. */
function fechaEnLima(fecha: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Lima',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(fecha)
}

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

  it('usa las coordenadas que PUBLICA el informe revisado, no las de la solucion preliminar', () => {
    // El informe tecnico SI publica coordenadas propias en su cuadro "2.1.- Parametros
    // hipocentrales": Latitud Sur -12.18, Longitud Oeste -75.31. Mientras se creyo que no
    // las publicaba, este objeto mezclaba la referencia textual del informe revisado con
    // las coordenadas de la solucion preliminar: dos soluciones distintas en un mismo dato.
    expect(SISMO_PRINCIPAL.latitud).toBe(-12.18)
    expect(SISMO_PRINCIPAL.longitud).toBe(-75.31)
  })

  it('no comparte coordenadas con la solucion preliminar: son soluciones distintas', () => {
    expect(SISMO_PRINCIPAL.latitud).not.toBe(SISMO_PRINCIPAL_PRELIMINAR.latitud)
    expect(SISMO_PRINCIPAL.longitud).not.toBe(SISMO_PRINCIPAL_PRELIMINAR.longitud)
  })

  it('declara la procedencia CAMPO POR CAMPO, no una sola fuente para todo el objeto', () => {
    // Un unico campo `fuente` a nivel de objeto afirma que esa fuente publica TODOS los
    // valores, y no es cierto: la hora con segundos sale de la API, no del informe.
    const camposDeDatos = [
      'fecha',
      'horaLocal',
      'latitud',
      'longitud',
      'profundidadKm',
      'magnitud',
      'intensidad',
      'referencia',
      'fallaCausante',
    ] as const

    for (const campo of camposDeDatos) {
      const origen = SISMO_PRINCIPAL.procedencia[campo]
      expect(origen, `falta procedencia de ${campo}`).toBeDefined()
      expect(origen.fuente.length).toBeGreaterThan(0)
      expect(REVISIONES_SISMO).toContain(origen.revision)
    }
  })

  it('atribuye los parametros hipocentrales al informe y la hora con segundos a la API', () => {
    // El informe da la hora local como "19h 24min", pero su propia hora universal
    // (02h 24min del 19/07) equivale a las 21:24 locales: es una errata del documento.
    // Los segundos solo los publica la API, asi que ese campo NO puede atribuirse al informe.
    expect(SISMO_PRINCIPAL.procedencia.latitud.fuente).toContain('repositorio.igp.gob.pe')
    expect(SISMO_PRINCIPAL.procedencia.profundidadKm.fuente).toContain('repositorio.igp.gob.pe')
    expect(SISMO_PRINCIPAL.procedencia.magnitud.fuente).toContain('repositorio.igp.gob.pe')
    expect(SISMO_PRINCIPAL.procedencia.horaLocal.fuente).toContain('ide.igp.gob.pe')
    expect(SISMO_PRINCIPAL.procedencia.horaLocal.revision).toBe('preliminar')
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

describe('SECUENCIA_SISMICA (snapshot de la API del IGP)', () => {
  it('suma los 12 eventos que devuelve la API, no los 11 de un snapshot vencido', () => {
    // La app publicaba "11 sismos" mientras la API que ella misma consulta devolvia 12
    // (verificado con returnCountOnly=true). Publicar un conteo estatico que contradice
    // a la fuente en vivo es desinformacion.
    const total = SECUENCIA_SISMICA.reduce((suma, dia) => suma + dia.cantidadEventos, 0)
    expect(total).toBe(12)
  })

  it('registra los DOS eventos del 27/07, no solo uno', () => {
    // La API devuelve 21:14:36 (M3.5) y 21:58:41 (M3.4) ese dia.
    const dia = SECUENCIA_SISMICA.find((d) => d.fecha === '2026-07-27')
    expect(dia).toBeDefined()
    expect(dia?.cantidadEventos).toBe(2)
    expect(dia?.magnitudMaxima).toBe(3.5)
  })

  it('declara una fecha de corte: un conteo estatico sin corte es informacion defectuosa', () => {
    expect(SECUENCIA_SISMICA_CORTE).toBeInstanceOf(Date)
  })

  it('publica la fecha de corte del snapshot en hora peruana, no corrida por UTC', () => {
    expect(fechaLocalPeruana(SECUENCIA_SISMICA_CORTE)).toBe(fechaEnLima(SECUENCIA_SISMICA_CORTE))
  })

  it('no adelanta el corte mas alla del ultimo dia con actividad registrada', () => {
    const ultimoDia = SECUENCIA_SISMICA[SECUENCIA_SISMICA.length - 1].fecha
    expect(fechaLocalPeruana(SECUENCIA_SISMICA_CORTE) >= ultimoDia).toBe(true)
  })

  it('mantiene los dias en orden cronologico y sin repetir fechas', () => {
    const fechas = SECUENCIA_SISMICA.map((d) => d.fecha)
    expect([...fechas].sort()).toEqual(fechas)
    expect(new Set(fechas).size).toBe(fechas.length)
  })
})

describe('PROFUNDIDAD_REPLICAS_KM', () => {
  it('refleja el rango REAL de la API (9 a 18 km), no el "9-12 km" heredado', () => {
    // El rango "9-12 km" omitia la replica de 18 km del 18/07 21:41.
    expect(PROFUNDIDAD_REPLICAS_KM.minimaKm).toBe(9)
    expect(PROFUNDIDAD_REPLICAS_KM.maximaKm).toBe(18)
  })

  it('desmiente que las replicas sean mas someras que el evento principal revisado', () => {
    // Afirmacion heredada de cuando el principal se creia de 24 km (solucion preliminar).
    // Con la solucion revisada (9.5 km) las replicas son iguales o MAS PROFUNDAS.
    expect(PROFUNDIDAD_REPLICAS_KM.maximaKm).toBeGreaterThan(SISMO_PRINCIPAL.profundidadKm)
    expect(PROFUNDIDAD_REPLICAS_KM.masSomerasQuePrincipal).toBe(false)
  })

  it('declara que el rango es preliminar: se compara contra una profundidad revisada', () => {
    // Comparar replicas preliminares con el principal REVISADO mezcla estados de revision.
    expect(PROFUNDIDAD_REPLICAS_KM.revision).toBe('preliminar')
    expect(PROFUNDIDAD_REPLICAS_KM.fuente).toContain('ide.igp.gob.pe')
  })
})

describe('LOCALIDADES_AFECTADAS', () => {
  it('registra el anexo Pumpunya, el centro poblado mas golpeado del desastre', () => {
    const pumpunya = LOCALIDADES_AFECTADAS.find((l) => l.nombre === 'Pumpunya')
    expect(pumpunya).toBeDefined()
    expect(pumpunya?.distrito).toBe('Chongos Bajo')
    expect(pumpunya?.provincia).toBe('Chupaca')
  })

  it('usa para Pumpunya las coordenadas reales de OpenStreetMap, no unas inventadas', () => {
    const pumpunya = LOCALIDADES_AFECTADAS.find((l) => l.nombre === 'Pumpunya')
    expect(pumpunya?.latitud).toBeCloseTo(-12.15401, 4)
    expect(pumpunya?.longitud).toBeCloseTo(-75.26206, 4)
    expect(pumpunya?.fuenteCoordenadas).toContain('openstreetmap')
  })

  it('ubica toda localidad con coordenadas dentro del territorio peruano', () => {
    for (const localidad of LOCALIDADES_AFECTADAS) {
      if (localidad.latitud === null || localidad.longitud === null) continue
      expect(localidad.latitud).toBeGreaterThanOrEqual(-18)
      expect(localidad.latitud).toBeLessThanOrEqual(0)
      expect(localidad.longitud).toBeGreaterThanOrEqual(-82)
      expect(localidad.longitud).toBeLessThanOrEqual(-68)
    }
  })

  it('exige fuente de coordenadas cuando hay coordenadas, y motivo cuando no las hay', () => {
    // Una localidad sin coordenada es honesta; una coordenada sin procedencia es una
    // mentira en un mapa. Las dos cosas no pueden quedar en el aire.
    for (const localidad of LOCALIDADES_AFECTADAS) {
      const tieneCoordenadas = localidad.latitud !== null && localidad.longitud !== null
      if (tieneCoordenadas) {
        expect(localidad.fuenteCoordenadas, `${localidad.nombre} sin fuente`).toBeTruthy()
      } else {
        expect(localidad.motivoSinCoordenadas, `${localidad.nombre} sin motivo`).toBeTruthy()
      }
    }
  })

  it('NUNCA desglosa fallecidos por localidad: ninguna fuente oficial publica ese reparto', () => {
    // El Reporte N.36 da 5 fallecidos como TOTAL, con registro nominal pero sin reparto
    // geografico. Los desgloses de prensa (5+1=6) pertenecen a la cifra ya corregida y
    // no cuadran con el total vigente. Poner un numero por localidad seria inventarlo.
    for (const localidad of LOCALIDADES_AFECTADAS) {
      expect(localidad.fallecidos, `${localidad.nombre} afirma un desglose`).toBeNull()
    }
  })

  it('distingue las victimas mortales confirmadas de las solo atribuidas por prensa', () => {
    const pumpunya = LOCALIDADES_AFECTADAS.find((l) => l.nombre === 'Pumpunya')
    const huacrapuquio = LOCALIDADES_AFECTADAS.find((l) => l.nombre === 'Huacrapuquio')
    expect(pumpunya?.victimasMortales).toBe('confirmadas')
    expect(huacrapuquio?.victimasMortales).toBe('no-verificada')
  })

  it('declara fuente y fecha de corte en cada localidad', () => {
    for (const localidad of LOCALIDADES_AFECTADAS) {
      expect(localidad.fuente.length).toBeGreaterThan(0)
      expect(localidad.fechaCorte).toBeInstanceOf(Date)
    }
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

describe('fecha de corte en hora peruana', () => {
  it('publica el 27/07, no el 28/07 que produce formatear el corte en UTC', () => {
    // REGRESION: el corte es 2026-07-27 20:00 en Peru (UTC-5) = 2026-07-28T01:00Z.
    // toISOString().slice(0,10) devuelve "2026-07-28": un dia MAS del corte real, y lo
    // hace con cualquier corte posterior a las 19:00 hora peruana.
    expect(fechaLocalPeruana(VICTIMAS.damnificados.fechaCorte)).toBe('2026-07-27')
    expect(VICTIMAS.damnificados.fechaCorte.toISOString().slice(0, 10)).toBe('2026-07-28')
  })

  it('coincide con la fecha que calcula Intl en America/Lima', () => {
    for (const cifra of Object.values(VICTIMAS)) {
      expect(fechaLocalPeruana(cifra.fechaCorte)).toBe(fechaEnLima(cifra.fechaCorte))
    }
  })

  it('cada cifra expone su fecha de corte peruana ya formateada, lista para la UI', () => {
    // Asi ningun consumidor tiene que saber que Peru es UTC-5 para no correr el dia.
    for (const cifra of Object.values(VICTIMAS)) {
      expect(cifra.fechaCorteLocal).toBe(fechaLocalPeruana(cifra.fechaCorte))
    }
  })

  it('no corre el dia en un corte de fin de mes posterior a las 19:00 peruanas', () => {
    const corteFinDeMes = new Date('2026-07-31T23:30:00-05:00')
    expect(fechaLocalPeruana(corteFinDeMes)).toBe('2026-07-31')
    expect(corteFinDeMes.toISOString().slice(0, 10)).toBe('2026-08-01')
  })
})

describe('cifras sin fuente verificable', () => {
  it('no exporta un conteo de instituciones educativas danadas', () => {
    // Se exportaba INSTITUCIONES_EDUCATIVAS_DANADAS = 10 sin fuente ni fecha de corte.
    // Ninguna fuente consultada respalda ese 10: la DRE Junin reporta 22 instituciones
    // "afectadas" en Junin (Chupaca y Huancayo), sin distinguir dano estructural y con
    // un ambito distinto al de "UGEL Chupaca". Un numero que nadie publica no se publica.
    expect(evento).not.toHaveProperty('INSTITUCIONES_EDUCATIVAS_DANADAS')
  })
})
