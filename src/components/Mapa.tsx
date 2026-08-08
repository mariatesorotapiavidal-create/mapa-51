import { useEffect, useMemo, useRef, useState } from 'react'
import { MapLibreMap, NavigationControl, Popup, ScaleControl, setWorkerUrl } from 'maplibre-gl'
import type { MapLayerMouseEvent } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
// El `?url` NO es decorativo: hace que el bundler emita el worker como archivo
// aparte y nos devuelva su ruta publica. Ver setWorkerUrl mas abajo.
import urlWorkerMapLibre from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import './Mapa.css'
import { DISTRITOS_GEOJSON } from '../data/distritos'
import type { DistritosFeatureCollection } from '../data/distritos'
import type { Sismo } from '../lib/igp/types'
import {
  ATRIBUCION,
  AVISO_DATOS_TRUNCADOS,
  AVISO_MAPA_BASE_SIN_DATOS,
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
  ID_CAPA_DISTRITOS_BORDE,
  ID_CAPA_DISTRITOS_PUNTO,
  ID_CAPA_DISTRITOS_RELLENO,
  ID_CAPA_EPICENTRO,
  ID_CAPA_EPICENTRO_PRELIMINAR,
  ID_CAPA_REPLICAS,
  ID_FUENTE_DISTRITOS_POLIGONO,
  ID_FUENTE_DISTRITOS_PUNTO,
  ID_FUENTE_EPICENTRO,
  ID_FUENTE_EPICENTRO_PRELIMINAR,
  ID_FUENTE_SISMOS,
  ITEMS_LEYENDA,
  MENSAJES_ERROR_MAPA,
  MS_ESPERA_MAPA_BASE,
  ZOOM_INICIAL,
  boundsCentradosEnEpicentro,
  clasificarDistritos,
  crearContenidoPopup,
  mensajeDeErrorMapa,
  sismosAGeoJson,
} from './Mapa.logica'
import type { ColeccionSismos, ItemLeyenda, PropiedadesPopup } from './Mapa.logica'
// PROTOTIPO desechable. Todo lo que venga de ../muestra son datos INVENTADOS:
// existen para poder mirar como se veria el mapa con puntos que llevan foto,
// antes de construir la capa colaborativa real. Ver src/muestra/reportes.muestra.ts.
import { REPORTES_MUESTRA } from '../muestra/reportes.muestra'
import {
  AVISO_MODO_PROTOTIPO,
  COLOR_MUESTRA_BORDE,
  COLOR_MUESTRA_RELLENO,
  ETIQUETA_MUESTRA,
  ID_CAPA_REPORTES_MUESTRA,
  ID_FUENTE_REPORTES_MUESTRA,
  capaMuestraActiva,
  crearContenidoPopupMuestra,
  reportesMuestraAGeoJson,
} from '../muestra/muestra.logica'
import type { PropiedadesReporteMuestra } from '../muestra/muestra.logica'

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
  /**
   * PROTOTIPO: monta la capa de reportes ciudadanos de MUESTRA (datos
   * ficticios) y, junto con ella, el banner que lo declara.
   *
   * Por omision decide `capaMuestraActiva()`: encendida en desarrollo, apagada
   * en cualquier build de produccion. Se recibe como prop para poder probar los
   * dos lados del interruptor sin depender de en que modo corre el test —y el
   * modo en que corren los tests es DEV, o sea justo el caso peligroso.
   *
   * ESTE BOOLEANO GOBIERNA LA CAPA Y EL BANNER A LA VEZ, a proposito: una capa
   * de puntos inventados sin el aviso arriba no debe ser un estado alcanzable.
   */
  mostrarReportesMuestra?: boolean
}

// ---------------------------------------------------------------------------
// Worker de MapLibre
//
// MapLibre tesela TODO en un Web Worker: el GeoJSON de nuestros datos y los
// tiles vectoriales del mapa base. Sin worker no se dibuja absolutamente nada.
//
// Su URL por defecto sale de `import.meta.url` del propio modulo
// (`defaultWorkerUrl()` en maplibre-gl 6). Pero Vite pre-empaqueta la libreria
// en /node_modules/.vite/deps/maplibre-gl.js, y ahi al lado NO existe ningun
// maplibre-gl-worker.mjs: el worker se pedia a esa ruta y respondia 404.
//
// Consecuencia medida en un navegador real: las fuentes GeoJSON se quedaban en
// `_isUpdatingWorker: true` para siempre, los tiles del mapa base nunca se
// parseaban, 'load' NO se emitia nunca y la pagina mostraba un rectangulo gris
// con los controles pero sin un solo dato. Exactamente el bug reportado.
//
// Se resuelve a nivel de modulo -antes de construir ningun mapa- porque
// WORKER_URL es configuracion global de la libreria, no de una instancia.
// ---------------------------------------------------------------------------
setWorkerUrl(urlWorkerMapLibre)

