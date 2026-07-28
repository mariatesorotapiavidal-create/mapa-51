// Logica pura de la capa de PROTOTIPO de reportes con foto.
//
// Vive junto a los datos de muestra y no dentro de Mapa.logica.ts a proposito:
// esta carpeta es desechable entera. Cuando lleguen los reportes reales se
// borra src/muestra/ completo y en el resto del proyecto solo quedan las pocas
// lineas de Mapa.tsx que la enchufan.
//
// Mismo criterio de separacion que Mapa.logica.ts: nada de esto necesita WebGL
// ni montar un componente para probarse.
import { TEXTO_MARCA_AGUA } from './reportes.muestra'
import type { ReporteMuestra } from './reportes.muestra'

// ---------------------------------------------------------------------------
// EL INTERRUPTOR
//
// Es lo mas importante de este modulo. Todo lo demas dibuja puntos; esto es lo
// que decide que unos datos INVENTADOS sobre un desastre con 5 fallecidos no
// terminen publicados como si fueran reportes de vecinos.
//
// Por eso la decision es una funcion PURA sobre el entorno, y no un
// `if (import.meta.env.DEV)` desperdigado por los componentes:
//   - se prueba sin construir un mapa y sin depender de en que modo corre el
//     test (que es justamente DEV, o sea el caso peligroso);
//   - hay UN solo lugar donde mirar para saber cuando se enciende.
// ---------------------------------------------------------------------------

/**
 * Lo que se lee del entorno de Vite. Se declara minimo para poder pasarle un
 * objeto de prueba: `import.meta.env` es asignable a esto.
 */
export interface EntornoMuestra {
  /** `true` con `vite dev`, `false` en cualquier build de produccion. */
  readonly DEV?: boolean
  /** Override explicito. Solo el texto exacto 'true' enciende la capa. */
  readonly VITE_REPORTES_MUESTRA?: string
}

/** Unico valor que enciende la capa a mano. Comparacion exacta, sin trim ni case. */
const VALOR_ENCENDIDO = 'true'

/**
 * Decide si la capa de reportes de muestra se monta.
 *
 * Reglas, en orden:
 *
 *   1. Si `VITE_REPORTES_MUESTRA` esta definida, MANDA ella: vale exactamente
 *      'true' o esta apagada. Sirve para las dos direcciones: encender el
 *      prototipo en un despliegue para mostrarselo al dueño, y apagarlo en
 *      desarrollo cuando estorba.
 *   2. Si no esta definida, se enciende SOLO en desarrollo (`DEV`).
 *
 * Por que la comparacion es exacta y no `!== 'false'` ni un truthy: la unica
 * forma de encender esto tiene que ser escribirlo a proposito. Un '1', un 'si'
 * o un espacio de mas apagan. Ante la duda, apagado; el default seguro es el
 * que protege, porque el modo peligroso es el que publica datos inventados.
 *
 * Devuelve `false` tambien cuando `DEV` no viene: un build de produccion sin
 * ninguna variable configurada es el caso mas comun, y decide por lo seguro.
 */
export function capaMuestraActiva(entorno: EntornoMuestra = import.meta.env): boolean {
  const explicito = entorno.VITE_REPORTES_MUESTRA
  if (explicito !== undefined) return explicito === VALOR_ENCENDIDO

  return entorno.DEV === true
}

// LIMITACION CONOCIDA, dicha en voz alta para que nadie se confie de mas:
//
// Este interruptor apaga lo que se DIBUJA, no lo que se EMPAQUETA. Como la
// decision es una llamada a funcion en tiempo de ejecucion, el bundler no puede
// probar que devuelve false y conserva `REPORTES_MUESTRA` y los 8 SVG dentro
// del JS de produccion (~12 KB). No se pintan, no se pueden ver en la pagina y
// ningun test los deja pasar a una capa, pero quien abra el bundle los va a
// encontrar ahi. Escrito con todas las letras: NO es una garantia de ausencia,
// es una garantia de que no se muestran.
//
// Se puede cerrar de dos formas, y las dos son decisiones del dueño:
//   - Reemplazar la llamada por `import.meta.env.DEV &&` literal, que Vite
//     sustituye por `false` en el build y permite eliminar el codigo muerto.
//     Cuesta la prop inyectable, y con ella la mitad de los tests de esta capa.
//   - Cargar src/muestra/ con `import()` dinamico dentro del `if`, que lo saca
//     a un chunk aparte que produccion jamas pide. Vuelve asincrono el montaje.
//
// Mientras esto sea una maqueta no vale ninguno de los dos precios. Cuando la
// maqueta se borre, el problema se va con ella: la garantia definitiva es
// borrar la carpeta, no configurar mejor el interruptor.

/**
 * Banner permanente que acompaña a la capa.
 *
 * Va SIEMPRE que la capa este montada, y por eso los dos cuelgan del mismo
 * booleano dentro del mismo componente (ver Mapa.tsx): que exista un punto con
 * foto sin este aviso arriba no debe ser un estado alcanzable.
 */
export const AVISO_MODO_PROTOTIPO =
  'Modo prototipo: los puntos con foto son datos ficticios de demostración, no son reportes reales de vecinos.'

/** Etiqueta corta para la leyenda y el distintivo del popup. */
export const ETIQUETA_MUESTRA = 'Reporte de muestra (ficticio)'

