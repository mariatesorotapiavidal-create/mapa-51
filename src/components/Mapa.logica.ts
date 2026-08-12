// Logica pura del mapa: constantes, geometria, formato y traduccion de errores.
//
// Vive fuera de Mapa.tsx a proposito. Un modulo que exporta el componente Y
// ademas funciones sueltas rompe el Fast Refresh de React
// (react/only-export-components): al tocar cualquiera de esas funciones, Vite
// recarga el modulo entero y se pierde el estado. Aca ademas todo es
// testeable sin montar el componente ni simular WebGL.
import type { MapLibreMap } from 'maplibre-gl'
import type { DistritosFeatureCollection, FeatureDistrito } from '../data/distritos'
import { SISMO_PRINCIPAL, SISMO_PRINCIPAL_PRELIMINAR } from '../data/evento'
import type { Sismo } from '../lib/igp/types'

/**
 * El tipo de estilo que acepta MapLibre. Se deriva de la propia firma de
 * `setStyle` en vez de importar `StyleSpecification`: ese tipo vive en
 * @maplibre/maplibre-gl-style-spec, que es una dependencia TRANSITIVA y con
 * pnpm no esta en el node_modules de este paquete.
 */
type EspecificacionEstilo = Exclude<Parameters<MapLibreMap['setStyle']>[0], string | null>

// ---------------------------------------------------------------------------
// MAPA BASE — OpenFreeMap, estilo "positron"
//
// Fuente: https://tiles.openfreemap.org/styles/positron
// Verificado en vivo antes de fijarlo (2026-07-27, con curl):
//   - style.json                                   -> HTTP 200
//   - TileJSON https://tiles.openfreemap.org/planet -> HTTP 200, maxzoom 14
//   - tile real sobre Chupaca (z10/x297/y546.pbf)  -> HTTP 200, 24 KB
//   - sprites y glyphs                             -> HTTP 200
//
// Por que este y no otro:
//   - SIN API key, sin registro, sin cookies (requisito duro del proyecto).
//   - NO son los tiles crudos de tile.openstreetmap.org, cuya politica de uso
//     justo prohibe explicitamente aplicaciones de trafico alto. OpenFreeMap
//     sirve tiles VECTORIALES propios generados con OpenMapTiles.
//   - Los demotiles oficiales de MapLibre (demotiles.maplibre.org) tambien
//     responden 200 y no piden key, pero solo llevan fronteras de paises hasta
//     zoom ~5: a zoom 10, que es donde se ven los 7 distritos, se veria un
//     lienzo vacio. Por eso quedaron descartados.
//
// Licencia y atribucion:
//   - Datos: OpenStreetMap, licencia ODbL -> la atribucion es OBLIGATORIA por
//     licencia. Va en ATRIBUCION, montada via `attributionControl` del mapa.
//   - Software/estilos de OpenFreeMap: MIT.
//
// Limitaciones asumidas (los TOS de OpenFreeMap son explicitos):
//   - Servicio "as-is", sin garantia de disponibilidad ni SLA; puede
//     discontinuarse sin aviso. Ver ESTILO_RESPALDO: si no llega, el mapa base
//     queda vacio pero los distritos y los sismos SI se siguen dibujando.
//   - maxzoom de los tiles = 14; mas alla MapLibre sobreescala.
//   - No hay CDN contratado por nosotros: la latencia depende de su instancia.
// ---------------------------------------------------------------------------
export const ESTILO_MAPA_URL = 'https://tiles.openfreemap.org/styles/positron'

/** Fondo del estilo de respaldo: gris papel, nada de alarma cromatica. */
const COLOR_FONDO_RESPALDO = '#eceef1'

/**
 * Estilo de respaldo, 100% local: cero peticiones de red, cero sprites, cero
 * glyphs. Es solo un fondo liso sobre el que SI se pueden montar las capas de
 * datos.
 *
 * POR QUE EXISTE: si OpenFreeMap no contesta, el estilo remoto nunca se parsea
 * y no hay donde montar las capas. Este estilo se parsea al instante y emite
 * su 'style.load', que es lo que dispara el montaje de los datos. En una
 * pagina sobre un desastre con fallecidos, las calles del fondo son lo
 * prescindible; los datos no.
 *
 * OJO: `setStyle` DESTRUYE todas las fuentes y capas del estilo anterior. Por
 * eso el montaje de datos es idempotente y se re-ejecuta en cada 'style.load'
 * (ver Mapa.tsx); no alcanza con montarlas una sola vez.
 */
