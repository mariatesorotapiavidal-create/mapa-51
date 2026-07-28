import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, waitFor } from '@testing-library/react'
import type { Sismo } from './lib/igp/types'
import { fetchSismos } from './lib/igp/client'
import App, { CIFRAS_VICTIMAS, formatearCifra, totalEventosSecuencia } from './App'

// El cliente del IGP se mockea: la integracion no debe pegarle a la red.
vi.mock('./lib/igp/client', () => ({ fetchSismos: vi.fn() }))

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

const fetchSismosMock = vi.mocked(fetchSismos)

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
  fetchSismosMock.mockResolvedValue([])
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('formatearCifra', () => {
  it('nunca deja un numero sin su unidad en ninguna cifra que se muestre', () => {
    for (const { valor } of CIFRAS_VICTIMAS) {
      expect(valor).toMatch(/\d+\s+(personas|familias|instituciones educativas)/)
    }
  })

  it('marca las cifras aproximadas con ~ y los pisos con "más de"', () => {
    const base = {
      fechaCorte: new Date('2026-07-27T20:00:00-05:00'),
      reporte: 'COEN-INDECI',
      descripcion: 'x',
    }
    expect(formatearCifra({ ...base, cantidad: 300, unidad: 'familias', precision: 'aproximado' }))
      .toBe('~300 familias')
    expect(formatearCifra({ ...base, cantidad: 60, unidad: 'personas', precision: 'minimo' }))
      .toBe('más de 60 personas')
    expect(formatearCifra({ ...base, cantidad: 5, unidad: 'personas', precision: 'exacto' }))
      .toBe('5 personas')
  })
})

describe('totalEventosSecuencia', () => {
  it('suma los 11 eventos reportados por el IGP en la zona de Chupaca', () => {
    expect(totalEventosSecuencia()).toBe(11)
  })
})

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
    expect(cifras).toHaveTextContent('10 instituciones educativas')
  })

  it('declara la fecha de corte de las cifras, porque cambiaron dia a dia', () => {
    render(<App />)

    expect(screen.getByRole('banner')).toHaveTextContent(/corte/i)
  })

  it('avisa de forma visible que la secuencia sismica sigue activa', () => {
    render(<App />)

    expect(screen.getByRole('note')).toHaveTextContent(/sigue activa/i)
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
    fetchSismosMock.mockResolvedValue(datos)

    render(<App />)
    expect(ultimasProps().cargando).toBe(true)

    await waitFor(() => expect(ultimasProps().cargando).toBe(false))
    expect(ultimasProps().sismos).toEqual(datos)
    expect(ultimasProps().error).toBeNull()
  })

  it('propaga al mapa el error del IGP en vez de tragarselo', async () => {
    fetchSismosMock.mockRejectedValue(new Error('status 500'))

    render(<App />)

    await waitFor(() => expect(ultimasProps().error).toBe('status 500'))
    expect(ultimasProps().sismos).toEqual([])
  })
})
