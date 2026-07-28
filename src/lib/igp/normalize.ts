// Funciones puras para normalizar features crudos del IGP en Sismo[] limpios.
import type { RawIgpFeature, Sismo } from './types'

/**
 * Combina "fecha" (epoch ms, granularidad de dia) con "hora" ("HH:MM:SS")
 * para producir el instante real del evento.
 *
 * Decision documentada: si "hora" viene null o vacio, se usa medianoche
 * (00:00:00) del dia de "fecha" tal cual, ya que "fecha" YA representa esa
 * medianoche. Se usan setters UTC (no locales) para que el resultado sea
 * determinista sin importar la zona horaria de la maquina que ejecuta el
 * codigo o los tests.
 */
function combineFechaHora(fecha: number, hora: string | null): Date {
  if (!hora) {
    return new Date(fecha)
  }

  const [horas, minutos, segundos] = hora.split(':').map(Number)
  const instante = new Date(fecha)
  instante.setUTCHours(horas, minutos, segundos, 0)
  return instante
}

/**
 * Normaliza un feature crudo a un Sismo valido, o devuelve null si el
 * registro es invalido y debe descartarse.
 *
 * Se descartan registros con fecha, lat, lon o magnitud en null (registros
 * sucios reales de la API). Ademas se valida objectid, prof y ref porque
 * el tipo Sismo los exige no-nulos: sin esta validacion no se podria
 * construir un Sismo type-safe con esos campos.
 */
export function normalizeSismo(raw: RawIgpFeature): Sismo | null {
  if (
    raw.objectid === null ||
    raw.fecha === null ||
    raw.lat === null ||
    raw.lon === null ||
    raw.prof === null ||
    raw.magnitud === null ||
    raw.ref === null
  ) {
    return null
  }

  return {
    id: raw.objectid,
    instante: combineFechaHora(raw.fecha, raw.hora),
    lat: raw.lat,
    lon: raw.lon,
    profundidadKm: raw.prof,
    magnitud: raw.magnitud,
    referencia: raw.ref,
    intensidad: raw.int_,
  }
}

/**
 * Normaliza una lista de features crudos: descarta invalidos y ordena por
 * instante descendente (el mas reciente primero). Ordenar solo por "fecha"
 * NO alcanza porque ese campo solo tiene granularidad de dia; por eso se
 * ordena por el instante ya combinado con "hora".
 */
export function normalizeSismos(raws: RawIgpFeature[]): Sismo[] {
  const sismos: Sismo[] = []
  for (const raw of raws) {
    const sismo = normalizeSismo(raw)
    if (sismo !== null) {
      sismos.push(sismo)
    }
  }

  return sismos.sort((a, b) => b.instante.getTime() - a.instante.getTime())
}