export const ESTILO_RESPALDO: EspecificacionEstilo = {
  version: 8,
  sources: {},
  layers: [
    {
      id: 'fondo-respaldo',
      type: 'background',
      paint: { 'background-color': COLOR_FONDO_RESPALDO },
    },
  ],
}

/**
 * Cuanto se espera al estilo remoto antes de pasar al respaldo.
 *
 * QUE MIDE, QUE ES LO QUE IMPORTA: el plazo corre contra 'style.load', o sea
 * contra "llego y se parseo el style.json" (~30 KB). NO contra 'load', que
 * espera ademas a que bajen TODOS los tiles, sprites y glyphs del viewport y a
 * que haya un primer render completo. Medir contra 'load' era el bug: con
 * OpenFreeMap perfectamente sano el plazo se cumplia igual, porque bajar
 * decenas de tiles vectoriales tarda mas que eso, y encima 'load' no vuelve a
 * emitirse si un solo recurso queda colgado.
 *
 * Contra el style.json solo, 8 s es MUY generoso: da de sobra incluso en el 3G
 * malo de una zona en emergencia. Pasado ese punto se asume que no viene: es
 * preferible perder las calles que perder los datos.
 *
 * EL CAMBIO ES DE IDA, a proposito. `setStyle` aborta la peticion del estilo
 * remoto (Style#_remove cancela `_loadStyleRequest`), asi que no hay ninguna
 * carga en vuelo que pueda "llegar tarde": recuperarse exigiria volver a
 * pedirlo. Y volver al estilo remoto significaria otro setStyle, que destruye
 * de nuevo las fuentes y capas de datos para re-montarlas: un parpadeo de los
 * datos del sismo a cambio de recuperar las calles del fondo. No vale la pena.
 */
export const MS_ESPERA_MAPA_BASE = 8000

/**
 * Aviso cuando se activo el respaldo pero los datos TODAVIA no estan montados.
 *
 * Existe para no mentir: el mensaje de 'mapa-base' promete que los distritos,
 * el epicentro y los sismos se siguen viendo, y esa promesa solo es cierta una
 * vez que las capas estan puestas. Mientras no lo esten, se dice la verdad.
 */
export const AVISO_MAPA_BASE_SIN_DATOS =
  'No se pudo cargar el mapa base y todavía no se pueden dibujar los distritos, el epicentro ni los sismos. Vuelve a cargar la página.'

/** Atribucion obligatoria (ODbL de OSM) + credito de fuentes de datos. */
export const ATRIBUCION = [
  '<a href="https://openfreemap.org" target="_blank" rel="noreferrer">OpenFreeMap</a>',
  '<a href="https://www.openmaptiles.org/" target="_blank" rel="noreferrer">&copy; OpenMapTiles</a>',
  'Datos de <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> (ODbL)',
  'Sismos: <a href="https://www.gob.pe/igp" target="_blank" rel="noreferrer">IGP</a>',
].join(' &middot; ')

/**
 * Epicentro del sismo principal, solucion REVISADA (informe tecnico del IGP).
 * Se deriva de SISMO_PRINCIPAL en vez de repetir los numeros: hay una sola
 * fuente de verdad para las coordenadas, y cuando el informe publico las suyas
 * el mapa se movio solo.
 */
export const EPICENTRO = {
  lat: SISMO_PRINCIPAL.latitud,
  lon: SISMO_PRINCIPAL.longitud,
} as const

/**
 * Epicentro segun la solucion PRELIMINAR de la API, a ~7 km del revisado.
 *
 * POR QUE SE DIBUJA Y NO SE OCULTA: la API del IGP devuelve el evento principal
 * con su solucion preliminar, asi que su circulo YA aparece en ese punto, a 7 km
 * del anillo revisado. A zoom de distrito los dos se ven separados. Ocultar el
 * marcador preliminar no oculta la discrepancia: la deja sin explicar, y quien
 * venga de leer la prensa -que replico la preliminar- va a pensar que el mapa
 * esta mal. La cabecera ya cuenta la historia de las dos soluciones; el mapa
 * tiene que decir lo mismo que el texto.
 */
export const EPICENTRO_PRELIMINAR = {
  lat: SISMO_PRINCIPAL_PRELIMINAR.latitud,
  lon: SISMO_PRINCIPAL_PRELIMINAR.longitud,
} as const

/** Zoom de respaldo: solo se usa si MapLibre no puede aplicar `bounds`. */
export const ZOOM_INICIAL = 10