export const ID_FUENTE_REPORTES_MUESTRA = 'reportes-muestra'
export const ID_CAPA_REPORTES_MUESTRA = 'reportes-muestra-puntos'

// Paleta: un cian oscuro, deliberadamente FUERA de la familia cromatica de los
// datos reales. Los sismos son ambar (#b45309), los epicentros granate y gris,
// los distritos pizarra. Que el color de lo ficticio no se parezca a ninguno es
// parte de la barrera.
//
// La otra mitad de la distincion es el ACABADO, que es lo que aguanta en escala
// de grises: este marcador es el unico OPACO y con borde blanco solido. Los
// sismos son translucidos (opacity 0.4) y los epicentros son anillos sin
// relleno. Un sprite con otra forma seria mas fuerte todavia, pero obligaria a
// registrar imagenes en el mapa; para una maqueta no lo vale.
export const COLOR_MUESTRA_RELLENO = '#0e7490'
export const COLOR_MUESTRA_BORDE = '#f8fafc'

// ---------------------------------------------------------------------------
// GeoJSON
// ---------------------------------------------------------------------------

/** Lo que viaja en las properties de la capa, y de ahi al popup. */
export interface PropiedadesReporteMuestra {
  /** La marca de ficticio viaja CON el dato hasta el ultimo eslabon. */
  ficticio: true
  id: string
  descripcion: string
  /** Fecha ISO cruda. No se pinta: esta para depurar y para ordenar. */
  fecha: string
  /** Fecha ya formateada como DD/MM/AAAA: es la unica que se muestra. */
  fechaLegible: string
  foto: string
}

export interface FeatureReporteMuestra {
  type: 'Feature'
  geometry: { type: 'Point'; coordinates: [number, number] }
  properties: PropiedadesReporteMuestra
}

export interface ColeccionReportesMuestra {
  type: 'FeatureCollection'
  features: FeatureReporteMuestra[]
}

/**
 * Formatea "AAAA-MM-DD" como "DD/MM/AAAA" operando sobre el TEXTO.
 *
 * No pasa por Date, por el mismo motivo que formatearFechaIso en App.logica.ts:
 * `new Date('2026-07-20')` es medianoche UTC y al oeste de Greenwich -Peru
 * incluido- se leeria como el dia anterior.
 */
function formatearFecha(iso: string): string {
  const [anio, mes, dia] = iso.split('-')
  return `${dia}/${mes}/${anio}`
}

/** Convierte los reportes de muestra en la coleccion que come la capa. */
export function reportesMuestraAGeoJson(
  reportes: readonly ReporteMuestra[],
): ColeccionReportesMuestra {
  return {
    type: 'FeatureCollection',
    features: reportes.map((reporte) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [reporte.lon, reporte.lat] },
      properties: {
        ficticio: true,
        id: reporte.id,
        descripcion: reporte.descripcion,
        fecha: reporte.fecha,
        fechaLegible: formatearFecha(reporte.fecha),
        foto: reporte.foto,
      },
    })),
  }
}

// ---------------------------------------------------------------------------
// Popup
// ---------------------------------------------------------------------------

/**
 * Arma el popup de un reporte de muestra como DOM real, no como string HTML.
 *
 * Se usa createElement + textContent y NUNCA innerHTML. Hoy los textos son
 * nuestros y no hay riesgo, pero este popup es el molde del popup real, que va
 * a recibir descripciones escritas por terceros: si nace con innerHTML, nace
 * con un XSS almacenado. Mismo criterio que crearContenidoPopup para la
 * referencia que devuelve la API del IGP.
 *
 * El distintivo de "MUESTRA FICTICIA" va PRIMERO, antes de la imagen: quien
 * abre el popup lee que es ficticio antes de mirar la foto, no despues.
 */
export function crearContenidoPopupMuestra(
  propiedades: PropiedadesReporteMuestra,
): HTMLElement {
  const contenedor = document.createElement('div')
  contenedor.className = 'popup-muestra'

  const distintivo = document.createElement('p')
  distintivo.className = 'popup-muestra__distintivo'
  distintivo.textContent = TEXTO_MARCA_AGUA
  contenedor.append(distintivo)

  const imagen = document.createElement('img')
  imagen.className = 'popup-muestra__foto'
  imagen.src = propiedades.foto
  imagen.width = 240
  imagen.height = 150
  imagen.loading = 'lazy'
  imagen.decoding = 'async'
  // El alt tambien lo aclara: quien navega con lector de pantalla no ve el
  // texto que esta dibujado DENTRO del SVG.
  imagen.alt = `Imagen ficticia de demostración: ${propiedades.descripcion}. No es una foto real.`
  contenedor.append(imagen)

  const descripcion = document.createElement('p')
  descripcion.className = 'popup-muestra__descripcion'
  descripcion.textContent = propiedades.descripcion
  contenedor.append(descripcion)

  const fecha = document.createElement('p')
  fecha.className = 'popup-muestra__fecha'
  // Solo la legible: la ISO cruda al lado de un dato inventado se lee como si
  // viniera de un sistema que lo registro.
  fecha.textContent = propiedades.fechaLegible
  contenedor.append(fecha)

  const aclaracion = document.createElement('p')
  aclaracion.className = 'popup-muestra__aclaracion'
  aclaracion.textContent = 'Reporte inventado para probar el diseño de esta capa.'
  contenedor.append(aclaracion)

  return contenedor
}
