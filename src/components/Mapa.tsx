import { useEffect, useMemo, useRef, useState } from 'react'
import { MapLibreMap, NavigationControl, Popup, ScaleControl } from 'maplibre-gl'
import type { MapLayerMouseEvent } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import './Mapa.css'
import { DISTRITOS_GEOJSON } from '../data/distritos'
import type { DistritosFeatureCollection, FeatureDistrito } from '../data/distritos'
import { SISMO_PRINCIPAL } from '../data/evento'
import type { Sismo } from '../lib/igp/types'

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
//     discontinuarse sin aviso. Si cae, el mapa base queda en blanco pero las
//     capas de datos (sismos y distritos) se siguen dibujando.
//   - maxzoom de los tiles = 14; mas alla MaplLibre sobreescala.
//   - No hay CDN contratado por nosotros: la latencia depende de su instancia.
// ---------------------------------------------------------------------------
export const ESTILO_MAPA_URL = 'https://tiles.openfreemap.org/styles/positron'

/** Atribucion obligatoria (ODbL de OSM) + credito de fuentes de datos. */
export const ATRIBUCION = [
  '<a href="https://openfreemap.org" target="_blank" rel="noreferrer">OpenFreeMap</a>',
  '<a href="https://www.openmaptiles.org/" target="_blank" rel="noreferrer">&copy; OpenMapTiles</a>',
  'Datos de <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> (ODbL)',
  'Sismos: <a href="https://www.gob.pe/igp" target="_blank" rel="noreferrer">IGP</a>',
].join(' &middot; ')

/**
 * Epicentro del sismo principal. Se deriva de SISMO_PRINCIPAL en vez de
 * repetir los numeros: hay una sola fuente de verdad para las coordenadas.
 */
export const EPICENTRO = {
  lat: SISMO_PRINCIPAL.latitud,
  lon: SISMO_PRINCIPAL.longitud,
} as const

/** Zoom de respaldo: solo se usa si MapLibre no puede aplicar `bounds`. */
export const ZOOM_INICIAL = 10

export const ID_FUENTE_SISMOS = 'sismos'
export const ID_CAPA_REPLICAS = 'sismos-circulos'
export const ID_FUENTE_EPICENTRO = 'epicentro'
export const ID_CAPA_EPICENTRO = 'epicentro-anillo'
const ID_FUENTE_DISTRITOS_POLIGONO = 'distritos-poligonos'
const ID_FUENTE_DISTRITOS_PUNTO = 'distritos-puntos'

// Paleta sobria: es un mapa sobre un desastre con fallecidos, no un dashboard.
const COLOR_EPICENTRO = '#7f1d1d'
const COLOR_REPLICA_RELLENO = '#b45309'
const COLOR_REPLICA_BORDE = '#78350f'
const COLOR_DISTRITO_RELLENO = '#334155'
const COLOR_DISTRITO_BORDE = '#1e293b'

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

// ---------------------------------------------------------------------------
// Componente
// ---------------------------------------------------------------------------
export interface MapaProps {
  sismos: Sismo[]
  cargando: boolean
  error: string | null
  /** Inyectable para poder probar el caso "distrito sin geometria". */
  distritos?: DistritosFeatureCollection
}

/** Contrato minimo que usamos de una fuente GeoJSON, para no castear a `any`. */
interface FuenteActualizable {
  setData: (datos: ColeccionSismos) => void
}