export const ID_FUENTE_SISMOS = 'sismos'
export const ID_CAPA_REPLICAS = 'sismos-circulos'
export const ID_FUENTE_EPICENTRO = 'epicentro'
export const ID_CAPA_EPICENTRO = 'epicentro-anillo'
export const ID_FUENTE_EPICENTRO_PRELIMINAR = 'epicentro-preliminar'
export const ID_CAPA_EPICENTRO_PRELIMINAR = 'epicentro-preliminar-anillo'
export const ID_FUENTE_DISTRITOS_POLIGONO = 'distritos-poligonos'
export const ID_FUENTE_DISTRITOS_PUNTO = 'distritos-puntos'

// Paleta sobria: es un mapa sobre un desastre con fallecidos, no un dashboard.
export const COLOR_EPICENTRO = '#7f1d1d'
/** Gris apagado: el preliminar es referencia historica, no el dato vigente. */
export const COLOR_EPICENTRO_PRELIMINAR = '#94a3b8'
export const COLOR_REPLICA_RELLENO = '#b45309'
export const COLOR_REPLICA_BORDE = '#78350f'
export const COLOR_DISTRITO_RELLENO = '#334155'
export const COLOR_DISTRITO_BORDE = '#1e293b'

/**
 * Aviso de lista incompleta de sismos.
 *
 * ArcGIS pagina EN SILENCIO: devuelve HTTP 200 con una lista recortada y solo
 * lo delata en `exceededTransferLimit`. Si no se dice, alguien cuenta los
 * circulos del mapa y saca una conclusion falsa sobre cuanta actividad hubo.
 */
export const AVISO_DATOS_TRUNCADOS =
  'El servicio del IGP entregó una lista incompleta de sismos: el mapa no los muestra todos. Vuelve a cargar la página en unos minutos.'

// ---------------------------------------------------------------------------
// Errores de MapLibre
//
// MapLibre reporta por su evento 'error' todo lo que se le rompe: el style.json
// que no llega, un tile roto, un sprite ausente, el contexto WebGL que no
// arranca. Sin engancharlo, todo eso se va a la consola y la persona se queda
// mirando un rectangulo gris sin saber por que. Y el texto crudo del error es
// para quien programa, no para quien busca su distrito: se traduce.
// ---------------------------------------------------------------------------

/** Familias de fallo del mapa que la interfaz distingue. */
export type TipoErrorMapa = 'webgl' | 'mapa-base' | 'recurso'

export const MENSAJES_ERROR_MAPA: Record<TipoErrorMapa, string> = {
  webgl:
    'Tu navegador no pudo dibujar el mapa. Prueba con otro navegador o actualiza el que estás usando.',
  'mapa-base':
    'No se pudo cargar el mapa base. Los distritos en emergencia, el epicentro y los sismos se siguen mostrando sobre un fondo vacío.',
  recurso:
    'Una parte del mapa base no se pudo cargar. Los datos del sismo no se ven afectados.',
}

/** Fallo de la tarjeta grafica o del contexto: recargar no lo arregla. */
const PATRON_WEBGL = /webgl|webgpu|\bgpu\b|context lost|graphics/i

/**
 * Clasifica un error de MapLibre. Pura y total: cualquier valor devuelve un
 * tipo valido, nunca lanza.
 *
 * `mapaBaseListo` es lo que separa "no hay mapa" de "falto un pedazo del
 * mapa": el mismo 404 significa cosas muy distintas antes y despues de que el
 * estilo haya cargado.
 */
export function clasificarErrorMapa(motivo: unknown, mapaBaseListo: boolean): TipoErrorMapa {
  const texto = motivo instanceof Error ? `${motivo.name}: ${motivo.message}` : ''

  if (PATRON_WEBGL.test(texto)) return 'webgl'
  return mapaBaseListo ? 'recurso' : 'mapa-base'
}

/** Mensaje mostrable para un error de MapLibre. */
export function mensajeDeErrorMapa(motivo: unknown, mapaBaseListo: boolean): string {
  return MENSAJES_ERROR_MAPA[clasificarErrorMapa(motivo, mapaBaseListo)]
}

// ---------------------------------------------------------------------------
// Radio segun magnitud
// ---------------------------------------------------------------------------
const MAGNITUD_BASE = 2
const RADIO_MINIMO = 5
const RADIO_MAXIMO = 26
const PIXELES_POR_GRADO_MAGNITUD = 4

