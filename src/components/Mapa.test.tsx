import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, act, cleanup, fireEvent } from '@testing-library/react'
import { DISTRITOS_GEOJSON } from '../data/distritos'
import type { DistritosFeatureCollection, FeatureDistrito } from '../data/distritos'
import type { Sismo } from '../lib/igp/types'
import { REPORTES_MUESTRA, TEXTO_MARCA_AGUA } from '../muestra/reportes.muestra'
import {
  AVISO_MODO_PROTOTIPO,
  ID_CAPA_REPORTES_MUESTRA,
  ID_FUENTE_REPORTES_MUESTRA,
  reportesMuestraAGeoJson,
} from '../muestra/muestra.logica'
import Mapa from './Mapa'
import {
  AVISO_DATOS_TRUNCADOS,
  AVISO_MAPA_BASE_SIN_DATOS,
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
  ID_FUENTE_EPICENTRO,
  ID_FUENTE_EPICENTRO_PRELIMINAR,
  ID_FUENTE_SISMOS,
  MENSAJES_ERROR_MAPA,
  MS_ESPERA_MAPA_BASE,
  boundsCentradosEnEpicentro,
  sismosAGeoJson,
} from './Mapa.logica'

/** Forma minima de una fuente de puntos, para leerla en las aserciones. */
interface ColeccionPuntos {
  features: Array<{ geometry: { coordinates: [number, number] } }>
}

// ---------------------------------------------------------------------------
// Doble de prueba de maplibre-gl.
// En jsdom no hay WebGL, asi que la libreria real no puede montarse. El doble
// registra lo que el componente le PIDE al mapa (opciones, fuentes, capas,
// handlers) para poder afirmar sobre la logica, que es lo unico nuestro.
//
// El doble imita el CICLO DE VIDA REAL de MapLibre 6, que es donde estaba el
// bug. Verificado contra dist/maplibre-gl-dev.mjs y contra un navegador real:
//
//   - 'style.load' se emite cada vez que un estilo termina de PARSEARSE, o sea
//     tambien despues de cada setStyle ("fired once the map's style has fully
//     loaded or changed, after all necessary resources referenced by the style
//     have been REQUESTED").
//   - 'load' se emite recien cuando ademas TODOS los recursos estan
//     descargados y hubo un primer render completo ("fired immediately after
//     all necessary resources have been downloaded and the first visually
//     complete rendering of the map has occurred"), y se emite UNA SOLA VEZ en
//     la vida del mapa: Map#_render solo entra a `this._loaded = true` una vez.
//   - setStyle DESTRUYE todas las fuentes y capas del estilo anterior.
//   - addSource lanza si el id ya existe; addLayer emite 'error'; los dos
//     lanzan "Style is not done loading." si el estilo todavia no cargo.
// ---------------------------------------------------------------------------
const maplibre = vi.hoisted(() => {
  interface RegistroCapa {
    id: string
    type: string
    source: string
    paint?: Record<string, unknown>
    /** Propiedades de layout que el componente fija con setLayoutProperty. */
    layout?: Record<string, unknown>
  }

  class FakeMap {
    opciones: Record<string, unknown>
    handlers: globalThis.Map<string, Array<(ev: unknown) => void>>
    fuentes: globalThis.Map<string, { spec: Record<string, unknown>; datos: unknown }>
    capas: RegistroCapa[]
    controles: Array<{ control: unknown; posicion?: string }>
    cursor: string
    removido: boolean
    /** Estilos pedidos por setStyle, en orden. El del constructor no cuenta. */
    estilos: unknown[]
    /** El estilo vigente ya se parseo: recien ahi se pueden agregar capas. */
    estiloListo: boolean
    /** MapLibre emite 'load' una sola vez por mapa, pase lo que pase despues. */
    loadEmitido: boolean

    constructor(opciones: Record<string, unknown>) {
      this.opciones = opciones
      this.handlers = new globalThis.Map()
      this.fuentes = new globalThis.Map()
      this.capas = []
      this.controles = []
      this.cursor = ''
      this.removido = false
      this.estilos = []
      this.estiloListo = false
      this.loadEmitido = false
      instancias.push(this)
    }

    setStyle(estilo: unknown): FakeMap {
      this.estilos.push(estilo)
      // Cambiar de estilo tira abajo TODO lo que habia montado sobre el
      // anterior. Quien quiera sus datos de vuelta tiene que re-agregarlos.
      this.fuentes.clear()
      this.capas = []
      this.estiloListo = false
      return this
    }

    isStyleLoaded(): boolean {
      return this.estiloListo
    }

    on(tipo: string, capaOListener: unknown, listener?: unknown): FakeMap {
      const esConCapa = typeof capaOListener === 'string'
      const clave = esConCapa ? `${tipo}:${capaOListener as string}` : tipo
      const fn = (esConCapa ? listener : capaOListener) as (ev: unknown) => void
      const existentes = this.handlers.get(clave) ?? []
      existentes.push(fn)
      this.handlers.set(clave, existentes)
      return this
    }

    addSource(id: string, spec: Record<string, unknown>): FakeMap {
      if (!this.estiloListo) throw new Error('Style is not done loading.')
      if (this.fuentes.has(id)) throw new Error(`Source "${id}" already exists.`)
      this.fuentes.set(id, { spec, datos: spec.data })
      return this
    }

    getSource(id: string) {
      const registro = this.fuentes.get(id)
      if (!registro) return undefined
      return {
        setData: (datos: unknown) => {
          registro.datos = datos
        },
      }
    }

    addLayer(capa: RegistroCapa): FakeMap {
      if (!this.estiloListo) throw new Error('Style is not done loading.')
      if (this.getLayer(capa.id)) {
        this.emitir('error', {
          error: new Error(`Layer "${capa.id}" already exists on this map.`),
        })
        return this
      }
      this.capas.push(capa)
      return this
    }

    getLayer(id: string) {
      return this.capas.find((capa) => capa.id === id)
    }

    // MapLibre real LANZA si la capa no existe. El componente siempre consulta
    // getLayer antes de llamar, asi que replicamos ese contrato para que un
    // olvido se note en el test en vez de pasar en silencio.
    setLayoutProperty(id: string, propiedad: string, valor: unknown): FakeMap {
      const capa = this.getLayer(id)
      if (!capa) throw new Error(`Layer "${id}" does not exist in the map's style.`)
      capa.layout = { ...(capa.layout ?? {}), [propiedad]: valor }
      return this
    }

    addControl(control: unknown, posicion?: string): FakeMap {
      this.controles.push({ control, posicion })
      return this
    }

    getCanvas() {
      return { style: { cursor: '' } }
    }

    remove(): void {
      this.removido = true
    }

    /**
     * El estilo vigente termino de parsearse. Es el momento en que MapLibre
     * deja agregar fuentes y capas, y ocurre MUCHO antes de que bajen los
     * tiles del mapa base.
     */
    cargarEstilo(): void {
      this.estiloListo = true
      this.emitir('styledata')
      this.emitir('style.load')
    }

    /**
     * Ademas del estilo, ya bajaron todos los tiles, sprites y glyphs. Esto es
     * lo unico que hace que MapLibre emita 'load', y puede no ocurrir NUNCA si
     * cualquier recurso del mapa base se queda colgado.
     */
    completarRecursos(): void {
      if (this.loadEmitido) return
      this.loadEmitido = true
      this.emitir('load')
    }

    /** Dispara un evento registrado por el componente. */
    emitir(clave: string, evento?: unknown): void {
      for (const handler of this.handlers.get(clave) ?? []) handler(evento)
    }
  }

  class FakePopup {
    lngLat: unknown
    contenido: HTMLElement | null
    agregadoA: unknown
    removido: boolean

    constructor() {
      this.lngLat = null
      this.contenido = null
      this.agregadoA = null
      this.removido = false
      popups.push(this)
    }

    setLngLat(lngLat: unknown): FakePopup {
      this.lngLat = lngLat
      return this
    }

    setDOMContent(el: HTMLElement): FakePopup {
      this.contenido = el
      return this
    }

    addTo(mapa: unknown): FakePopup {
      this.agregadoA = mapa
      return this
    }

    remove(): FakePopup {
      this.removido = true
      return this
    }
  }

  class FakeNavigationControl {}
  class FakeScaleControl {}

  const instancias: FakeMap[] = []
  const popups: FakePopup[] = []
  /** Que URL de worker recibio MapLibre. Se anota al importarse el modulo. */
  const configuracion: { urlWorker?: string } = {}

  return {
    FakeMap,
    FakePopup,
    FakeNavigationControl,
    FakeScaleControl,
    instancias,
    popups,
    configuracion,
  }
})

