import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, waitFor } from '@testing-library/react'
import type { Sismo } from './lib/igp/types'
import { ErrorIgp, fetchResultadoSismos } from './lib/igp/client'
import { MENSAJES_ERROR_IGP } from './hooks/useSismos'
import { REGLA_REPORTE_CIUDADANO } from './App.logica'
import App from './App'

// Se mockea solo la funcion de red: la integracion no debe pegarle a la red,
// pero `ErrorIgp` y `esErrorIgp` tienen que ser los REALES, porque de ellos
// depende la clasificacion del hook.
vi.mock('./lib/igp/client', async (importarReal) => {
  const real = await importarReal<typeof import('./lib/igp/client')>()
  return { ...real, fetchResultadoSismos: vi.fn() }
})

// Mapa se sustituye por un doble que expone las props recibidas: en jsdom no
// hay WebGL, y aca lo que importa es el CABLEADO (que App le pase el estado
// del hook), no el render del mapa, que ya se prueba en Mapa.test.tsx.
const mapa = vi.hoisted(() => ({ props: [] as Array<Record<string, unknown>> }))

vi.mock('./components/Mapa', () => ({
  default: (props: Record<string, unknown>) => {
    mapa.props.push(props)
    return <div data-testid="mapa-doble" />
  },
}))

const fetchSismosMock = vi.mocked(fetchResultadoSismos)

function sismo(): Sismo {
  return {
    id: 1,
    instante: new Date(Date.UTC(2026, 6, 18, 21, 24, 34)),
    lat: -12.12,
    lon: -75.28,
    profundidadKm: 24,
    magnitud: 5.1,
    referencia: '7 km al S de Chupaca, Chupaca - Junín',
    intensidad: 'IV-V Chupaca',
  }
}

function ultimasProps() {
  const props = mapa.props.at(-1)
  if (!props) throw new Error('App no renderizo el mapa')
  return props
}