/**
 * Radio en pixeles del circulo de un sismo.
 *
 * Escala lineal sobre la magnitud (no sobre la energia): la energia crece
 * ~10^1.5M, y usar eso haria que un M5.4 midiera cientos de veces un M3.4 y
 * tapara el mapa. Se acota arriba y abajo para que ningun circulo desaparezca
 * ni oculte los distritos. El calculo vive en JS -y no en una expresion de
 * MapLibre- justamente para poder testearlo; la capa consume `['get','radio']`.
 */
export function radioPorMagnitud(magnitud: number): number {
  const radio = RADIO_MINIMO + (magnitud - MAGNITUD_BASE) * PIXELES_POR_GRADO_MAGNITUD
  return Math.min(RADIO_MAXIMO, Math.max(RADIO_MINIMO, radio))
}

// ---------------------------------------------------------------------------
// Formato de fecha y hora
// ---------------------------------------------------------------------------
function dosDigitos(valor: number): string {
  return String(valor).padStart(2, '0')
}

/**
 * Formatea el instante de un sismo como "DD/MM/AAAA, HH:MM:SS".
 *
 * GOTCHA: normalize.ts construye el Date con setters UTC a partir de la HORA
 * LOCAL peruana que publica el IGP. Es decir, los componentes UTC del Date YA
 * son la hora local del evento. Convertirlo a America/Lima aqui restaria 5
 * horas y mostraria una hora falsa. Por eso se leen componentes UTC.
 * Tampoco se usa Intl: su salida varia entre entornos y haria fragil el test.
 */
export function formatearInstante(instante: Date): string {
  const fecha = `${dosDigitos(instante.getUTCDate())}/${dosDigitos(instante.getUTCMonth() + 1)}/${instante.getUTCFullYear()}`
  const hora = `${dosDigitos(instante.getUTCHours())}:${dosDigitos(instante.getUTCMinutes())}:${dosDigitos(instante.getUTCSeconds())}`
  return `${fecha}, ${hora}`
}

// ---------------------------------------------------------------------------
// GeoJSON de sismos
// ---------------------------------------------------------------------------
export interface PropiedadesSismo {
  id: number
  fechaHora: string
  magnitud: number
  profundidadKm: number
  referencia: string
  /** Radio en pixeles ya resuelto por radioPorMagnitud. */
  radio: number
}

export interface FeatureSismo {
  type: 'Feature'
  geometry: { type: 'Point'; coordinates: [number, number] }
  properties: PropiedadesSismo
}

export interface ColeccionSismos {
  type: 'FeatureCollection'
  features: FeatureSismo[]
}

/** Convierte los sismos normalizados del IGP en la coleccion que come la capa. */
export function sismosAGeoJson(sismos: Sismo[]): ColeccionSismos {
  return {
    type: 'FeatureCollection',
    features: sismos.map((sismo) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [sismo.lon, sismo.lat] },
      properties: {
        id: sismo.id,
        fechaHora: formatearInstante(sismo.instante),
        magnitud: sismo.magnitud,
        profundidadKm: sismo.profundidadKm,
        referencia: sismo.referencia,
        radio: radioPorMagnitud(sismo.magnitud),
      },
    })),
  }
}

// ---------------------------------------------------------------------------
// Filtro temporal de la secuencia
//
// La secuencia sismica tiene decenas de eventos repartidos en dias. Poder
// acotar el mapa a "las ultimas 24 h" o "los ultimos 7 dias" ayuda a leer que
// tan reciente es la actividad sin tener que contar circulos a ojo.
//
// El filtro se aplica ANTES de sismosAGeoJson: la capa recibe ya solo los
// sismos que le tocan, en vez de esconder features con una expresion de
// MapLibre. Asi la logica es JS puro y testeable, y el popup nunca puede abrir
// un sismo que no esta a la vista.
// ---------------------------------------------------------------------------

/** Los tres rangos que ofrece el filtro temporal. */
export type RangoTemporal = '24h' | '7d' | 'todo'

/** Milisegundos en una hora. */
const MS_POR_HORA = 3_600_000

export interface OpcionRango {
  valor: RangoTemporal
  /** Texto del control, en español y sin jerga. */
  etiqueta: string
  /**
   * Cuántas horas hacia atrás abarca el rango desde el instante de referencia.
   * `null` = sin límite: muestra toda la secuencia.
   */
  horas: number | null
}

