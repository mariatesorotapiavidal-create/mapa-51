// Cliente de la API del IGP (servicio ArcGIS "SismosReportados").
import { normalizeSismos } from './normalize'
import type { RawIgpFeature, Sismo } from './types'

const IGP_ENDPOINT =
  'https://ide.igp.gob.pe/arcgis/rest/services/monitoreocensis/SismosReportados/MapServer/0/query'

// Campos requeridos para normalizar (ver types.ts / normalize.ts).
const OUT_FIELDS = [
  'objectid',
  'fecha',
  'hora',
  'lat',
  'lon',
  'prof',
  'magnitud',
  'ref',
  'int_',
  'departamento',
].join(',')

// GOTCHA 1 — por que NO se filtra por "departamento" (medido en vivo el
// 2026-07-27 sobre los 505 registros de la capa):
// El campo SI esta poblado (solo 2 null en 505), pero el LIKE de ArcGIS no
// pliega acentos NI mayusculas, y el valor guardado es "JUNÍN" (mayusculas y
// con tilde). Conteos reales de `departamento LIKE '%...%'`:
//     JUNÍN -> 23    Junín -> 0    junín -> 0    JUNIN -> 0    Junin -> 0
// O sea que solo coincide la grafia exacta. Ademas el campo mezcla valores que
// no son departamentos ("OCEANO" en 177 filas, "ECUADOR", "CHILE") y una fila
// trae una referencia completa en vez del departamento.
// Y aun escribiendo "JUNÍN" exacto no serviria: esos 23 registros son de TODO
// el departamento, no de la zona de interes. Por eso se filtra por "ref", que
// contiene el lugar de referencia del epicentro y acota a Chupaca.
//
// POR QUE UPPER() Y NO UN LIKE DIRECTO:
// `ref LIKE '%Chupaca%'` funcionaba, pero dependia de que el IGP siguiera
// escribiendo esa capitalizacion exacta. Si algun dia cargaba "CHUPACA", la
// consulta devolvia CERO filas con HTTP 200 y sin error: la app se quedaba
// vacia en silencio, el peor modo de fallo que hay. `UPPER()` normaliza el dato
// antes de comparar y elimina esa dependencia. Medido en vivo (2026-07-27):
//     ref LIKE '%Chupaca%' -> 12        UPPER(ref) LIKE '%CHUPACA%' -> 12
// Mismo resultado, sin la fragilidad.
//
// OJO 1 — UPPER() NO resuelve las TILDES, solo la capitalizacion. Medido:
//     UPPER(departamento) LIKE '%JUNÍN%' -> 23    LIKE '%JUNIN%' -> 0
// O sea que si alguna vez se filtra por un nombre con tilde ("JUNÍN",
// "HUACRAPUQUIO"), hay que escribir la tilde igual. Con "CHUPACA" da lo mismo
// porque no lleva, pero que nadie asuma que UPPER es normalizacion general.
//
// OJO 2 — UPPER() aplica al DATO, no al patron. Medido:
//     UPPER(ref) LIKE '%chupaca%' -> 0
// El patron va SIEMPRE en mayusculas. Hay un test que lo fija.
export const WHERE_CLAUSE = "UPPER(ref) LIKE '%CHUPACA%'"

// Techo explicito de registros por consulta. Sin este parametro ArcGIS aplica
// su maxRecordCount interno (que puede cambiar sin aviso) y trunca en silencio.
const RESULT_RECORD_COUNT = 1000

// El IGP es un servicio publico y se satura justo cuando mas se lo consulta:
// despues de un sismo. Sin timeout la promesa nunca resuelve y la UI queda
// clavada en "Cargando..." para siempre.
const TIMEOUT_MS_DEFAULT = 10_000

/**
 * Que fallo, en terminos que el consumidor puede decidir sin leer texto.
 *
 * Este modulo expone el QUE paso; traducirlo a un mensaje para una persona es
 * responsabilidad de la capa de UI. Clasificar por regex sobre el `message`
 * seria acoplamiento fragil: basta corregir una tilde aca para que el
 * clasificador de alla deje de coincidir, en silencio y sin test que lo note.
 */
export type CodigoErrorIgp =
  /** No se pudo contactar al servidor (sin red, DNS caido, CORS duro). */
  | 'sin-conexion'
  /** El servidor acepto la conexion pero no respondio dentro del timeout. */
  | 'tiempo-agotado'
  /** El servidor respondio con un status HTTP no exitoso. */
  | 'servicio-no-disponible'
  /** HTTP 200 con cuerpo {"error": {...}}: fallo de negocio de ArcGIS. */
  | 'error-api'
  /** La respuesta llego pero no tiene la forma esperada (o no es JSON). */
  | 'respuesta-invalida'
  /**
   * El consumidor aborto la consulta via `signal`. NO es un fallo: pasa en el
   * desmontaje normal de un componente. La UI no deberia mostrarlo.
   */
  | 'cancelado'

/** Error del cliente del IGP, con el motivo tipado en `codigo`. */
export class ErrorIgp extends Error {
  readonly codigo: CodigoErrorIgp
  /** Status HTTP, solo presente cuando el codigo es servicio-no-disponible. */
  readonly status?: number