/** Contrato minimo que usamos de una fuente GeoJSON, para no castear a `any`. */
interface FuenteActualizable {
  setData: (datos: ColeccionSismos) => void
}

// Los tipos de capa y de datos se DERIVAN de las firmas de MapLibre, por la
// misma razon que EspecificacionEstilo en Mapa.logica.ts: los tipos del
// style-spec viven en un paquete transitivo que con pnpm no es importable.
type EspecificacionCapa = Parameters<MapLibreMap['addLayer']>[0]
type EspecificacionFuente = Parameters<MapLibreMap['addSource']>[1]
/** El `data` de una fuente GeoJSON, sin castear a `any` ni a `never`. */
type DatosGeoJson = Extract<EspecificacionFuente, { type: 'geojson' }>['data']

/**
 * Monta las fuentes y capas de datos sobre el estilo VIGENTE.
 *
 * Es idempotente por diseño, y no por prolijidad:
 *
 *   - `setStyle` destruye todas las fuentes y capas del estilo anterior, asi
 *     que despues de cada cambio hay que volver a montarlas.
 *   - 'style.load' se emite en cada carga de estilo, y `addSource` LANZA si el
 *     id ya existe. Sin la guarda, el segundo estilo reventaria el handler.
 *
 * Por eso cada elemento se consulta antes de agregarse: lo que ya esta, se
 * respeta; lo que falta, se repone.
 */