/**
 * Opciones del filtro EN ORDEN, de la más restrictiva a "Todo". Es el orden en
 * que se pintan y en que las recorre el teclado: primero lo específico, al
 * final el escape que devuelve la secuencia completa.
 */
export const RANGOS_TEMPORALES: readonly OpcionRango[] = [
  { valor: '24h', etiqueta: 'Últimas 24 h', horas: 24 },
  { valor: '7d', etiqueta: 'Últimos 7 días', horas: 24 * 7 },
  { valor: 'todo', etiqueta: 'Todo', horas: null },
]

/**
 * Rango con el que arranca la página: TODO, el menos restrictivo.
 *
 * Se elige a propósito para que el primer render muestre la secuencia entera.
 * La referencia del filtro es el reloj real (ver filtrarSismosPorRango) y el
 * evento es de julio de 2026: arrancar en "24 h" pintaría un mapa vacío sin que
 * nadie haya tocado el control, y eso se lee como que el mapa está roto.
 */
export const RANGO_TEMPORAL_INICIAL: RangoTemporal = 'todo'

/**
 * Filtra los sismos al rango pedido, contando hacia atrás desde `referencia`
 * (por omisión, el ahora real del navegador).
 *
 * Pura y total: `'todo'` -o cualquier valor sin límite- devuelve la lista tal
 * cual, sin copiarla; nunca lanza. La `referencia` se inyecta para poder
 * probarla con un reloj fijo.
 *
 * OJO con el reloj: normalize.ts guarda la hora LOCAL peruana en los
 * componentes UTC del `instante` (ver formatearInstante). Para que la
 * comparación sea consistente, en las pruebas la `referencia` se construye con
 * la misma convención (`Date.UTC` de la hora peruana). En producción el desfase
 * de 5 h frente al `new Date()` real es despreciable: los rangos son de 24 h y
 * 7 días, y con datos de julio el filtro da vacío de todos modos.
 */
export function filtrarSismosPorRango(
  sismos: Sismo[],
  rango: RangoTemporal,
  referencia: Date = new Date(),
): Sismo[] {
  const opcion = RANGOS_TEMPORALES.find((candidata) => candidata.valor === rango)
  if (!opcion || opcion.horas === null) return sismos

  const finMs = referencia.getTime()
  const inicioMs = finMs - opcion.horas * MS_POR_HORA
  return sismos.filter((sismo) => {
    const ms = sismo.instante.getTime()
    return ms >= inicioMs && ms <= finMs
  })
}

/**
 * Frase para anunciar cuántos sismos quedan a la vista tras filtrar.
 *
 * Va en una región viva (`role="status"`): con un rango que da cero, un mapa
 * mudo se leería como un error. Decir "no hay sismos en las últimas 24 h"
 * explica el vacío en vez de dejarlo sin narrar, que es justo lo que un lector
 * de pantalla necesita. Se separa del componente para poder probar el texto.
 */
export function resumenFiltro(visibles: number, total: number, rango: RangoTemporal): string {
  if (rango === 'todo') {
    return `Se muestran los ${total} sismos de la secuencia.`
  }

  // La etiqueta va entre paréntesis y sin artículo cosido a mano: "últimas 24
  // h" es femenino y "últimos 7 días" masculino, así que cualquier "las/los"
  // fijo en la plantilla concordaría mal con uno de los dos.
  const opcion = RANGOS_TEMPORALES.find((candidata) => candidata.valor === rango)
  const etiqueta = (opcion?.etiqueta ?? '').toLowerCase()

  if (visibles === 0) {
    return `No hay sismos reportados en el rango seleccionado (${etiqueta}).`
  }
  return `Se muestran ${visibles} de ${total} sismos del rango seleccionado (${etiqueta}).`
}

// ---------------------------------------------------------------------------
// Distritos
// ---------------------------------------------------------------------------
export interface DistritosClasificados {
  poligonos: FeatureDistrito[]
  puntos: FeatureDistrito[]
  /** Distritos que no tienen geometria: se listan, NUNCA se inventan. */
  sinGeometria: FeatureDistrito[]
}

/**
 * Reparte los distritos segun lo que realmente se puede dibujar.
 *
 * Se decide mirando `feature.geometry`, NO `properties.disponible`.
 *
 * Motivo: distritos.ts entra al modulo con `as unknown as
 * DistritosFeatureCollection`, o sea que TypeScript NO verifica que el .json
 * tenga los campos que la interfaz promete. De hecho durante el desarrollo el
 * .json traia `disponibilidad`/`fuente` y la interfaz declaraba
 * `disponible`/`fuenteGeometria`: el booleano llegaba `undefined` y confiar en
 * el habria dejado los 7 distritos sin pintar. Hoy ambos ya estan alineados,
 * pero la geometria sigue siendo el unico dato que no puede mentir sobre si
 * hay algo que dibujar, y no depende de un cast sin verificar.
 */
