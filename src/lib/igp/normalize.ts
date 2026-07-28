// Funciones puras para normalizar features crudos del IGP en Sismo[] limpios.
import type { RawIgpFeature, Sismo } from './types'

/**
 * Combina "fecha" (epoch ms, granularidad de dia) con "hora" ("HH:MM:SS")
 * para producir el instante del evento.
 *
 * CONVENCION: los campos UTC del Date resultante representan el reloj de
 * pared PERUANO, no un instante absoluto en UTC. Es la convencion que ya
 * asume la UI, que formatea con getUTC* (ver formatearInstante en
 * components/Mapa.tsx). Por eso todo se manipula con setters UTC: el
 * resultado es identico en cualquier maquina, sin importar su zona horaria.
 *
 * GOTCHA (verificado en vivo): "fecha" NO llega a medianoche UTC sino a
 * medianoche de Peru (UTC-5), o sea a las 05:00:00Z. Ejemplo real:
 * fecha=1785128400000 es 2026-07-27T05:00:00Z y representa el dia 27/07.
 * Por eso `new Date(fecha)` a secas NO da medianoche: da las 05:00, y la UI
 * terminaba mostrando "05:00:00" en registros que jamas reportaron hora.
 *
 * Decision: cuando "hora" viene null o vacia se normaliza explicitamente a
 * medianoche del dia peruano (00:00:00), que es lo unico honesto cuando el
 * IGP no reporto hora. Cuando "hora" viene poblada se escribe tal cual sobre
 * los campos UTC, que bajo la convencion de arriba es la hora peruana real.
 */
function combineFechaHora(fecha: number, hora: string | null): Date {
  const instante = new Date(fecha)

  if (!hora) {
    instante.setUTCHours(0, 0, 0, 0)
    return instante
  }

  const [horas, minutos, segundos] = hora.split(':').map(Number)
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