export default function Mapa({
  sismos,
  cargando,
  error,
  distritos = DISTRITOS_GEOJSON,
}: MapaProps) {
  const contenedorRef = useRef<HTMLDivElement>(null)
  const mapaRef = useRef<MapLibreMap | null>(null)
  const popupRef = useRef<Popup | null>(null)
  const [estiloCargado, setEstiloCargado] = useState(false)

  const clasificados = useMemo(() => clasificarDistritos(distritos), [distritos])

  // Montaje del mapa. Solo depende de `distritos` porque cambiar la geometria
  // implica reconstruir las capas base; los sismos se sincronizan aparte.
  useEffect(() => {
    const contenedor = contenedorRef.current
    if (!contenedor) return

    // Se reinicia aca (y no en el cleanup) para no tocar estado despues de
    // desmontar el componente.
    setEstiloCargado(false)

    const { poligonos, puntos } = clasificarDistritos(distritos)

    const mapa = new MapLibreMap({
      container: contenedor,
      style: ESTILO_MAPA_URL,
      center: [EPICENTRO.lon, EPICENTRO.lat],
      zoom: ZOOM_INICIAL,
      bounds: boundsCentradosEnEpicentro(distritos),
      fitBoundsOptions: { padding: 24, animate: false },
      attributionControl: { compact: false, customAttribution: ATRIBUCION },
    })
    mapaRef.current = mapa

    mapa.addControl(new NavigationControl({ showCompass: false }), 'top-right')
    mapa.addControl(new ScaleControl({ unit: 'metric' }), 'bottom-left')

    mapa.on('load', () => {
      // 1) Distritos en emergencia, al fondo.
      mapa.addSource(ID_FUENTE_DISTRITOS_POLIGONO, {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: poligonos },
      })
      mapa.addLayer({
        id: 'distritos-relleno',
        type: 'fill',
        source: ID_FUENTE_DISTRITOS_POLIGONO,
        paint: { 'fill-color': COLOR_DISTRITO_RELLENO, 'fill-opacity': 0.14 },
      })
      mapa.addLayer({
        id: 'distritos-borde',
        type: 'line',
        source: ID_FUENTE_DISTRITOS_POLIGONO,
        paint: { 'line-color': COLOR_DISTRITO_BORDE, 'line-width': 1.4, 'line-opacity': 0.75 },
      })

      // Distritos que solo tienen punto: se dibujan como punto, no como area
      // inventada. Si la lista viene vacia la capa simplemente no pinta nada.
      mapa.addSource(ID_FUENTE_DISTRITOS_PUNTO, {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: puntos },
      })
      mapa.addLayer({
        id: 'distritos-punto',
        type: 'circle',
        source: ID_FUENTE_DISTRITOS_PUNTO,
        paint: {
          'circle-radius': 6,
          'circle-color': COLOR_DISTRITO_RELLENO,
          'circle-opacity': 0.35,
          'circle-stroke-width': 1.4,
          'circle-stroke-color': COLOR_DISTRITO_BORDE,
        },
      })

      // 2) Sismos de la secuencia.
      //
      // Capa GeoJSON en vez de Marker por sismo: los circulos se dibujan en
      // GPU en un solo draw call (nada de un nodo del DOM por evento), el
      // radio sale directo de una propiedad del dato, y `map.on('click', capa)`
      // da el hit-testing del popup gratis. Con Markers habria que crear y
      // limpiar nodos a mano en cada refresco de la API.
      mapa.addSource(ID_FUENTE_SISMOS, { type: 'geojson', data: sismosAGeoJson(sismos) })
      mapa.addLayer({
        id: ID_CAPA_REPLICAS,
        type: 'circle',
        source: ID_FUENTE_SISMOS,
        paint: {
          'circle-radius': ['get', 'radio'],
          'circle-color': COLOR_REPLICA_RELLENO,
          'circle-opacity': 0.4,
          'circle-stroke-width': 1.2,
          'circle-stroke-color': COLOR_REPLICA_BORDE,
        },
      })

      // 3) Epicentro, siempre encima de todo.
      //
      // Es un ANILLO, no un circuloo relleno: marca la ubicacion verificada del
      // evento principal sin competir con los circulos de magnitud ni taparlos.
      // Asi el circulo del sismo principal (que la API tambien devuelve, con su
      // solucion preliminar) se sigue viendo y sigue siendo clicable debajo.
      mapa.addSource(ID_FUENTE_EPICENTRO, {
        type: 'geojson',
        data: {
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              geometry: { type: 'Point', coordinates: [EPICENTRO.lon, EPICENTRO.lat] },
              properties: { nombre: 'Epicentro' },
            },
          ],
        },
      })
      mapa.addLayer({
        id: ID_CAPA_EPICENTRO,
        type: 'circle',
        source: ID_FUENTE_EPICENTRO,
        paint: {
          'circle-radius': 13,
          'circle-color': 'rgba(0,0,0,0)',
          'circle-stroke-width': 3.5,
          'circle-stroke-color': COLOR_EPICENTRO,
        },
      })

      setEstiloCargado(true)
    })

    mapa.on('click', ID_CAPA_REPLICAS, (evento: MapLayerMouseEvent) => {
      const feature = evento.features?.[0]
      if (!feature) return

      // Las properties viajan por el pipeline de MapLibre como valores planos;
      // aca se recupera la forma que nosotros mismos escribimos en sismosAGeoJson.
      const propiedades = feature.properties as unknown as PropiedadesPopup

      popupRef.current?.remove()
      popupRef.current = new Popup({ closeButton: true, maxWidth: '280px' })
        .setLngLat(evento.lngLat)
        .setDOMContent(crearContenidoPopup(propiedades))
        .addTo(mapa)
    })

    mapa.on('mouseenter', ID_CAPA_REPLICAS, () => {
      mapa.getCanvas().style.cursor = 'pointer'
    })
    mapa.on('mouseleave', ID_CAPA_REPLICAS, () => {
      mapa.getCanvas().style.cursor = ''
    })

    return () => {
      popupRef.current?.remove()
      popupRef.current = null
      mapa.remove()
      mapaRef.current = null
    }
    // Dependencias a proposito incompletas: `sismos` se lee al crear la capa
    // (semilla inicial) pero NO debe reconstruir el mapa en cada refresco de la
    // API. De actualizarlo se encarga el efecto de abajo, via setData.
  }, [distritos])

  // Sincroniza los sismos sin recrear el mapa.
  useEffect(() => {
    const mapa = mapaRef.current
    if (!mapa || !estiloCargado) return

    const fuente = mapa.getSource(ID_FUENTE_SISMOS) as FuenteActualizable | undefined
    fuente?.setData(sismosAGeoJson(sismos))
  }, [sismos, estiloCargado])

  return (
    <div className="mapa">
      <div
        ref={contenedorRef}
        className="mapa__lienzo"
        role="application"
        aria-label="Mapa del sismo de Chupaca del 18 de julio de 2026 y su secuencia sísmica"
      />

      {cargando && (
        <p className="mapa__aviso" role="status">
          Cargando sismos reportados por el IGP…
        </p>
      )}

      {error && (
        <p className="mapa__aviso mapa__aviso--error" role="alert">
          No se pudo consultar al IGP: {error}
        </p>
      )}

      <div className="mapa__pie">
        <ul className="mapa__leyenda">
          <li>
            <span className="mapa__marca mapa__marca--epicentro" aria-hidden="true" />
            Epicentro del sismo principal
          </li>
          <li>
            <span className="mapa__marca mapa__marca--replica" aria-hidden="true" />
            Sismo de la secuencia (radio segun magnitud)
          </li>
          <li>
            <span className="mapa__marca mapa__marca--distrito" aria-hidden="true" />
            Distrito en estado de emergencia
          </li>
        </ul>
      </div>

      {clasificados.sinGeometria.length > 0 && (
        <section className="mapa__faltantes">
          <h3>Distritos sin geometría disponible</h3>
          <p>No se dibujan en el mapa porque no tenemos su límite verificado.</p>
          <ul>
            {clasificados.sinGeometria.map((distrito) => (
              <li key={distrito.properties.nombre}>{distrito.properties.nombre}</li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