beforeEach(() => {
  mapa.props.length = 0
  fetchSismosMock.mockReset()
  fetchSismosMock.mockResolvedValue({ sismos: [], truncado: false })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

// La logica pura (cifras y fechas) se prueba en App.logica.test.ts: aca solo
// queda lo que necesita renderizar el componente.
describe('<App />', () => {
  it('muestra la marca del proyecto y el titulo del evento', () => {
    render(<App />)

    expect(screen.getByText('mapa51')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/Chupaca/i)
  })

  it('declara la fecha y la hora local del sismo principal', () => {
    render(<App />)

    const cabecera = screen.getByRole('banner')
    expect(cabecera).toHaveTextContent('18 de julio de 2026')
    expect(cabecera).toHaveTextContent('21:24:34')
  })

  it('muestra magnitud, profundidad e intensidad etiquetadas como solucion revisada', () => {
    render(<App />)

    const cabecera = screen.getByRole('banner')
    expect(cabecera).toHaveTextContent('5.4')
    expect(cabecera).toHaveTextContent('9.5 km')
    expect(cabecera).toHaveTextContent(/revisada/i)
  })

  it('declara SIEMPRE la unidad de cada cifra de victimas', () => {
    render(<App />)

    const cifras = screen.getByRole('list', { name: /cifras oficiales/i })
    // "5 personas fallecidas", nunca "5 fallecidos" a secas.
    expect(cifras).toHaveTextContent('5 personas fallecidas')
    expect(cifras).toHaveTextContent('71 personas heridas')
    expect(cifras).toHaveTextContent('2764 personas damnificadas')
  })

  it('no publica el conteo de colegios que evento.ts retiro por no tener fuente', () => {
    render(<App />)

    expect(screen.getByRole('banner')).not.toHaveTextContent(/instituciones educativas/i)
  })

  it('declara la fecha de corte de las cifras, porque cambiaron dia a dia', () => {
    render(<App />)

    expect(screen.getByRole('banner')).toHaveTextContent(/corte/i)
  })

  it('publica la fecha de corte en hora peruana, sin correrla un dia por UTC', () => {
    // REGRESION: el corte oficial es 2026-07-27 20:00 en Peru (UTC-5), o sea
    // 2026-07-28T01:00Z. Formatear ese instante en UTC publicaba "28/07/2026",
    // un dia MAS del corte real, y lo hacia con cualquier corte posterior a las
    // 19:00 hora peruana. La cifra es de un dia concreto: no puede correrse.
    render(<App />)

    expect(screen.getByRole('banner')).toHaveTextContent('Cifras al corte del 27/07/2026')
  })

  it('avisa de forma visible que la secuencia sismica sigue activa', () => {
    render(<App />)

    expect(screen.getByRole('note')).toHaveTextContent(/sigue activa/i)
  })

  it('fecha el conteo de la secuencia en vez de darlo como el total de hoy', () => {
    render(<App />)

    const aviso = screen.getByRole('note')
    expect(aviso).toHaveTextContent('12 sismos')
    expect(aviso).toHaveTextContent('al corte del 27/07/2026')
  })

  it('avisa al mapa cuando el IGP entrego una lista incompleta de sismos', async () => {
    fetchSismosMock.mockResolvedValue({ sismos: [sismo()], truncado: true })

    render(<App />)

    await waitFor(() => expect(ultimasProps().truncado).toBe(true))
  })

  it('no inventa un truncamiento cuando la lista vino completa', async () => {
    fetchSismosMock.mockResolvedValue({ sismos: [sismo()], truncado: false })

    render(<App />)

    await waitFor(() => expect(ultimasProps().cargando).toBe(false))
    expect(ultimasProps().truncado).toBe(false)
  })

  it('NO afirma que las replicas sean mas someras que el sismo principal', () => {
    // evento.ts documenta que esa frase heredada ("9–12 km, mas someras") es
    // falsa por partida doble: omitia la replica de 18 km, y con la solucion
    // REVISADA el principal esta a 9.5 km, o sea que las replicas son iguales
    // o mas profundas. La UI publicaba la version falsa.
    render(<App />)

    const aviso = screen.getByRole('note')
    expect(aviso).not.toHaveTextContent('9–12 km')
    expect(aviso).toHaveTextContent('9 a 18 km')
    expect(aviso.textContent).toMatch(/no.{0,4} son más someras/i)
  })

  it('acredita al IGP como fuente de los sismos, con enlace', () => {
    render(<App />)

    const enlace = screen.getByRole('link', { name: /Instituto Geofísico del Perú/i })
    expect(enlace).toHaveAttribute('href', expect.stringContaining('igp'))

    // Y el informe tecnico, que es la fuente de los valores revisados.
    expect(screen.getByRole('link', { name: /informe técnico del IGP/i })).toHaveAttribute(
      'href',
      expect.stringContaining('igp.gob.pe'),
    )
  })

  it('nombra los dos decretos supremos que declararon la emergencia', () => {
    render(<App />)

    const pie = screen.getByRole('contentinfo')
    expect(pie).toHaveTextContent('106-2026-PCM')
    expect(pie).toHaveTextContent('111-2026-PCM')
  })

  it('pasa al mapa el estado de carga del hook y luego los sismos del IGP', async () => {
    const datos = [sismo()]
    fetchSismosMock.mockResolvedValue({ sismos: datos, truncado: false })

    render(<App />)
    expect(ultimasProps().cargando).toBe(true)

    await waitFor(() => expect(ultimasProps().cargando).toBe(false))
    expect(ultimasProps().sismos).toEqual(datos)
    expect(ultimasProps().error).toBeNull()
  })

  it('propaga al mapa el error del IGP ya traducido, no el texto crudo', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    fetchSismosMock.mockRejectedValue(
      new ErrorIgp('sin-conexion', 'fetchSismos: no se pudo contactar: Failed to fetch'),
    )

    render(<App />)

    await waitFor(() => expect(ultimasProps().error).toBe(MENSAJES_ERROR_IGP['sin-conexion']))
    expect(ultimasProps().sismos).toEqual([])
    expect(ultimasProps().error).not.toContain('Failed to fetch')
  })
})

// ---------------------------------------------------------------------------
// Andamiaje del reporte ciudadano
//
// Es el esqueleto de una futura capa colaborativa: todavia NO hay backend, asi
// que el boton se muestra desactivado y no envia nada. Lo que si tiene que estar
// desde ya es la regla que protege a las personas, siempre visible.
// ---------------------------------------------------------------------------
describe('<App /> andamiaje del reporte ciudadano', () => {
  it('ofrece el CTA de reportar el estado de la zona', () => {
    render(<App />)

    expect(
      screen.getByRole('button', { name: /reportar estado de zona/i }),
    ).toBeInTheDocument()
  })

  it('lo muestra DESACTIVADO: la función todavía no existe, y no debe prometerse', () => {
    render(<App />)

    const cta = screen.getByRole('button', { name: /reportar estado de zona/i })
    expect(cta).toBeDisabled()
    expect(cta).toHaveTextContent(/próximamente/i)
  })

  it('publica SIEMPRE la regla que evita exponer a las personas', () => {
    // No es letra chica que aparezca al enviar: se ve antes de que el boton
    // funcione, porque marca el limite de que se documenta.
    render(<App />)

    expect(screen.getByText(REGLA_REPORTE_CIUDADANO)).toBeInTheDocument()
    expect(screen.getByText(/evitamos exponer personas/i)).toBeInTheDocument()
    expect(screen.getByText(/infraestructura pública y privada/i)).toBeInTheDocument()
  })

  it('el CTA es un botón, no un enlace que navegue a algún lado inexistente', () => {
    render(<App />)

    const cta = screen.getByRole('button', { name: /reportar estado de zona/i })
    expect(cta).toHaveAttribute('type', 'button')
    expect(cta).not.toHaveAttribute('href')
  })
})