vi.mock('maplibre-gl', () => ({
  Map: maplibre.FakeMap,
  MapLibreMap: maplibre.FakeMap,
  Popup: maplibre.FakePopup,
  NavigationControl: maplibre.FakeNavigationControl,
  ScaleControl: maplibre.FakeScaleControl,
  setWorkerUrl: (url: string) => {
    maplibre.configuracion.urlWorker = url
  },
}))

// ---------------------------------------------------------------------------
// Datos de apoyo
// ---------------------------------------------------------------------------
function sismo(parcial: Partial<Sismo> = {}): Sismo {
  return {
    id: 1,
    // normalize.ts guarda la hora LOCAL peruana en los campos UTC del Date.
    instante: new Date(Date.UTC(2026, 6, 18, 21, 24, 34)),
    lat: -12.12,
    lon: -75.28,
    profundidadKm: 24,
    magnitud: 5.1,
    referencia: '7 km al S de Chupaca, Chupaca - Junín',
    intensidad: 'IV-V Chupaca',
    ...parcial,
  }
}

function coleccionDistritos(features: FeatureDistrito[]): DistritosFeatureCollection {
  return { type: 'FeatureCollection', features }
}

function distritoFalso(
  nombre: string,
  geometry: FeatureDistrito['geometry'],
): FeatureDistrito {
  return {
    type: 'Feature',
    geometry,
    // Se castea porque este doble solo necesita `nombre`: el resto de
    // PropiedadesDistrito no participa en la clasificacion (a proposito).
    properties: { nombre } as FeatureDistrito['properties'],
  }
}

function ultimoMapa() {
  const mapa = maplibre.instancias.at(-1)
  if (!mapa) throw new Error('el componente no construyo ningun mapa')
  return mapa
}

/** Camino feliz completo: el estilo se parseo Y bajaron todos los recursos. */
function cargarMapa() {
  act(() => {
    const mapa = ultimoMapa()
    mapa.cargarEstilo()
    mapa.completarRecursos()
  })
}

/**
 * Solo el estilo, sin recursos. Es el caso que rompia la pagina: el estilo
 * llega en menos de un segundo, pero si un tile o un sprite del mapa base se
 * cuelga, 'load' no ocurre NUNCA y con el se perdian todos los datos.
 */
function cargarSoloElEstilo() {
  act(() => {
    ultimoMapa().cargarEstilo()
  })
}

beforeEach(() => {
  maplibre.instancias.length = 0
  maplibre.popups.length = 0
})