function montarCapasDeDatos(
  mapa: MapLibreMap,
  poligonos: DistritosFeatureCollection['features'],
  puntos: DistritosFeatureCollection['features'],
  /** PROTOTIPO: si es false, los reportes ficticios no se montan NUNCA. */
  montarReportesMuestra: boolean,
): void {
  const agregarFuente = (id: string, data: DatosGeoJson): void => {
    if (mapa.getSource(id)) return
    mapa.addSource(id, { type: 'geojson', data })
  }

  const agregarCapa = (capa: EspecificacionCapa): void => {
    if (mapa.getLayer(capa.id)) return
    mapa.addLayer(capa)
  }

  /** Coleccion de un solo punto, que es la forma de los dos epicentros. */
  const puntoUnico = (lon: number, lat: number, nombre: string): DatosGeoJson => ({
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [lon, lat] },
        properties: { nombre },
      },
    ],
  })

  // 1) Distritos en emergencia, al fondo.
  agregarFuente(ID_FUENTE_DISTRITOS_POLIGONO, {
    type: 'FeatureCollection',
    features: poligonos,
  })
  agregarCapa({
    id: ID_CAPA_DISTRITOS_RELLENO,
    type: 'fill',
    source: ID_FUENTE_DISTRITOS_POLIGONO,
    paint: { 'fill-color': COLOR_DISTRITO_RELLENO, 'fill-opacity': 0.14 },
  })
  agregarCapa({
    id: ID_CAPA_DISTRITOS_BORDE,
    type: 'line',
    source: ID_FUENTE_DISTRITOS_POLIGONO,
    paint: { 'line-color': COLOR_DISTRITO_BORDE, 'line-width': 1.4, 'line-opacity': 0.75 },
  })

  // Distritos que solo tienen punto: se dibujan como punto, no como area
  // inventada. Si la lista viene vacia la capa simplemente no pinta nada.
  agregarFuente(ID_FUENTE_DISTRITOS_PUNTO, { type: 'FeatureCollection', features: puntos })
  agregarCapa({
    id: ID_CAPA_DISTRITOS_PUNTO,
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
  // Capa GeoJSON en vez de Marker por sismo: los circulos se dibujan en GPU en
  // un solo draw call (nada de un nodo del DOM por evento), el radio sale
  // directo de una propiedad del dato, y `map.on('click', capa)` da el
  // hit-testing del popup gratis. Con Markers habria que crear y limpiar nodos
  // a mano en cada refresco de la API.
  //
  // Se crea VACIA a proposito: el efecto de sincronizacion, que si depende de
  // [sismos], la llena apenas hay datos, y la vuelve a llenar despues de cada
  // cambio de estilo.
  agregarFuente(ID_FUENTE_SISMOS, { type: 'FeatureCollection', features: [] })
  agregarCapa({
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

  // 2-bis) PROTOTIPO: reportes ciudadanos de MUESTRA (datos ficticios).
  //
  // Va DESPUES de los sismos -para que un circulo de magnitud grande no la
  // tape ni le robe el clic- y ANTES de los dos epicentros, que son anillos
  // sin relleno y tienen que seguir siendo lo mas prominente del mapa. Lo
  // inventado no compite con el dato autoritativo.
  //
  // El `if` es la unica puerta: con el interruptor apagado no se crea la
  // fuente, no se crea la capa y (mas abajo) no se engancha el clic.
  if (montarReportesMuestra) {
    agregarFuente(ID_FUENTE_REPORTES_MUESTRA, reportesMuestraAGeoJson(REPORTES_MUESTRA))
    agregarCapa({
      id: ID_CAPA_REPORTES_MUESTRA,
      type: 'circle',
      source: ID_FUENTE_REPORTES_MUESTRA,
      paint: {
        // Cian oscuro OPACO con borde blanco grueso: deliberadamente fuera de
        // la familia cromatica de los datos reales (ambar translucido los
        // sismos, granate y gris los epicentros, pizarra los distritos). No se
        // confunde ni de un vistazo ni en escala de grises.
        'circle-radius': 7,
        'circle-color': COLOR_MUESTRA_RELLENO,
        'circle-opacity': 1,
        'circle-stroke-width': 2.5,
        'circle-stroke-color': COLOR_MUESTRA_BORDE,
      },
    })
  }

  // 3) Epicentro PRELIMINAR, debajo del revisado.
  //
  // Es la ubicacion que publico la API y que replico la prensa, a ~7 km de la
  // revisada. Va en gris apagado y mas chico: se muestra para que la
  // discrepancia quede explicada, no para competir con el dato vigente.
  agregarFuente(
    ID_FUENTE_EPICENTRO_PRELIMINAR,
    puntoUnico(EPICENTRO_PRELIMINAR.lon, EPICENTRO_PRELIMINAR.lat, 'Epicentro preliminar'),
  )
  agregarCapa({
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
  // Es un ANILLO, no un circulo relleno: marca la ubicacion autoritativa del
  // evento principal sin competir con los circulos de magnitud ni taparlos.
  // Asi el circulo del sismo principal que devuelve la API (con su solucion
  // preliminar) se sigue viendo y sigue siendo clicable.
  agregarFuente(ID_FUENTE_EPICENTRO, puntoUnico(EPICENTRO.lon, EPICENTRO.lat, 'Epicentro'))
  agregarCapa({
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
  mostrarReportesMuestra = capaMuestraActiva(),
}: MapaProps) {
  const contenedorRef = useRef<HTMLDivElement>(null)
  const mapaRef = useRef<MapLibreMap | null>(null)
  const popupRef = useRef<Popup | null>(null)
  const estadoBaseRef = useRef<EstadoMapaBase>('esperando')
  /**
   * Cuantas veces se montaron las capas de datos. Es un CONTADOR y no un
   * booleano a proposito: `setStyle` destruye las fuentes, y despues de
   * reponerlas hay que volver a volcarles los sismos. Con un booleano que ya
   * estaba en `true` el efecto de sincronizacion no se re-ejecutaba y los
   * sismos se perdian en silencio sobre el estilo de respaldo.
   */
  const [montajes, setMontajes] = useState(0)
  const [errorMapa, setErrorMapa] = useState<string | null>(null)
  /**
   * Grupos de la leyenda que el usuario apago. Se guarda "lo oculto" y no "lo
   * visible" para que el estado por defecto -objeto vacio- signifique "todo se
   * ve", sin tener que sembrar una entrada por grupo.
   */
  const [ocultos, setOcultos] = useState<Record<string, boolean>>({})

  const clasificados = useMemo(() => clasificarDistritos(distritos), [distritos])

  // La leyenda del prototipo se agrega al final SOLO con el interruptor
  // encendido: su capa vive tras la misma prop, y ofrecer apagar algo que no
  // esta montado no tendria sentido.
  const itemsLeyenda = useMemo<ItemLeyenda[]>(() => {
    if (!mostrarReportesMuestra) return ITEMS_LEYENDA
    return [
      ...ITEMS_LEYENDA,
      {
        id: 'reportes-muestra',
        etiqueta: ETIQUETA_MUESTRA,
        marca: 'mapa__marca--muestra',
        capas: [ID_CAPA_REPORTES_MUESTRA],
      },
    ]
  }, [mostrarReportesMuestra])

  const alternarGrupo = (id: string): void => {
    setOcultos((previo) => ({ ...previo, [id]: !previo[id] }))
  }

  // Montaje del mapa. Solo depende de `distritos` porque cambiar la geometria
  // implica reconstruir las capas base; los sismos se sincronizan aparte.
  useEffect(() => {
    const contenedor = contenedorRef.current
    if (!contenedor) return

    // Se reinicia aca (y no en el cleanup) para no tocar estado despues de
    // desmontar el componente.
    setMontajes(0)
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
    // Si OpenFreeMap no contesta, su estilo nunca se parsea y no hay donde
    // montar las capas: ni distritos, ni epicentro, ni sismos. Pasado el plazo
    // se cambia a un estilo local, que se parsea al instante, emite su
    // 'style.load' y ahi si se montan los datos.
    //
    // El plazo corre contra 'style.load' (llego el style.json), NO contra
    // 'load' (bajaron todos los tiles y hubo un render completo). Ver
    // MS_ESPERA_MAPA_BASE: medirlo contra 'load' era el bug, porque se cumplia
    // con el servicio sano.
    //
    // El disparador es el PLAZO, no el evento 'error'. Un 404 de un sprite o de
    // un glyph tambien emite 'error' antes de que cargue el estilo, y ahi tirar
    // abajo un mapa base que si iba a llegar seria peor que la enfermedad.
    // -----------------------------------------------------------------------
    const temporizadorRespaldo = window.setTimeout(() => {
      if (estadoBaseRef.current !== 'esperando') return
      estadoBaseRef.current = 'respaldo'
      // Todavia NO se promete que los datos se vean: eso recien es verdad
      // cuando el respaldo cargue y monte las capas, unos milisegundos despues.
      setErrorMapa(AVISO_MAPA_BASE_SIN_DATOS)
      mapa.setStyle(ESTILO_RESPALDO, { diff: false })
    }, MS_ESPERA_MAPA_BASE)

    mapa.on('error', (evento: { error?: unknown }) => {
      // El detalle tecnico va a consola, entero, para quien depura.
      console.error('Mapa: error de MapLibre', evento?.error)
      setErrorMapa(mensajeDeErrorMapa(evento?.error, estadoBaseRef.current === 'listo'))
    })

    // -----------------------------------------------------------------------
    // Montaje de los datos.
    //
    // Cuelga de 'style.load' y NO de 'load'. La diferencia es todo el bug:
    //
    //   'style.load' -> el estilo termino de parsearse y ya se le pueden
    //                   agregar fuentes y capas. Llega en menos de un segundo.
    //   'load'       -> ademas bajaron TODOS los tiles, sprites y glyphs y
    //                   hubo un primer render completo. Con un solo recurso
    //                   colgado no se emite NUNCA, y encima se emite una unica
    //                   vez por mapa, asi que tampoco vuelve tras un setStyle.
    //
    // Colgando los datos de 'load', un mapa base lento o incompleto se llevaba
    // puestos los distritos, el epicentro y los sismos. Ahora el fondo puede
    // tardar o no llegar: los datos ya estan dibujados.
    // -----------------------------------------------------------------------
    mapa.on('style.load', () => {
      window.clearTimeout(temporizadorRespaldo)
      if (estadoBaseRef.current === 'esperando') estadoBaseRef.current = 'listo'

      montarCapasDeDatos(mapa, poligonos, puntos, mostrarReportesMuestra)

      // Recien ahora es cierto que los datos se ven pese al fondo vacio, asi
      // que recien ahora se puede prometer sin mentir.
      if (estadoBaseRef.current === 'respaldo') setErrorMapa(MENSAJES_ERROR_MAPA['mapa-base'])

      setMontajes((previo) => previo + 1)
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

    // PROTOTIPO: clic sobre un reporte de muestra. Se engancha SOLO con el
    // interruptor encendido; apagado, la capa ni siquiera existe y registrar su
    // handler seria dejar cableado un camino hacia datos inventados.
    if (mostrarReportesMuestra) {
      mapa.on('click', ID_CAPA_REPORTES_MUESTRA, (evento: MapLayerMouseEvent) => {
        const feature = evento.features?.[0]
        if (!feature) return

        const propiedades = feature.properties as unknown as PropiedadesReporteMuestra

        popupRef.current?.remove()
        popupRef.current = new Popup({ closeButton: true, maxWidth: '260px' })
          .setLngLat(evento.lngLat)
          .setDOMContent(crearContenidoPopupMuestra(propiedades))
          .addTo(mapa)
      })

      mapa.on('mouseenter', ID_CAPA_REPORTES_MUESTRA, () => {
        mapa.getCanvas().style.cursor = 'pointer'
      })
      mapa.on('mouseleave', ID_CAPA_REPORTES_MUESTRA, () => {
        mapa.getCanvas().style.cursor = ''
      })
    }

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
    //
    // `mostrarReportesMuestra` SI va: cambia que capas y que handlers se
    // registran, y eso se decide al construir el mapa. En la practica es
    // constante durante toda la vida de la pagina (sale del entorno); esta en
    // la lista para que el componente sea correcto y no por casualidad.
  }, [distritos, mostrarReportesMuestra])

  // Sincroniza los sismos sin recrear el mapa. Depende de `montajes` para
  // volver a volcarlos cada vez que las capas se reponen tras un cambio de
  // estilo: la fuente de entonces ya no existe, y el setData iria al vacio.
  useEffect(() => {
    const mapa = mapaRef.current
    if (!mapa || montajes === 0) return

    const fuente = mapa.getSource(ID_FUENTE_SISMOS) as FuenteActualizable | undefined
    fuente?.setData(sismosAGeoJson(sismos))
  }, [sismos, montajes])

  // Aplica en el mapa lo que dice la leyenda. Depende de `montajes` para volver
  // a aplicarlo cada vez que las capas se reponen tras un cambio de estilo:
  // setStyle las recrea SIEMPRE visibles, asi que sin esto un grupo que el
  // usuario habia apagado reaparaceria al caer al mapa de respaldo.
  useEffect(() => {
    const mapa = mapaRef.current
    if (!mapa || montajes === 0) return

    for (const item of itemsLeyenda) {
      const visibilidad = ocultos[item.id] ? 'none' : 'visible'
      for (const capa of item.capas) {
        // La capa puede no existir aun (o ya no existir) en pleno cambio de
        // estilo; setLayoutProperty lanzaria. Se consulta antes, como en el
        // resto del componente.
        if (mapa.getLayer(capa)) mapa.setLayoutProperty(capa, 'visibility', visibilidad)
      }
    }
  }, [ocultos, montajes, itemsLeyenda])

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
      {/*
        PROTOTIPO: banner permanente, ARRIBA del mapa y siempre visible.
        Cuelga del mismo booleano que la capa: si hay puntos ficticios en el
        mapa, este aviso esta si o si. No es un aviso descartable ni flotante
        -no se puede cerrar y no tapa nada- porque tiene que salir en cualquier
        captura de pantalla que alguien tome de este mapa.
      */}
      {mostrarReportesMuestra && (
        <p className="mapa__prototipo" role="note">
          {AVISO_MODO_PROTOTIPO}
        </p>
      )}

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

      {/*
        Leyenda interactiva: cada grupo es una casilla que muestra u oculta su
        capa en el mapa. Es un <label> con checkbox nativo -no un div con
        onClick- para que sea operable por teclado y el lector de pantalla lo
        anuncie como "casilla, marcada/desmarcada" sin ARIA extra. El cuadrito
        de color es decorativo (aria-hidden): quien no ve el color igual tiene
        el texto. El grupo de MUESTRA, si esta, sigue declarandose ficticio aca
        -tercer lugar, tras el banner y la imagen- y ademas se puede apagar.
      */}
      <div className="mapa__pie">
        <ul className="mapa__leyenda">
          {itemsLeyenda.map((item) => (
            <li key={item.id}>
              <label
                className={`mapa__leyenda-toggle${
                  ocultos[item.id] ? ' mapa__leyenda-toggle--oculto' : ''
                }`}
              >
                <input
                  type="checkbox"
                  className="mapa__leyenda-casilla"
                  checked={!ocultos[item.id]}
                  onChange={() => alternarGrupo(item.id)}
                />
                <span className={`mapa__marca ${item.marca}`} aria-hidden="true" />
                {item.etiqueta}
              </label>
            </li>
          ))}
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
