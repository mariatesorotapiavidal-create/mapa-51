import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, act, cleanup } from '@testing-library/react'
import { DISTRITOS_GEOJSON } from '../data/distritos'
import type { DistritosFeatureCollection, FeatureDistrito } from '../data/distritos'
import type { Sismo } from '../lib/igp/types'
import Mapa from './Mapa'
import {
  AVISO_DATOS_TRUNCADOS,
  EPICENTRO,
  EPICENTRO_PRELIMINAR,
  ESTILO_MAPA_URL,
  ESTILO_RESPALDO,
  ID_CAPA_EPICENTRO,
  ID_CAPA_EPICENTRO_PRELIMINAR,
  ID_CAPA_REPLICAS,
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
    /** Estilos pedidos por setStyle, en orden. El del constructor no cuenta. */
    estilos: unknown[]

    constructor(opciones: Record<string, unknown>) {
      this.opciones = opciones
      this.handlers = new globalThis.Map()
      this.fuentes = new globalThis.Map()
      this.capas = []
      this.controles = []
      this.cursor = ''
      this.removido = false
      this.estilos = []
      instancias.push(this)
    }

    setStyle(estilo: unknown): FakeMap {
      this.estilos.push(estilo)
      return this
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
    // MapLibre emite 'load' recien cuando termina de cargar un estilo. Como el
    // remoto nunca cargo, el evento sigue pendiente y lo dispara el respaldo.
    cargarMapa()

    const mapa = ultimoMapa()
    expect(mapa.fuentes.has('distritos-poligonos')).toBe(true)
    expect(mapa.fuentes.has(ID_FUENTE_SISMOS)).toBe(true)
    expect(mapa.getLayer(ID_CAPA_REPLICAS)).toBeDefined()
    expect(mapa.getLayer(ID_CAPA_EPICENTRO)).toBeDefined()
    expect(mapa.fuentes.get(ID_FUENTE_SISMOS)?.datos).toEqual(sismosAGeoJson([sismo()]))
  })

  it('avisa en pantalla que el mapa base no se pudo cargar, y que los datos siguen', () => {
    vi.useFakeTimers()
    render(<Mapa sismos={[]} cargando={false} error={null} />)

    act(() => {
      vi.advanceTimersByTime(MS_ESPERA_MAPA_BASE)
    })

    expect(screen.getByRole('alert')).toHaveTextContent(MENSAJES_ERROR_MAPA['mapa-base'])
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
