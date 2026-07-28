import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, act, cleanup } from '@testing-library/react'
import { DISTRITOS_GEOJSON } from '../data/distritos'
import type { DistritosFeatureCollection, FeatureDistrito } from '../data/distritos'
import type { Sismo } from '../lib/igp/types'
import Mapa, {
  EPICENTRO,
  ESTILO_MAPA_URL,
  ID_CAPA_EPICENTRO,
  ID_CAPA_REPLICAS,
  ID_FUENTE_SISMOS,
  boundsCentradosEnEpicentro,
  clasificarDistritos,
  crearContenidoPopup,
  formatearInstante,
  radioPorMagnitud,
  sismosAGeoJson,
} from './Mapa'

// ---------------------------------------------------------------------------
// Doble de prueba de maplibre-gl.
// En jsdom no hay WebGL, asi que la libreria real no puede montarse. El doble
// registra lo que el componente le PIDE al mapa (opciones, fuentes, capas,
// handlers) para poder afirmar sobre la logica, que es lo unico nuestro.
// ---------------------------------------------------------------------------
const maplibre = vi.hoisted(() => {
  interface RegistroCapa {
    id: string
    type: string
    source: string
    paint?: Record<string, unknown>
  }

  class FakeMap {
    opciones: Record<string, unknown>
    handlers: globalThis.Map<string, Array<(ev: unknown) => void>>
    fuentes: globalThis.Map<string, { spec: Record<string, unknown>; datos: unknown }>
    capas: RegistroCapa[]
    controles: Array<{ control: unknown; posicion?: string }>
    cursor: string
    removido: boolean

    constructor(opciones: Record<string, unknown>) {
      this.opciones = opciones
      this.handlers = new globalThis.Map()
      this.fuentes = new globalThis.Map()
      this.capas = []
      this.controles = []
      this.cursor = ''
      this.removido = false
      instancias.push(this)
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
      this.capas.push(capa)
      return this
    }

    getLayer(id: string) {
      return this.capas.find((capa) => capa.id === id)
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

  return { FakeMap, FakePopup, FakeNavigationControl, FakeScaleControl, instancias, popups }
})

vi.mock('maplibre-gl', () => ({
  Map: maplibre.FakeMap,
  MapLibreMap: maplibre.FakeMap,
  Popup: maplibre.FakePopup,
  NavigationControl: maplibre.FakeNavigationControl,
  ScaleControl: maplibre.FakeScaleControl,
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

function cargarMapa() {
  act(() => {
    ultimoMapa().emitir('load')
  })
}

beforeEach(() => {
  maplibre.instancias.length = 0
  maplibre.popups.length = 0
})

afterEach(() => {
  // El auto-cleanup de Testing Library solo se engancha si vitest corre con
  // `globals: true`, y este proyecto NO lo usa. Sin este cleanup manual el DOM
  // se acumula entre tests y los queries encuentran restos del test anterior.
  cleanup()
  vi.restoreAllMocks()
})

// ---------------------------------------------------------------------------
// Logica pura
// ---------------------------------------------------------------------------
describe('radioPorMagnitud', () => {
  it('crece cuando crece la magnitud', () => {
    expect(radioPorMagnitud(3.4)).toBeLessThan(radioPorMagnitud(5.1))
    expect(radioPorMagnitud(2)).toBeLessThan(radioPorMagnitud(3.4))
  })

  it('nunca devuelve un radio menor al minimo, ni siquiera con magnitudes muy bajas', () => {
    expect(radioPorMagnitud(0.5)).toBe(radioPorMagnitud(-3))
    expect(radioPorMagnitud(-3)).toBeGreaterThan(0)
  })

  it('satura en un radio maximo para que un sismo grande no tape el mapa', () => {
    expect(radioPorMagnitud(9.5)).toBe(radioPorMagnitud(20))
  })

  it('calcula valores concretos segun la escala documentada', () => {
    expect(radioPorMagnitud(2)).toBeCloseTo(5, 5)
    expect(radioPorMagnitud(3.5)).toBeCloseTo(11, 5)
    expect(radioPorMagnitud(5.1)).toBeCloseTo(17.4, 5)
  })
})

describe('formatearInstante', () => {
  it('lee los componentes UTC, porque normalize.ts guardo ahi la hora local peruana', () => {
    const texto = formatearInstante(new Date(Date.UTC(2026, 6, 18, 21, 24, 34)))
    expect(texto).toBe('18/07/2026, 21:24:34')
  })
})

describe('sismosAGeoJson', () => {
  it('produce una feature Point por sismo con el radio ya calculado', () => {
    const coleccion = sismosAGeoJson([sismo({ id: 7, magnitud: 3.5 })])

    expect(coleccion.type).toBe('FeatureCollection')
    expect(coleccion.features).toHaveLength(1)

    const feature = coleccion.features[0]
    expect(feature.geometry).toEqual({ type: 'Point', coordinates: [-75.28, -12.12] })
    expect(feature.properties.id).toBe(7)
    expect(feature.properties.magnitud).toBe(3.5)
    expect(feature.properties.profundidadKm).toBe(24)
    expect(feature.properties.referencia).toBe('7 km al S de Chupaca, Chupaca - Junín')
    expect(feature.properties.radio).toBeCloseTo(radioPorMagnitud(3.5), 5)
    expect(feature.properties.fechaHora).toBe('18/07/2026, 21:24:34')
  })

  it('devuelve una coleccion vacia con lista vacia, para poder limpiar la capa', () => {
    expect(sismosAGeoJson([])).toEqual({ type: 'FeatureCollection', features: [] })
  })
})

describe('clasificarDistritos', () => {
  it('clasifica los 7 distritos reales como poligonos, ninguno sin geometria', () => {
    const { poligonos, puntos, sinGeometria } = clasificarDistritos(DISTRITOS_GEOJSON)

    expect(poligonos).toHaveLength(7)
    expect(puntos).toHaveLength(0)
    expect(sinGeometria).toHaveLength(0)
  })

  it('manda a "sin geometria" las features sin geometry, sin lanzar', () => {
    const coleccion = coleccionDistritos([
      distritoFalso('Con poligono', {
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
      distritoFalso('Sin dato', null),
    ])

    const { poligonos, sinGeometria } = clasificarDistritos(coleccion)

    expect(poligonos).toHaveLength(1)
    expect(sinGeometria.map((f) => f.properties.nombre)).toEqual(['Sin dato'])
  })

  it('separa las features que solo tienen punto', () => {
    const coleccion = coleccionDistritos([
      distritoFalso('Solo punto', { type: 'Point', coordinates: [-75.3, -12.2] }),
    ])

    const { poligonos, puntos, sinGeometria } = clasificarDistritos(coleccion)

    expect(puntos.map((f) => f.properties.nombre)).toEqual(['Solo punto'])
    expect(poligonos).toHaveLength(0)
    expect(sinGeometria).toHaveLength(0)
  })

  it('clasifica por la geometria real y no por properties.disponible', () => {
    // Regresion: distritos.ts entra el .json con `as unknown as`, asi que
    // TypeScript no garantiza que `properties.disponible` exista. Ya paso una
    // vez que el .json usara otro nombre y el booleano llegara `undefined`;
    // clasificar por el habria dejado los 7 distritos sin dibujar.
    const feature = distritoFalso('Sin la propiedad disponible', {
      type: 'Polygon',
      coordinates: [
        [
          [-75.3, -12.2],
          [-75.2, -12.2],
          [-75.2, -12.1],
          [-75.3, -12.2],
        ],
      ],
    })
    expect(feature.properties.disponible).toBeUndefined()

    const { poligonos } = clasificarDistritos(coleccionDistritos([feature]))

    expect(poligonos).toHaveLength(1)
  })
})

describe('boundsCentradosEnEpicentro', () => {
  it('devuelve un rectangulo cuyo centro es exactamente el epicentro', () => {
    const [[oeste, sur], [este, norte]] = boundsCentradosEnEpicentro(DISTRITOS_GEOJSON)

    expect((oeste + este) / 2).toBeCloseTo(EPICENTRO.lon, 10)
    expect((sur + norte) / 2).toBeCloseTo(EPICENTRO.lat, 10)
  })

  it('contiene todos los vertices de los 7 distritos en emergencia', () => {
    const [[oeste, sur], [este, norte]] = boundsCentradosEnEpicentro(DISTRITOS_GEOJSON)

    const recorrer = (coords: unknown): void => {
      if (Array.isArray(coords) && typeof coords[0] === 'number') {
        const [lon, lat] = coords as [number, number]
        expect(lon).toBeGreaterThanOrEqual(oeste)
        expect(lon).toBeLessThanOrEqual(este)
        expect(lat).toBeGreaterThanOrEqual(sur)
        expect(lat).toBeLessThanOrEqual(norte)
        return
      }
      for (const hijo of coords as unknown[]) recorrer(hijo)
    }

    for (const feature of DISTRITOS_GEOJSON.features) {
      if (feature.geometry) recorrer(feature.geometry.coordinates)
    }
  })
})

describe('crearContenidoPopup', () => {
  const propiedades = {
    fechaHora: '18/07/2026, 21:24:34',
    magnitud: 5.1,
    profundidadKm: 24,
    referencia: '7 km al S de Chupaca, Chupaca - Junín',
  }

  it('muestra fecha y hora, magnitud, profundidad y referencia', () => {
    const texto = crearContenidoPopup(propiedades).textContent ?? ''

    expect(texto).toContain('18/07/2026, 21:24:34')
    expect(texto).toContain('5.1')
    expect(texto).toContain('24')
    expect(texto).toContain('km')
    expect(texto).toContain('7 km al S de Chupaca, Chupaca - Junín')
  })

  it('no interpreta como HTML el texto que viene de la API del IGP', () => {
    const contenido = crearContenidoPopup({
      ...propiedades,
      referencia: '<img src=x onerror="alert(1)"><script>alert(1)</script>',
    })

    expect(contenido.querySelector('script')).toBeNull()
    expect(contenido.querySelector('img')).toBeNull()
    expect(contenido.textContent).toContain('<script>alert(1)</script>')
  })
})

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

  it('muestra el error del IGP sin romper el mapa', () => {
    render(<Mapa sismos={[]} cargando={false} error="la API del IGP respondio con status 500" />)

    expect(screen.getByRole('alert')).toHaveTextContent('status 500')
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

  it('destruye el mapa al desmontar para no filtrar el contexto WebGL', () => {
    const { unmount } = render(<Mapa sismos={[]} cargando={false} error={null} />)
    const mapa = ultimoMapa()

    unmount()

    expect(mapa.removido).toBe(true)
  })
})
