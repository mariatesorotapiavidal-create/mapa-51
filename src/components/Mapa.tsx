import { useEffect, useMemo, useRef, useState } from 'react'
import { MapLibreMap, NavigationControl, Popup, ScaleControl } from 'maplibre-gl'
import type { MapLayerMouseEvent } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import './Mapa.css'
import { DISTRITOS_GEOJSON } from '../data/distritos'
import type { DistritosFeatureCollection } from '../data/distritos'
import type { Sismo } from '../lib/igp/types'
import {
  ATRIBUCION,
  AVISO_DATOS_TRUNCADOS,
  COLOR_DISTRITO_BORDE,
  COLOR_DISTRITO_RELLENO,
  COLOR_EPICENTRO,
  COLOR_EPICENTRO_PRELIMINAR,
  COLOR_REPLICA_BORDE,
  COLOR_REPLICA_RELLENO,
  EPICENTRO,
  EPICENTRO_PRELIMINAR,
  ESTILO_MAPA_URL,
  ESTILO_RESPALDO,
  ID_CAPA_EPICENTRO,
  ID_CAPA_EPICENTRO_PRELIMINAR,
  ID_CAPA_REPLICAS,
  ID_FUENTE_DISTRITOS_POLIGONO,
  ID_FUENTE_DISTRITOS_PUNTO,
  ID_FUENTE_EPICENTRO,
  ID_FUENTE_EPICENTRO_PRELIMINAR,
  ID_FUENTE_SISMOS,
  MENSAJES_ERROR_MAPA,
  MS_ESPERA_MAPA_BASE,
  ZOOM_INICIAL,
  boundsCentradosEnEpicentro,
  clasificarDistritos,
  crearContenidoPopup,
  mensajeDeErrorMapa,
  sismosAGeoJson,
} from './Mapa.logica'
import type { ColeccionSismos, PropiedadesPopup } from './Mapa.logica'

export interface MapaProps {
  sismos: Sismo[]
  cargando: boolean
  /**
   * Mensaje del IGP YA traducido para leer en pantalla (ver useSismos), o null.
   * Aca NO se le agrega prefijo tecnico: se pinta tal cual llega.
   */
  error: string | null
  /**
   * true si el IGP entrego una lista INCOMPLETA de sismos. Los que llegaron se
   * dibujan igual, pero hay que decir que no son todos.
   */
  truncado?: boolean
  /** Inyectable para poder probar el caso "distrito sin geometria". */
  distritos?: DistritosFeatureCollection
}

/** Contrato minimo que usamos de una fuente GeoJSON, para no castear a `any`. */
interface FuenteActualizable {
  setData: (datos: ColeccionSismos) => void
}

/**
 * En que quedo el mapa base:
 *   esperando -> el estilo remoto todavia no contesto
 *   listo     -> cargo OpenFreeMap
 *   respaldo  -> no llego a tiempo y se dibuja sobre el estilo local
 */
type EstadoMapaBase = 'esperando' | 'listo' | 'respaldo'