  constructor(
    codigo: CodigoErrorIgp,
    mensaje: string,
    opciones: { status?: number; cause?: unknown } = {},
  ) {
    super(mensaje, { cause: opciones.cause })
    this.name = 'ErrorIgp'
    this.codigo = codigo
    this.status = opciones.status
  }
}

/** Type guard: evita que el consumidor tenga que castear en su catch. */
export function esErrorIgp(motivo: unknown): motivo is ErrorIgp {
  return motivo instanceof ErrorIgp
}

/** Opciones de red de una consulta al IGP. */
export interface OpcionesConsulta {
  /** Milisegundos antes de abortar la consulta. Default: 10 000. */
  timeoutMs?: number
  /** Signal externo para que el consumidor pueda cancelar (ej. al desmontar). */
  signal?: AbortSignal
}

/** Resultado de una consulta, con la señal de truncamiento de ArcGIS. */
export interface ResultadoSismos {
  sismos: Sismo[]
  /**
   * true si ArcGIS devolvio `exceededTransferLimit`, o sea que hay MAS
   * registros de los que entrego y estos datos estan INCOMPLETOS. La UI
   * deberia advertirlo en vez de mostrarlos como si fueran el total.
   */
  truncado: boolean
}

function buildUrl(): string {
  const params = new URLSearchParams({
    where: WHERE_CLAUSE,
    outFields: OUT_FIELDS,
    // Unico orden que ofrece el servidor. Ojo: "fecha" solo tiene granularidad
    // de DIA, asi que dentro de un mismo dia el orden del servidor es
    // arbitrario; normalizeSismos reordena por el instante ya combinado con
    // "hora". Importa igual, porque si la respuesta se trunca este es el orden
    // que decide QUE registros se pierden.
    orderByFields: 'fecha DESC',
    returnGeometry: 'false',
    resultRecordCount: String(RESULT_RECORD_COUNT),
    f: 'json',
  })
  return `${IGP_ENDPOINT}?${params.toString()}`
}

function esObjeto(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === 'object' && valor !== null
}

function comoNumero(valor: unknown): number | null {
  return typeof valor === 'number' && Number.isFinite(valor) ? valor : null
}

function comoTexto(valor: unknown): string | null {
  return typeof valor === 'string' ? valor : null
}

/**
 * Extrae el mensaje de un cuerpo de error de ArcGIS, o null si el cuerpo no
 * es un error. ArcGIS REST reporta fallos de negocio (where invalido, capa
 * renombrada, servicio reiniciado) con HTTP 200 y {"error": {...}}, asi que
 * `response.ok` no alcanza para detectarlos.
 */
function mensajeDeErrorArcGis(cuerpo: Record<string, unknown>): string | null {
  const error = cuerpo.error
  if (!esObjeto(error)) {
    return null
  }

  const mensaje =
    typeof error.message === 'string' && error.message.length > 0
      ? error.message
      : 'la API reporto un error sin mensaje'
  const codigo = typeof error.code === 'number' ? ` (codigo ${error.code})` : ''
  const detalles = Array.isArray(error.details)
    ? error.details.filter((detalle): detalle is string => typeof detalle === 'string')
    : []
  const sufijo = detalles.length > 0 ? `: ${detalles.join('; ')}` : ''

  return `${mensaje}${codigo}${sufijo}`
}

/**
 * Convierte los `attributes` crudos a RawIgpFeature validando campo por campo.
 * Un campo ausente o de tipo inesperado se degrada a null, que es lo que
 * normalize.ts ya sabe descartar. Sin esto un `as` prometeria una forma que
 * nadie verifico y un campo faltante viajaria como undefined hasta la UI.
 */
function aRawIgpFeature(attributes: Record<string, unknown>): RawIgpFeature {
  return {
    objectid: comoNumero(attributes.objectid),
    fecha: comoNumero(attributes.fecha),
    hora: comoTexto(attributes.hora),
    lat: comoNumero(attributes.lat),
    lon: comoNumero(attributes.lon),
    prof: comoNumero(attributes.prof),
    magnitud: comoNumero(attributes.magnitud),
    ref: comoTexto(attributes.ref),
    int_: comoTexto(attributes.int_),
    departamento: comoTexto(attributes.departamento),
  }
}

/**
 * Valida la forma de la respuesta y devuelve los features crudos. Lanza si el
 * cuerpo es un error de ArcGIS o si no tiene la forma esperada, de modo que el
 * usuario nunca lea un TypeError interno como mensaje de error.
 */