export function clasificarDistritos(
  coleccion: DistritosFeatureCollection,
): DistritosClasificados {
  const poligonos: FeatureDistrito[] = []
  const puntos: FeatureDistrito[] = []
  const sinGeometria: FeatureDistrito[] = []

  for (const feature of coleccion.features) {
    const tipo = feature.geometry?.type
    if (tipo === 'Polygon' || tipo === 'MultiPolygon') {
      poligonos.push(feature)
    } else if (tipo === 'Point') {
      puntos.push(feature)
    } else {
      sinGeometria.push(feature)
    }
  }

  return { poligonos, puntos, sinGeometria }
}

/** Margen en grados para que los bordes de los distritos no queden pegados al canvas. */
const MARGEN_ENCUADRE_GRADOS = 0.015

/**
 * Rectangulo de encuadre inicial: el mas chico que contiene los 7 distritos y
 * que ademas tiene al epicentro EXACTAMENTE en su centro.
 *
 * Un `fitBounds` sobre el bbox crudo de los distritos descentraria el
 * epicentro. Al hacer el rectangulo simetrico respecto de el se cumplen las
 * dos condiciones a la vez, y ademas se cumplen en cualquier tamano de
 * viewport: MapLibre elige el zoom que haga entrar el rectangulo, asi que en
 * movil se aleja solo en vez de recortar distritos.
 */
export function boundsCentradosEnEpicentro(
  coleccion: DistritosFeatureCollection,
): [[number, number], [number, number]] {
  let deltaLon = 0
  let deltaLat = 0

  const visitar = (coordenadas: unknown): void => {
    if (!Array.isArray(coordenadas)) return
    if (typeof coordenadas[0] === 'number' && typeof coordenadas[1] === 'number') {
      deltaLon = Math.max(deltaLon, Math.abs(coordenadas[0] - EPICENTRO.lon))
      deltaLat = Math.max(deltaLat, Math.abs(coordenadas[1] - EPICENTRO.lat))
      return
    }
    for (const hijo of coordenadas as unknown[]) visitar(hijo)
  }

  for (const feature of coleccion.features) {
    if (feature.geometry) visitar(feature.geometry.coordinates)
  }

  const anchoLon = deltaLon + MARGEN_ENCUADRE_GRADOS
  const altoLat = deltaLat + MARGEN_ENCUADRE_GRADOS

  return [
    [EPICENTRO.lon - anchoLon, EPICENTRO.lat - altoLat],
    [EPICENTRO.lon + anchoLon, EPICENTRO.lat + altoLat],
  ]
}

// ---------------------------------------------------------------------------
// Popup
// ---------------------------------------------------------------------------
export type PropiedadesPopup = Pick<
  PropiedadesSismo,
  'fechaHora' | 'magnitud' | 'profundidadKm' | 'referencia'
>

function agregarFila(lista: HTMLDListElement, etiqueta: string, valor: string): void {
  const dt = document.createElement('dt')
  dt.textContent = etiqueta
  const dd = document.createElement('dd')
  dd.textContent = valor
  lista.append(dt, dd)
}

/**
 * Arma el contenido del popup como DOM real, no como string HTML.
 *
 * `referencia` viene de un tercero (la API del IGP); pasarla por setHTML seria
 * un XSS almacenado. Con createElement + textContent el texto NUNCA se
 * interpreta como marcado, sin necesidad de escapar a mano.
 */
export function crearContenidoPopup(propiedades: PropiedadesPopup): HTMLElement {
  const contenedor = document.createElement('div')
  contenedor.className = 'popup-sismo'

  const lista = document.createElement('dl')
  agregarFila(lista, 'Fecha y hora', propiedades.fechaHora)
  agregarFila(lista, 'Magnitud', `M ${propiedades.magnitud}`)
  agregarFila(lista, 'Profundidad', `${propiedades.profundidadKm} km`)

  const referencia = document.createElement('p')
  referencia.className = 'popup-sismo__referencia'
  referencia.textContent = propiedades.referencia
  lista.append(referencia)

  contenedor.append(lista)
  return contenedor
}