afterEach(() => {
  // Redundante con el auto-cleanup que engancha `globals: true` en
  // vite.config.ts, y a proposito: llamarlo dos veces es inocuo, pero deja el
  // archivo sano si alguien apaga esa opcion.
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

// La logica pura (radios, formato, geometria, popup, traduccion de errores) se
// prueba en Mapa.logica.test.ts, sin doble de maplibre ni DOM del componente.

// ---------------------------------------------------------------------------
// Componente
// ---------------------------------------------------------------------------
describe('<Mapa />', () => {
  it('monta el mapa con el estilo vectorial gratuito y sin API key en la URL', () => {
    render(<Mapa sismos={[]} cargando={false} error={null} />)

    const opciones = ultimoMapa().opciones
    expect(opciones.style).toBe(ESTILO_MAPA_URL)
    expect(ESTILO_MAPA_URL).not.toMatch(/(api_?key|access_?token|[?&]key=)/i)
    // Politica de uso justo de OSM: prohibido pegarle a los tiles crudos.
    expect(ESTILO_MAPA_URL).not.toContain('tile.openstreetmap.org')
  })

  it('encuadra la vista inicial en un rectangulo centrado en el epicentro', () => {
    render(<Mapa sismos={[]} cargando={false} error={null} />)

    const opciones = ultimoMapa().opciones
    expect(opciones.center).toEqual([EPICENTRO.lon, EPICENTRO.lat])
    expect(opciones.bounds).toEqual(boundsCentradosEnEpicentro(DISTRITOS_GEOJSON))
  })

  it('declara la atribucion obligatoria de OpenStreetMap', () => {
    render(<Mapa sismos={[]} cargando={false} error={null} />)

    const atribucion = JSON.stringify(ultimoMapa().opciones.attributionControl)
    expect(atribucion).toContain('OpenStreetMap')
    expect(atribucion).toContain('openstreetmap.org/copyright')
  })

  it('al cargar el estilo agrega las fuentes de distritos, sismos y epicentro', () => {
    render(<Mapa sismos={[]} cargando={false} error={null} />)
    cargarMapa()

    const mapa = ultimoMapa()
    expect(mapa.fuentes.has('distritos-poligonos')).toBe(true)
    expect(mapa.fuentes.has(ID_FUENTE_SISMOS)).toBe(true)
    expect(mapa.fuentes.has('epicentro')).toBe(true)
    expect(mapa.getLayer(ID_CAPA_REPLICAS)).toBeDefined()
    expect(mapa.getLayer(ID_CAPA_EPICENTRO)).toBeDefined()
  })

  it('dibuja el epicentro por encima de las replicas y con pintado distinto', () => {
    render(<Mapa sismos={[]} cargando={false} error={null} />)
    cargarMapa()

    const mapa = ultimoMapa()
    const ids = mapa.capas.map((capa) => capa.id)
    expect(ids.indexOf(ID_CAPA_EPICENTRO)).toBeGreaterThan(ids.indexOf(ID_CAPA_REPLICAS))

    const epicentro = mapa.getLayer(ID_CAPA_EPICENTRO)
    const replicas = mapa.getLayer(ID_CAPA_REPLICAS)
    expect(epicentro?.paint).not.toEqual(replicas?.paint)
  })

  it('usa el radio calculado por magnitud como radio de circulo de la capa', () => {
    render(<Mapa sismos={[]} cargando={false} error={null} />)
    cargarMapa()

    const replicas = ultimoMapa().getLayer(ID_CAPA_REPLICAS)
    expect(replicas?.paint?.['circle-radius']).toEqual(['get', 'radio'])
  })

  it('vuelca los sismos en la fuente cuando llegan del hook', () => {
    const { rerender } = render(<Mapa sismos={[]} cargando error={null} />)
    cargarMapa()

    rerender(<Mapa sismos={[sismo({ id: 42, magnitud: 3.6 })]} cargando={false} error={null} />)

    const fuente = ultimoMapa().fuentes.get(ID_FUENTE_SISMOS)
    expect(fuente?.datos).toEqual(sismosAGeoJson([sismo({ id: 42, magnitud: 3.6 })]))
  })

  it('avisa mientras carga', () => {
    render(<Mapa sismos={[]} cargando error={null} />)

    expect(screen.getByRole('status')).toHaveTextContent(/cargando/i)
  })

  it('muestra el error del IGP tal cual llega, sin agregarle prefijo tecnico', () => {
    // El mensaje ya viene traducido desde useSismos. Si el componente le
    // antepusiera algo tipo "No se pudo consultar al IGP:", la frase quedaria
    // duplicada y volveria a sonar a consola de desarrollo.
    const mensaje = 'El servicio de sismos del IGP no está disponible en este momento.'
    render(<Mapa sismos={[]} cargando={false} error={mensaje} />)

    expect(screen.getByRole('alert')).toHaveTextContent(mensaje)
    expect(screen.getByRole('alert').textContent).toBe(mensaje)
    expect(maplibre.instancias).toHaveLength(1)
  })

  it('lista aparte los distritos sin geometria y no los manda al mapa', () => {
    const coleccion = coleccionDistritos([
      distritoFalso('Chupuro', null),
      distritoFalso('Viques', {
        type: 'Polygon',
        coordinates: [
          [
            [-75.3, -12.2],
            [-75.2, -12.2],
            [-75.2, -12.1],
            [-75.3, -12.2],
          ],
        ],
      }),
    ])

    render(<Mapa sismos={[]} cargando={false} error={null} distritos={coleccion} />)
    cargarMapa()

    expect(screen.getByText(/sin geometr[ií]a disponible/i)).toBeInTheDocument()
    expect(screen.getByText('Chupuro')).toBeInTheDocument()

    const fuente = ultimoMapa().fuentes.get('distritos-poligonos')
    const datos = fuente?.datos as { features: unknown[] }
    expect(datos.features).toHaveLength(1)
  })

  it('no muestra la lista de faltantes cuando los 7 distritos tienen geometria', () => {
    render(<Mapa sismos={[]} cargando={false} error={null} />)
    cargarMapa()

    expect(screen.queryByText(/sin geometr[ií]a disponible/i)).not.toBeInTheDocument()
  })

  it('abre un popup con fecha y hora, magnitud, profundidad y referencia al clicar un sismo', () => {
    render(<Mapa sismos={[sismo()]} cargando={false} error={null} />)
    cargarMapa()

    act(() => {
      ultimoMapa().emitir(`click:${ID_CAPA_REPLICAS}`, {
        lngLat: { lng: -75.28, lat: -12.12 },
        features: [
          {
            properties: {
              fechaHora: '18/07/2026, 21:24:34',
              magnitud: 5.1,
              profundidadKm: 24,
              referencia: '7 km al S de Chupaca, Chupaca - Junín',
            },
          },
        ],
      })
    })

    const popup = maplibre.popups.at(-1)
    expect(popup).toBeDefined()
    const texto = popup?.contenido?.textContent ?? ''
    expect(texto).toContain('18/07/2026, 21:24:34')
    expect(texto).toContain('5.1')
    expect(texto).toContain('24')
    expect(texto).toContain('7 km al S de Chupaca, Chupaca - Junín')
  })

  it('dibuja los DOS epicentros: el revisado y el preliminar de la prensa', () => {
    // La API del IGP devuelve el evento principal con su solucion preliminar,
    // asi que su circulo YA aparece a ~7 km del anillo revisado. Ocultar el
    // marcador preliminar no oculta la discrepancia: la deja sin explicar.
    render(<Mapa sismos={[]} cargando={false} error={null} />)
    cargarMapa()

    const mapa = ultimoMapa()
    const revisado = mapa.fuentes.get(ID_FUENTE_EPICENTRO)?.datos as ColeccionPuntos
    const preliminar = mapa.fuentes.get(ID_FUENTE_EPICENTRO_PRELIMINAR)?.datos as ColeccionPuntos

    expect(revisado.features[0].geometry.coordinates).toEqual([EPICENTRO.lon, EPICENTRO.lat])
    expect(preliminar.features[0].geometry.coordinates).toEqual([
      EPICENTRO_PRELIMINAR.lon,
      EPICENTRO_PRELIMINAR.lat,
    ])
  })

  it('pone el epicentro revisado POR ENCIMA del preliminar y con pintado distinto', () => {
    render(<Mapa sismos={[]} cargando={false} error={null} />)
    cargarMapa()

    const mapa = ultimoMapa()
    const ids = mapa.capas.map((capa) => capa.id)
    expect(ids.indexOf(ID_CAPA_EPICENTRO)).toBeGreaterThan(
      ids.indexOf(ID_CAPA_EPICENTRO_PRELIMINAR),
    )

    const revisado = mapa.getLayer(ID_CAPA_EPICENTRO)
    const preliminar = mapa.getLayer(ID_CAPA_EPICENTRO_PRELIMINAR)
    expect(preliminar?.paint).not.toEqual(revisado?.paint)
  })

  it('nombra los dos epicentros en la leyenda, para que se puedan distinguir', () => {
    render(<Mapa sismos={[]} cargando={false} error={null} />)

    expect(screen.getByText(/epicentro.*revisad/i)).toBeInTheDocument()
    expect(screen.getByText(/epicentro preliminar/i)).toBeInTheDocument()
  })

  it('destruye el mapa al desmontar para no filtrar el contexto WebGL', () => {
    const { unmount } = render(<Mapa sismos={[]} cargando={false} error={null} />)
    const mapa = ultimoMapa()

    unmount()

    expect(mapa.removido).toBe(true)
  })
})

// ---------------------------------------------------------------------------
// Leyenda interactiva
//
// Cada grupo de la leyenda es una casilla operable por teclado y anunciada por
// el lector de pantalla ("Sismo de la secuencia, casilla, marcada"): marcada =
// capa visible, desmarcada = capa oculta via setLayoutProperty. La eleccion
// tiene que sobrevivir a un cambio de estilo, porque setStyle recrea las capas
// siempre visibles.
// ---------------------------------------------------------------------------
describe('<Mapa /> leyenda interactiva', () => {
  it('presenta cada grupo como una casilla marcada por defecto', () => {
    render(<Mapa sismos={[]} cargando={false} error={null} mostrarReportesMuestra={false} />)

    const casillas = screen.getAllByRole('checkbox')
    expect(casillas).toHaveLength(4)
    for (const casilla of casillas) expect(casilla).toBeChecked()
  })

  it('la casilla lleva por nombre accesible la etiqueta de su grupo', () => {
    render(<Mapa sismos={[]} cargando={false} error={null} mostrarReportesMuestra={false} />)

    expect(screen.getByRole('checkbox', { name: /sismo de la secuencia/i })).toBeInTheDocument()
    expect(
      screen.getByRole('checkbox', { name: /distrito en estado de emergencia/i }),
    ).toBeInTheDocument()
  })

  it('deja todas las capas visibles mientras nadie toca la leyenda', () => {
    render(<Mapa sismos={[]} cargando={false} error={null} mostrarReportesMuestra={false} />)
    cargarMapa()

    const mapa = ultimoMapa()
    expect(mapa.getLayer(ID_CAPA_REPLICAS)?.layout?.visibility).toBe('visible')
    expect(mapa.getLayer(ID_CAPA_EPICENTRO)?.layout?.visibility).toBe('visible')
  })

  it('al desmarcar un grupo oculta su capa en el mapa', () => {
    render(<Mapa sismos={[sismo()]} cargando={false} error={null} mostrarReportesMuestra={false} />)
    cargarMapa()

    const casilla = screen.getByRole('checkbox', { name: /sismo de la secuencia/i })
    fireEvent.click(casilla)

    expect(casilla).not.toBeChecked()
    expect(ultimoMapa().getLayer(ID_CAPA_REPLICAS)?.layout?.visibility).toBe('none')
  })

  it('al volver a marcarlo lo vuelve a mostrar', () => {
    render(<Mapa sismos={[sismo()]} cargando={false} error={null} mostrarReportesMuestra={false} />)
    cargarMapa()

    const casilla = screen.getByRole('checkbox', { name: /sismo de la secuencia/i })
    fireEvent.click(casilla)
    fireEvent.click(casilla)

    expect(casilla).toBeChecked()
    expect(ultimoMapa().getLayer(ID_CAPA_REPLICAS)?.layout?.visibility).toBe('visible')
  })

  it('el grupo de distritos apaga sus TRES capas de una sola vez', () => {
    render(<Mapa sismos={[]} cargando={false} error={null} mostrarReportesMuestra={false} />)
    cargarMapa()

    fireEvent.click(screen.getByRole('checkbox', { name: /distrito en estado de emergencia/i }))

    const mapa = ultimoMapa()
    for (const id of [ID_CAPA_DISTRITOS_RELLENO, ID_CAPA_DISTRITOS_BORDE, ID_CAPA_DISTRITOS_PUNTO]) {
      expect(mapa.getLayer(id)?.layout?.visibility).toBe('none')
    }
  })

  it('mantiene un grupo oculto tras caer al mapa de respaldo', () => {
    // setStyle destruye y recrea las capas SIEMPRE visibles. Sin re-aplicar la
    // eleccion, un grupo que el usuario apago reaparaceria al cambiar de estilo.
    vi.useFakeTimers()
    render(<Mapa sismos={[sismo()]} cargando={false} error={null} mostrarReportesMuestra={false} />)
    cargarSoloElEstilo()

    fireEvent.click(screen.getByRole('checkbox', { name: /sismo de la secuencia/i }))
    expect(ultimoMapa().getLayer(ID_CAPA_REPLICAS)?.layout?.visibility).toBe('none')

    act(() => {
      vi.advanceTimersByTime(MS_ESPERA_MAPA_BASE)
    })
    cargarSoloElEstilo()

    const capa = ultimoMapa().getLayer(ID_CAPA_REPLICAS)
    expect(capa).toBeDefined()
    expect(capa?.layout?.visibility).toBe('none')
  })

  it('con el prototipo encendido, la capa de muestra tambien es una casilla', () => {
    render(<Mapa sismos={[]} cargando={false} error={null} mostrarReportesMuestra />)

    expect(screen.getAllByRole('checkbox')).toHaveLength(5)
    expect(screen.getByRole('checkbox', { name: /reporte de muestra/i })).toBeChecked()
  })
})

// ---------------------------------------------------------------------------
// Los datos no dependen de que el mapa base termine de cargar
//
// BUG DE PRODUCCION: todo el addSource/addLayer colgaba de 'load', que MapLibre
// emite recien "after all necessary resources have been downloaded and the
// first visually complete rendering of the map has occurred". Es el evento MAS
// restrictivo de la libreria: si un solo tile, sprite o glyph del mapa base se
// cuelga, 'load' no se emite NUNCA y la pagina se queda sin distritos, sin
// epicentro y sin sismos, para siempre.
//
// El evento correcto es 'style.load', que se emite en cuanto el estilo esta
// parseado -"after all necessary resources referenced by the style have been
// REQUESTED"- y ademas se vuelve a emitir despues de cada setStyle.
// ---------------------------------------------------------------------------
describe('<Mapa /> con el mapa base a medio cargar', () => {
  it('dibuja los datos apenas el estilo esta listo, sin esperar a los tiles', () => {
    render(<Mapa sismos={[sismo()]} cargando={false} error={null} />)

    // Llega el estilo, NO los recursos: 'load' nunca se emite.
    cargarSoloElEstilo()

    const mapa = ultimoMapa()
    expect(mapa.fuentes.has(ID_FUENTE_DISTRITOS_POLIGONO)).toBe(true)
    expect(mapa.fuentes.has(ID_FUENTE_SISMOS)).toBe(true)
    expect(mapa.fuentes.has(ID_FUENTE_EPICENTRO)).toBe(true)
    expect(mapa.getLayer(ID_CAPA_REPLICAS)).toBeDefined()
    expect(mapa.getLayer(ID_CAPA_EPICENTRO)).toBeDefined()
  })

  it('vuelca los sismos aunque el mapa base nunca termine de cargar', () => {
    const { rerender } = render(<Mapa sismos={[]} cargando error={null} />)
    cargarSoloElEstilo()

    rerender(<Mapa sismos={[sismo({ id: 7, magnitud: 4.2 })]} cargando={false} error={null} />)

    const fuente = ultimoMapa().fuentes.get(ID_FUENTE_SISMOS)
    expect(fuente?.datos).toEqual(sismosAGeoJson([sismo({ id: 7, magnitud: 4.2 })]))
  })

  it('no duplica fuentes ni capas si el estilo se vuelve a emitir', () => {
    // 'styledata' se dispara muchas veces (tambien al llegar cada tile) y
    // addSource LANZA si el id ya existe. El registro tiene que ser idempotente.
    render(<Mapa sismos={[]} cargando={false} error={null} />)

    expect(() => {
      cargarSoloElEstilo()
      cargarSoloElEstilo()
      cargarMapa()
    }).not.toThrow()

    const mapa = ultimoMapa()
    const idsCapas = mapa.capas.map((capa) => capa.id)
    expect(new Set(idsCapas).size).toBe(idsCapas.length)
    expect(idsCapas.filter((id) => id === ID_CAPA_REPLICAS)).toHaveLength(1)
  })

  it('le dice a MapLibre donde vive su worker', () => {
    // Sin esto el worker da 404 bajo Vite: `defaultWorkerUrl()` lo deriva de
    // `import.meta.url`, que apunta al bundle pre-empaquetado en .vite/deps,
    // donde el archivo del worker no existe. Y sin worker no se tesela NADA:
    // ni el GeoJSON de los datos ni los tiles del mapa base.
    expect(maplibre.configuracion.urlWorker).toBeTruthy()
  })
})

// ---------------------------------------------------------------------------
// El mapa base no llega (A2)
//
// MapLibre solo emite 'load' cuando termino de cargar el ESTILO. Si
// OpenFreeMap no responde -servicio "as-is", sin SLA, o simplemente sin señal-
// 'load' no ocurre nunca, y con el todo `addSource`/`addLayer` que vive dentro.
// Resultado: rectangulo gris, sin distritos y sin sismos. En una pagina sobre
// un desastre el dato importa mas que las calles del fondo.
// ---------------------------------------------------------------------------
describe('<Mapa /> cuando el mapa base no llega', () => {
  it('no dibuja ninguna capa mientras el estilo remoto no conteste', () => {
    vi.useFakeTimers()
    render(<Mapa sismos={[sismo()]} cargando={false} error={null} />)

    // Este es el estado que el usuario veia para siempre cuando OpenFreeMap no
    // respondia: un rectangulo gris, sin distritos y sin sismos.
    expect(ultimoMapa().capas).toHaveLength(0)
  })

  it('cambia al estilo local de respaldo si el estilo remoto no llega a tiempo', () => {
    vi.useFakeTimers()
    render(<Mapa sismos={[]} cargando={false} error={null} />)

    // No se emite 'load': el estilo remoto nunca contesta.
    act(() => {
      vi.advanceTimersByTime(MS_ESPERA_MAPA_BASE)
    })

    expect(ultimoMapa().estilos).toEqual([ESTILO_RESPALDO])
  })

  it('no cambia de estilo ANTES de que se cumpla el plazo', () => {
    vi.useFakeTimers()
    render(<Mapa sismos={[]} cargando={false} error={null} />)

    act(() => {
      vi.advanceTimersByTime(MS_ESPERA_MAPA_BASE - 1)
    })

    expect(ultimoMapa().estilos).toHaveLength(0)
  })

  it('dibuja distritos, sismos y epicentro sobre el estilo de respaldo', () => {
    vi.useFakeTimers()
    render(<Mapa sismos={[sismo()]} cargando={false} error={null} />)

    act(() => {
      vi.advanceTimersByTime(MS_ESPERA_MAPA_BASE)
    })
    // El respaldo es un estilo local: se parsea al instante y no tiene tiles ni
    // sprites que esperar. Con que emita 'style.load' alcanza para montar los
    // datos; exigir 'load' seria volver al bug.
    cargarSoloElEstilo()

    const mapa = ultimoMapa()
    expect(mapa.fuentes.has(ID_FUENTE_DISTRITOS_POLIGONO)).toBe(true)
    expect(mapa.fuentes.has(ID_FUENTE_SISMOS)).toBe(true)
    expect(mapa.fuentes.has(ID_FUENTE_EPICENTRO)).toBe(true)
    expect(mapa.fuentes.has(ID_FUENTE_EPICENTRO_PRELIMINAR)).toBe(true)
    expect(mapa.getLayer(ID_CAPA_REPLICAS)).toBeDefined()
    expect(mapa.getLayer(ID_CAPA_EPICENTRO)).toBeDefined()
    expect(mapa.fuentes.get(ID_FUENTE_SISMOS)?.datos).toEqual(sismosAGeoJson([sismo()]))
  })

  it('re-monta los datos que el cambio de estilo se llevo por delante', () => {
    // setStyle destruye TODAS las fuentes y capas del estilo anterior. Si el
    // estilo remoto alcanzo a cargar antes del plazo, los datos ya estaban
    // montados y el respaldo se los lleva: hay que volver a ponerlos.
    vi.useFakeTimers()
    render(<Mapa sismos={[sismo()]} cargando={false} error={null} />)
    cargarSoloElEstilo()
    expect(ultimoMapa().fuentes.has(ID_FUENTE_DISTRITOS_POLIGONO)).toBe(true)

    act(() => {
      vi.advanceTimersByTime(MS_ESPERA_MAPA_BASE)
    })
    cargarSoloElEstilo()

    const mapa = ultimoMapa()
    expect(mapa.fuentes.has(ID_FUENTE_DISTRITOS_POLIGONO)).toBe(true)
    expect(mapa.getLayer(ID_CAPA_REPLICAS)).toBeDefined()
  })

  it('sigue sincronizando los sismos despues de cambiar de estilo', () => {
    // El efecto de setData busca la fuente con getSource. Si el cambio de
    // estilo la destruyo y nadie la repuso, getSource devuelve undefined y los
    // sismos nuevos se pierden EN SILENCIO.
    vi.useFakeTimers()
    const { rerender } = render(<Mapa sismos={[]} cargando error={null} />)
    cargarSoloElEstilo()

    act(() => {
      vi.advanceTimersByTime(MS_ESPERA_MAPA_BASE)
    })
    cargarSoloElEstilo()

    rerender(<Mapa sismos={[sismo({ id: 99, magnitud: 5 })]} cargando={false} error={null} />)

    expect(ultimoMapa().fuentes.get(ID_FUENTE_SISMOS)?.datos).toEqual(
      sismosAGeoJson([sismo({ id: 99, magnitud: 5 })]),
    )
  })

  it('avisa en pantalla que el mapa base no se pudo cargar, y que los datos siguen', () => {
    vi.useFakeTimers()
    render(<Mapa sismos={[]} cargando={false} error={null} />)

    act(() => {
      vi.advanceTimersByTime(MS_ESPERA_MAPA_BASE)
    })
    cargarSoloElEstilo()

    // La promesa "los datos se siguen mostrando" solo se hace cuando ya es
    // verdad: con las capas montadas sobre el estilo de respaldo.
    expect(screen.getByRole('alert')).toHaveTextContent(MENSAJES_ERROR_MAPA['mapa-base'])
    expect(ultimoMapa().fuentes.has(ID_FUENTE_DISTRITOS_POLIGONO)).toBe(true)
  })

  it('no promete datos que todavia no dibujo', () => {
    // Entre que se cumple el plazo y que el respaldo termina de cargar no hay
    // ni una capa en pantalla. Decir ahi "los sismos se siguen mostrando"
    // seria exactamente la mentira que reporto el usuario.
    vi.useFakeTimers()
    render(<Mapa sismos={[]} cargando={false} error={null} />)

    act(() => {
      vi.advanceTimersByTime(MS_ESPERA_MAPA_BASE)
    })

    const texto = screen.getByRole('alert').textContent ?? ''
    expect(texto).toBe(AVISO_MAPA_BASE_SIN_DATOS)
    expect(texto).not.toBe(MENSAJES_ERROR_MAPA['mapa-base'])
    expect(ultimoMapa().capas).toHaveLength(0)
  })

  it('NO cambia de estilo ni avisa nada si el mapa base cargo a tiempo', () => {
    vi.useFakeTimers()
    render(<Mapa sismos={[]} cargando={false} error={null} />)
    cargarMapa()

    act(() => {
      vi.advanceTimersByTime(60_000)
    })

    expect(ultimoMapa().estilos).toHaveLength(0)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('no deja el temporizador vivo despues de desmontar', () => {
    vi.useFakeTimers()
    const { unmount } = render(<Mapa sismos={[]} cargando={false} error={null} />)
    const mapa = ultimoMapa()

    unmount()
    act(() => {
      vi.advanceTimersByTime(60_000)
    })

    expect(mapa.estilos).toHaveLength(0)
  })
})

// ---------------------------------------------------------------------------
// Datos incompletos del IGP
//
// ArcGIS pagina en silencio. Pintar una lista recortada como si fuera el total
// hace que alguien cuente los circulos del mapa y saque una conclusion falsa
// sobre cuanta actividad hubo.
// ---------------------------------------------------------------------------
describe('<Mapa /> con datos incompletos del IGP', () => {
  it('advierte visiblemente que faltan sismos', () => {
    render(<Mapa sismos={[sismo()]} cargando={false} error={null} truncado />)

    expect(screen.getByRole('alert')).toHaveTextContent(AVISO_DATOS_TRUNCADOS)
  })

  it('dibuja igual los sismos que SI llegaron: incompleto no es inservible', () => {
    render(<Mapa sismos={[sismo()]} cargando={false} error={null} truncado />)
    cargarMapa()

    const fuente = ultimoMapa().fuentes.get(ID_FUENTE_SISMOS)
    expect(fuente?.datos).toEqual(sismosAGeoJson([sismo()]))
  })

  it('no advierte nada cuando la lista vino completa', () => {
    render(<Mapa sismos={[sismo()]} cargando={false} error={null} truncado={false} />)

    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('por omision asume lista completa y no inventa una advertencia', () => {
    render(<Mapa sismos={[sismo()]} cargando={false} error={null} />)

    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('convive con el error del mapa: los dos avisos se leen a la vez', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    render(<Mapa sismos={[sismo()]} cargando={false} error={null} truncado />)

    act(() => {
      ultimoMapa().emitir('error', { error: new Error('Failed to fetch style') })
    })

    const texto = screen.getByRole('alert').textContent ?? ''
    expect(texto).toContain(AVISO_DATOS_TRUNCADOS)
    expect(texto).toContain(MENSAJES_ERROR_MAPA['mapa-base'])
  })
})

// ---------------------------------------------------------------------------
// Errores de MapLibre (A3)
// ---------------------------------------------------------------------------
describe('<Mapa /> errores de MapLibre', () => {
  it('engancha el evento "error" del mapa', () => {
    render(<Mapa sismos={[]} cargando={false} error={null} />)

    expect(ultimoMapa().handlers.has('error')).toBe(true)
  })

  it('muestra el fallo del mapa en pantalla, no solo en consola', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    render(<Mapa sismos={[]} cargando={false} error={null} />)

    act(() => {
      ultimoMapa().emitir('error', { error: new Error('Failed to fetch style') })
    })

    expect(screen.getByRole('alert')).toBeInTheDocument()
  })

  it('no filtra a pantalla el texto crudo del error de MapLibre', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    render(<Mapa sismos={[]} cargando={false} error={null} />)

    act(() => {
      ultimoMapa().emitir('error', { error: new Error('AJAXError: Not Found (404)') })
    })

    const texto = screen.getByRole('alert').textContent ?? ''
    expect(texto).not.toContain('AJAXError')
    expect(texto).not.toContain('404')
  })

  it('deja el detalle tecnico del error en consola', () => {
    const consola = vi.spyOn(console, 'error').mockImplementation(() => {})
    const motivo = new Error('AJAXError: Not Found (404)')
    render(<Mapa sismos={[]} cargando={false} error={null} />)

    act(() => {
      ultimoMapa().emitir('error', { error: motivo })
    })

    expect(consola).toHaveBeenCalledWith(expect.stringContaining('MapLibre'), motivo)
  })

  it('distingue un fallo de WebGL, que no se arregla recargando', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    render(<Mapa sismos={[]} cargando={false} error={null} />)

    act(() => {
      ultimoMapa().emitir('error', {
        error: new Error('Failed to initialize WebGL context'),
      })
    })

    expect(screen.getByRole('alert')).toHaveTextContent(/navegador/i)
  })

  it('convive con el error del IGP: los dos avisos se leen a la vez', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    render(
      <Mapa
        sismos={[]}
        cargando={false}
        error="El servicio de sismos del IGP no está disponible en este momento."
      />,
    )

    act(() => {
      ultimoMapa().emitir('error', { error: new Error('Failed to fetch style') })
    })

    const texto = screen.getByRole('alert').textContent ?? ''
    expect(texto).toContain('servicio de sismos del IGP')
    expect(texto).toMatch(/mapa/i)
  })
})

// ---------------------------------------------------------------------------
// PROTOTIPO: reportes ciudadanos con foto (datos ficticios)
//
// Capa de MAQUETA. Los 8 reportes son inventados y existen solo para poder
// mirar como se veria el mapa con puntos que llevan foto. Ver src/muestra/.
//
// El bloque que de verdad importa es el de mas abajo, "con el interruptor
// APAGADO": es el que impide que unos datos inventados sobre un desastre con 5
// personas fallecidas terminen publicados como si fueran reportes de vecinos.
// ---------------------------------------------------------------------------
describe('<Mapa /> con el prototipo de reportes ENCENDIDO', () => {
  it('monta la fuente y la capa de reportes de muestra', () => {
    render(<Mapa sismos={[]} cargando={false} error={null} mostrarReportesMuestra />)
    cargarMapa()

    const mapa = ultimoMapa()
    expect(mapa.fuentes.has(ID_FUENTE_REPORTES_MUESTRA)).toBe(true)
    expect(mapa.getLayer(ID_CAPA_REPORTES_MUESTRA)).toBeDefined()
  })

  it('carga los 8 reportes de muestra en la fuente', () => {
    render(<Mapa sismos={[]} cargando={false} error={null} mostrarReportesMuestra />)
    cargarMapa()

    const fuente = ultimoMapa().fuentes.get(ID_FUENTE_REPORTES_MUESTRA)
    expect(fuente?.datos).toEqual(reportesMuestraAGeoJson(REPORTES_MUESTRA))
  })

  it('muestra un banner permanente que avisa que son datos ficticios', () => {
    render(<Mapa sismos={[]} cargando={false} error={null} mostrarReportesMuestra />)

    expect(screen.getByText(AVISO_MODO_PROTOTIPO)).toBeInTheDocument()
  })

  it('pinta la capa de muestra DISTINTA de los sismos y de los epicentros', () => {
    // Si lo ficticio se pareciera a lo real, el prototipo enseñaria una mentira
    // sobre como se ve el mapa. Se distingue por color (cian, fuera de la
    // familia cromatica de los datos reales) y por acabado (es el unico punto
    // opaco y con borde blanco solido).
    render(<Mapa sismos={[]} cargando={false} error={null} mostrarReportesMuestra />)
    cargarMapa()

    const mapa = ultimoMapa()
    const muestra = mapa.getLayer(ID_CAPA_REPORTES_MUESTRA)

    expect(muestra?.paint).not.toEqual(mapa.getLayer(ID_CAPA_REPLICAS)?.paint)
    expect(muestra?.paint).not.toEqual(mapa.getLayer(ID_CAPA_EPICENTRO)?.paint)
    expect(muestra?.paint).not.toEqual(mapa.getLayer(ID_CAPA_EPICENTRO_PRELIMINAR)?.paint)
  })

  it('nombra la capa de muestra en la leyenda, y la declara ficticia ahi tambien', () => {
    render(<Mapa sismos={[]} cargando={false} error={null} mostrarReportesMuestra />)

    expect(screen.getByText(/reporte de muestra \(fictici/i)).toBeInTheDocument()
  })

  it('abre un popup con miniatura, descripcion, fecha y distintivo de ficticio', () => {
    render(<Mapa sismos={[]} cargando={false} error={null} mostrarReportesMuestra />)
    cargarMapa()

    act(() => {
      ultimoMapa().emitir(`click:${ID_CAPA_REPORTES_MUESTRA}`, {
        lngLat: { lng: -75.3376, lat: -12.08542 },
        features: [
          {
            properties: {
              ficticio: true,
              id: 'ficticio-01',
              descripcion: 'Vía con grietas',
              fecha: '2026-07-19',
              fechaLegible: '19/07/2026',
              foto: '/muestra-01.svg',
            },
          },
        ],
      })
    })

    const popup = maplibre.popups.at(-1)
    const contenido = popup?.contenido
    expect(contenido?.querySelector('img')?.getAttribute('src')).toBe('/muestra-01.svg')

    const texto = contenido?.textContent ?? ''
    expect(texto).toContain('Vía con grietas')
    expect(texto).toContain('19/07/2026')
    expect(texto).toContain(TEXTO_MARCA_AGUA)
  })

  it('repone la capa de muestra despues de un cambio de estilo', () => {
    // setStyle destruye TODAS las fuentes y capas. La de muestra se monta desde
    // el mismo montarCapasDeDatos idempotente que el resto, asi que vuelve sola.
    vi.useFakeTimers()
    render(<Mapa sismos={[]} cargando={false} error={null} mostrarReportesMuestra />)
    cargarSoloElEstilo()

    act(() => {
      vi.advanceTimersByTime(MS_ESPERA_MAPA_BASE)
    })
    cargarSoloElEstilo()

    const mapa = ultimoMapa()
    expect(mapa.fuentes.has(ID_FUENTE_REPORTES_MUESTRA)).toBe(true)
    expect(mapa.getLayer(ID_CAPA_REPORTES_MUESTRA)).toBeDefined()
  })

  it('no duplica la capa de muestra si el estilo se vuelve a emitir', () => {
    render(<Mapa sismos={[]} cargando={false} error={null} mostrarReportesMuestra />)

    expect(() => {
      cargarSoloElEstilo()
      cargarSoloElEstilo()
    }).not.toThrow()

    const ids = ultimoMapa().capas.map((capa) => capa.id)
    expect(ids.filter((id) => id === ID_CAPA_REPORTES_MUESTRA)).toHaveLength(1)
  })

  it('dibuja los reportes de muestra POR ENCIMA de los distritos', () => {
    render(<Mapa sismos={[]} cargando={false} error={null} mostrarReportesMuestra />)
    cargarMapa()

    const ids = ultimoMapa().capas.map((capa) => capa.id)
    expect(ids.indexOf(ID_CAPA_REPORTES_MUESTRA)).toBeGreaterThan(ids.indexOf('distritos-relleno'))
  })
})

// ---------------------------------------------------------------------------
// EL TEST QUE IMPIDE QUE ESTO SE PUBLIQUE POR ACCIDENTE
//
// Con el interruptor apagado -que es lo que pasa en cualquier build de
// produccion- no debe quedar NI UN rastro de los datos ficticios: ni fuente, ni
// capa, ni handler, ni una palabra en el DOM.
//
// No alcanza con comprobar que la capa no esta: se barren TODAS las fuentes del
// mapa buscando los ids, las descripciones y las coordenadas de los 8 reportes.
// Si alguien manana los cuela por otra capa "para probar", esto se pone rojo.
// ---------------------------------------------------------------------------
describe('<Mapa /> con el interruptor de prototipo APAGADO', () => {
  it('no monta la fuente de reportes de muestra', () => {
    render(<Mapa sismos={[]} cargando={false} error={null} mostrarReportesMuestra={false} />)
    cargarMapa()

    expect(ultimoMapa().fuentes.has(ID_FUENTE_REPORTES_MUESTRA)).toBe(false)
  })

  it('no monta la capa de reportes de muestra', () => {
    render(<Mapa sismos={[]} cargando={false} error={null} mostrarReportesMuestra={false} />)
    cargarMapa()

    expect(ultimoMapa().getLayer(ID_CAPA_REPORTES_MUESTRA)).toBeUndefined()
  })

  it('NO deja ni un solo reporte ficticio en NINGUNA fuente del mapa', () => {
    render(<Mapa sismos={[sismo()]} cargando={false} error={null} mostrarReportesMuestra={false} />)
    cargarMapa()

    const todasLasFuentes = JSON.stringify([...ultimoMapa().fuentes.values()])

    for (const reporte of REPORTES_MUESTRA) {
      expect(todasLasFuentes, `se filtro el id de ${reporte.id}`).not.toContain(reporte.id)
      expect(todasLasFuentes, `se filtro la descripcion de ${reporte.id}`).not.toContain(
        reporte.descripcion,
      )
      // El PAR completo, tal como lo serializaria `coordinates`. Buscar cada
      // numero por separado daba falso positivo: los puntos de muestra caen
      // DENTRO de los distritos, asi que "-12.0843" aparece como prefijo de
      // vertices reales del borde de Ahuac. El par exacto no puede aparecer
      // por casualidad; si aparece, es que se colo el reporte.
      expect(
        todasLasFuentes,
        `se filtraron las coordenadas de ${reporte.id}`,
      ).not.toContain(JSON.stringify([reporte.lon, reporte.lat]))
    }
  })

  it('no escribe el banner de prototipo en la pagina', () => {
    render(<Mapa sismos={[]} cargando={false} error={null} mostrarReportesMuestra={false} />)

    expect(screen.queryByText(AVISO_MODO_PROTOTIPO)).not.toBeInTheDocument()
  })

  it('no deja la marca "MUESTRA FICTICIA" en ninguna parte del DOM', () => {
    render(<Mapa sismos={[]} cargando={false} error={null} mostrarReportesMuestra={false} />)
    cargarMapa()

    expect(document.body.textContent ?? '').not.toContain(TEXTO_MARCA_AGUA)
  })

  it('no nombra la capa de muestra en la leyenda', () => {
    render(<Mapa sismos={[]} cargando={false} error={null} mostrarReportesMuestra={false} />)

    expect(screen.queryByText(/reporte de muestra/i)).not.toBeInTheDocument()
  })

  it('ni siquiera engancha el click de esa capa', () => {
    render(<Mapa sismos={[]} cargando={false} error={null} mostrarReportesMuestra={false} />)
    cargarMapa()

    expect(ultimoMapa().handlers.has(`click:${ID_CAPA_REPORTES_MUESTRA}`)).toBe(false)
  })

  it('sigue dibujando TODOS los datos reales: apagar la maqueta no rompe nada', () => {
    render(<Mapa sismos={[sismo()]} cargando={false} error={null} mostrarReportesMuestra={false} />)
    cargarMapa()

    const mapa = ultimoMapa()
    expect(mapa.fuentes.has(ID_FUENTE_DISTRITOS_POLIGONO)).toBe(true)
    expect(mapa.fuentes.has(ID_FUENTE_EPICENTRO)).toBe(true)
    expect(mapa.fuentes.has(ID_FUENTE_EPICENTRO_PRELIMINAR)).toBe(true)
    expect(mapa.fuentes.get(ID_FUENTE_SISMOS)?.datos).toEqual(sismosAGeoJson([sismo()]))
  })

  it('tampoco los monta sobre el estilo de respaldo', () => {
    // El respaldo re-monta las capas desde cero. Es otro camino de codigo, y
    // por lo tanto otra oportunidad de que lo ficticio se cuele.
    vi.useFakeTimers()
    render(<Mapa sismos={[]} cargando={false} error={null} mostrarReportesMuestra={false} />)

    act(() => {
      vi.advanceTimersByTime(MS_ESPERA_MAPA_BASE)
    })
    cargarSoloElEstilo()

    expect(ultimoMapa().fuentes.has(ID_FUENTE_REPORTES_MUESTRA)).toBe(false)
    expect(ultimoMapa().getLayer(ID_CAPA_REPORTES_MUESTRA)).toBeUndefined()
  })
})

// ---------------------------------------------------------------------------
// La invariante: capa y banner son el MISMO booleano
//
// Una capa de puntos ficticios sin el aviso arriba es exactamente el escenario
// que hay que evitar: alguien saca una captura y lo comparte como si fuera
// real. Por eso los dos cuelgan de la misma prop, en el mismo componente, y no
// de dos decisiones separadas que puedan desincronizarse.
// ---------------------------------------------------------------------------
describe('<Mapa />: capa ficticia y aviso van siempre juntos', () => {
  it.each([true, false])('con mostrarReportesMuestra=%s, capa y banner coinciden', (activa) => {
    render(<Mapa sismos={[]} cargando={false} error={null} mostrarReportesMuestra={activa} />)
    cargarMapa()

    const hayCapa = ultimoMapa().getLayer(ID_CAPA_REPORTES_MUESTRA) !== undefined
    const hayBanner = screen.queryByText(AVISO_MODO_PROTOTIPO) !== null

    expect(hayCapa).toBe(activa)
    expect(hayBanner).toBe(hayCapa)
  })
})