function extraerFeatures(cuerpo: unknown): RawIgpFeature[] {
  if (!esObjeto(cuerpo)) {
    throw new ErrorIgp(
      'respuesta-invalida',
      'fetchSismos: la respuesta del IGP no es un objeto JSON valido',
    )
  }

  const mensajeError = mensajeDeErrorArcGis(cuerpo)
  if (mensajeError !== null) {
    throw new ErrorIgp(
      'error-api',
      `fetchSismos: la API del IGP respondio con error: ${mensajeError}`,
    )
  }

  if (!Array.isArray(cuerpo.features)) {
    throw new ErrorIgp(
      'respuesta-invalida',
      'fetchSismos: la respuesta del IGP no trae "features" como array',
    )
  }

  const crudos: RawIgpFeature[] = []
  for (const feature of cuerpo.features) {
    // Un feature sin "attributes" utilizable se ignora: es un registro roto
    // suelto, no una razon para tumbar toda la consulta.
    if (esObjeto(feature) && esObjeto(feature.attributes)) {
      crudos.push(aRawIgpFeature(feature.attributes))
    }
  }

  return crudos
}

/**
 * Ejecuta la peticion HTTP con timeout y cancelacion, y devuelve el cuerpo
 * ya parseado como JSON (todavia sin validar su forma).
 */
async function pedirCuerpo(opciones: OpcionesConsulta): Promise<unknown> {
  const { timeoutMs = TIMEOUT_MS_DEFAULT, signal } = opciones

  if (signal?.aborted) {
    throw new ErrorIgp('cancelado', 'fetchSismos: consulta cancelada por el consumidor')
  }

  // Controlador propio en vez de reenviar el signal externo: permite abortar
  // por timeout sin tocar el signal del consumidor, y distinguir despues cual
  // de las dos causas disparo el aborto.
  const controlador = new AbortController()
  let vencioPorTimeout = false

  const temporizador = setTimeout(() => {
    vencioPorTimeout = true
    controlador.abort()
  }, timeoutMs)

  const alAbortarExterno = () => controlador.abort()
  signal?.addEventListener('abort', alAbortarExterno)

  try {
    const response = await fetch(buildUrl(), { signal: controlador.signal })

    if (!response.ok) {
      throw new ErrorIgp(
        'servicio-no-disponible',
        `fetchSismos: la API del IGP respondio con status ${response.status}`,
        { status: response.status },
      )
    }

    try {
      return await response.json()
    } catch (motivo) {
      // Un cuerpo que no parsea es respuesta invalida, NO un fallo de red: el
      // servidor si respondio. Distinguirlo importa porque "revisa tu conexion"
      // seria un consejo inutil aca.
      throw new ErrorIgp(
        'respuesta-invalida',
        'fetchSismos: la respuesta del IGP no es JSON valido',
        { cause: motivo },
      )
    }
  } catch (motivo) {
    // El orden importa: el aborto llega como AbortError generico, y solo estas
    // banderas dicen QUIEN lo disparo.
    if (vencioPorTimeout) {
      throw new ErrorIgp(
        'tiempo-agotado',
        `fetchSismos: la API del IGP no respondio en ${timeoutMs} ms (timeout)`,
        { cause: motivo },
      )
    }
    if (signal?.aborted) {
      throw new ErrorIgp('cancelado', 'fetchSismos: consulta cancelada por el consumidor', {
        cause: motivo,
      })
    }
    // Ya viene clasificado (status no-ok, JSON invalido): no lo re-etiquetes.
    if (esErrorIgp(motivo)) {
      throw motivo
    }
    // Solo queda el rechazo propio de fetch, que es fallo de red.
    const detalle = motivo instanceof Error ? motivo.message : String(motivo)
    throw new ErrorIgp(
      'sin-conexion',
      `fetchSismos: no se pudo contactar a la API del IGP: ${detalle}`,
      { cause: motivo },
    )
  } finally {
    clearTimeout(temporizador)
    signal?.removeEventListener('abort', alAbortarExterno)
  }
}

/**
 * Consulta el endpoint de sismos reportados del IGP filtrando por la zona de
 * Chupaca (via "ref", nunca via "departamento") y devuelve los Sismo[]
 * normalizados junto con la señal de truncamiento de ArcGIS.
 *
 * Ante un fallo lanza SIEMPRE un `ErrorIgp`, cuyo campo `codigo` dice que paso
 * (ver CodigoErrorIgp). Clasifica por ese codigo, no por el texto del mensaje.
 * Ojo con `codigo === 'cancelado'`: no es un fallo, es el consumidor abortando,
 * y no deberia mostrarse en pantalla.
 */
export async function fetchResultadoSismos(
  opciones: OpcionesConsulta = {},
): Promise<ResultadoSismos> {
  const cuerpo = await pedirCuerpo(opciones)
  const rawFeatures = extraerFeatures(cuerpo)

  // Solo `true` cuenta como truncamiento: ausente o false significa completo.
  const truncado = esObjeto(cuerpo) && cuerpo.exceededTransferLimit === true

  return { sismos: normalizeSismos(rawFeatures), truncado }
}

/**
 * Variante que devuelve solo los Sismo[], para consumidores que no necesitan
 * la señal de truncamiento.
 *
 * OJO: descarta `truncado`, o sea que no puede distinguir "estos son todos los
 * sismos" de "estos son los primeros N de una lista mas larga". Quien deba
 * advertirle eso al usuario tiene que usar fetchResultadoSismos.
 */
export async function fetchSismos(opciones: OpcionesConsulta = {}): Promise<Sismo[]> {
  const { sismos } = await fetchResultadoSismos(opciones)
  return sismos
}