export default function Mapa({
  sismos,
  cargando,
  error,
  truncado = false,
  distritos = DISTRITOS_GEOJSON,
}: MapaProps) {
  const contenedorRef = useRef<HTMLDivElement>(null)
  const mapaRef = useRef<MapLibreMap | null>(null)
  const popupRef = useRef<Popup | null>(null)
  const estadoBaseRef = useRef<EstadoMapaBase>('esperando')
  const [estiloCargado, setEstiloCargado] = useState(false)
  const [errorMapa, setErrorMapa] = useState<string | null>(null)

  const clasificados = useMemo(() => clasificarDistritos(distritos), [distritos])

  // Montaje del mapa. Solo depende de `distritos` porque cambiar la geometria
  // implica reconstruir las capas base; los sismos se sincronizan aparte.
  useEffect(() => {
    const contenedor = contenedorRef.current
    if (!contenedor) return

    // Se reinicia aca (y no en el cleanup) para no tocar estado despues de
    // desmontar el componente.
    setEstiloCargado(false)
    setErrorMapa(null)
    estadoBaseRef.current = 'esperando'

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

    // -----------------------------------------------------------------------
    // Respaldo del mapa base.
    //
    // MapLibre emite 'load' recien cuando termino de cargar el ESTILO, y todo
    // addSource/addLayer de abajo cuelga de ese evento. Si OpenFreeMap no
    // contesta, 'load' no llega nunca: ni distritos, ni epicentro, ni sismos.
    // Pasado el plazo se cambia a un estilo local y las capas se dibujan igual.
    //
    // Que 'load' llegue DESPUES del cambio no es una suposicion: Map#_render lo
    // emite cuando `this.loaded() && !this._loaded`, y `_loaded` solo se pone
    // en true ahi. Como el estilo remoto nunca cargo, sigue en false y el
    // evento queda pendiente para el estilo que si cargue
    // (maplibre-gl 6.0.0, dist/maplibre-gl-dev.mjs).
    //
    // El disparador es el PLAZO, no el evento 'error'. Un 404 de un sprite o de
    // un glyph tambien emite 'error' antes de 'load', y ahi tirar abajo un mapa
    // base que si iba a cargar seria peor que la enfermedad.
    // -----------------------------------------------------------------------
    const temporizadorRespaldo = window.setTimeout(() => {
      if (estadoBaseRef.current !== 'esperando') return
      estadoBaseRef.current = 'respaldo'
      setErrorMapa(MENSAJES_ERROR_MAPA['mapa-base'])
      mapa.setStyle(ESTILO_RESPALDO, { diff: false })
    }, MS_ESPERA_MAPA_BASE)

    mapa.on('error', (evento: { error?: unknown }) => {
      // El detalle tecnico va a consola, entero, para quien depura.
      console.error('Mapa: error de MapLibre', evento?.error)
      setErrorMapa(mensajeDeErrorMapa(evento?.error, estadoBaseRef.current === 'listo'))
    })

    mapa.on('load', () => {
      window.clearTimeout(temporizadorRespaldo)
      if (estadoBaseRef.current === 'esperando') estadoBaseRef.current = 'listo'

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
      // Se crea VACIA a proposito, no con sismosAGeoJson(sismos): este efecto solo
      // depende de [distritos], asi que leer `sismos` aqui capturaria el valor del
      // render en que se monto el mapa (casi siempre vacio, porque el IGP responde
      // despues). El efecto de sincronizacion de mas abajo, que si depende de
      // [sismos, estiloCargado], llena la fuente apenas hay datos.
      mapa.addSource(ID_FUENTE_SISMOS, {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      })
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

      // 3) Epicentro PRELIMINAR, debajo del revisado.
      //
      // Es la ubicacion que publico la API y que replico la prensa, a ~7 km de
      // la revisada. Va en gris apagado y mas chico: se muestra para que la
      // discrepancia quede explicada, no para competir con el dato vigente.
      mapa.addSource(ID_FUENTE_EPICENTRO_PRELIMINAR, {
        type: 'geojson',
        data: {
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              geometry: {
                type: 'Point',
                coordinates: [EPICENTRO_PRELIMINAR.lon, EPICENTRO_PRELIMINAR.lat],
              },
              properties: { nombre: 'Epicentro preliminar' },
            },
          ],
        },
      })
      mapa.addLayer({
        id: ID_CAPA_EPICENTRO_PRELIMINAR,
        type: 'circle',
        source: ID_FUENTE_EPICENTRO_PRELIMINAR,
        paint: {
          'circle-radius': 9,
          'circle-color': 'rgba(0,0,0,0)',
          'circle-stroke-width': 2,
          'circle-stroke-color': COLOR_EPICENTRO_PRELIMINAR,
        },
      })

      // 4) Epicentro REVISADO, siempre encima de todo.
      //
      // Es un ANILLO, no un circulo relleno: marca la ubicacion autoritativa
      // del evento principal sin competir con los circulos de magnitud ni
      // taparlos. Asi el circulo del sismo principal que devuelve la API (con
      // su solucion preliminar) se sigue viendo y sigue siendo clicable.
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
      window.clearTimeout(temporizadorRespaldo)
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

  // Los tres canales -datos del IGP, mapa base y lista incompleta- son
  // independientes y pueden coexistir. Van juntos en UNA sola region viva para
  // que un lector de pantalla los anuncie como bloque y no compitan varios
  // `role="alert"` entre si.
  const avisos = [
    { clave: 'igp', texto: error },
    { clave: 'truncado', texto: truncado ? AVISO_DATOS_TRUNCADOS : null },
    { clave: 'mapa', texto: errorMapa },
  ].filter((aviso): aviso is { clave: string; texto: string } => aviso.texto !== null)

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

      {avisos.length > 0 && (
        <div className="mapa__aviso mapa__aviso--error" role="alert">
          {avisos.map(({ clave, texto }) => (
            <p key={clave} className="mapa__aviso__linea">
              {texto}
            </p>
          ))}
        </div>
      )}

      <div className="mapa__pie">
        <ul className="mapa__leyenda">
          <li>
            <span className="mapa__marca mapa__marca--epicentro" aria-hidden="true" />
            Epicentro revisado (informe técnico del IGP)
          </li>
          <li>
            <span className="mapa__marca mapa__marca--epicentro-preliminar" aria-hidden="true" />
            Epicentro preliminar (solución de la API que replicó la prensa)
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
