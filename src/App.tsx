import './App.css'
import Mapa from './components/Mapa'
import { useSismos } from './hooks/useSismos'
import {
  DISTRITOS_EMERGENCIA,
  INSTITUCIONES_EDUCATIVAS_DANADAS,
  SECUENCIA_SISMICA,
  SISMO_PRINCIPAL,
  VICTIMAS,
} from './data/evento'
import type { CifraVictimas } from './data/evento'

const URL_IGP = 'https://www.gob.pe/igp'
const URL_INFORME_IGP = SISMO_PRINCIPAL.fuente

/**
 * Formatea una cifra de victimas SIEMPRE con su unidad y su precision.
 *
 * Un numero suelto ("300 damnificados") es informacion defectuosa: en este
 * evento la primera cifra eran ~300 FAMILIAS y la vigente son 2764 PERSONAS.
 * Sin la unidad las dos parecen la misma magnitud y no lo son.
 */
export function formatearCifra(cifra: CifraVictimas): string {
  const prefijo =
    cifra.precision === 'aproximado' ? '~' : cifra.precision === 'minimo' ? 'más de ' : ''
  return `${prefijo}${cifra.cantidad} ${cifra.unidad}`
}

export interface CifraMostrada {
  clave: string
  /** Cantidad y unidad SIEMPRE juntas: nunca se renderiza el numero solo. */
  valor: string
  etiqueta: string
}

/**
 * Las cifras tal como se muestran. Los colegios no pasan por formatearCifra
 * porque UnidadVictimas solo modela 'personas' | 'familias' — inventar ahi una
 * unidad "instituciones" seria tocar el modulo de datos de otro agente, asi
 * que la unidad se declara explicita en este texto.
 */
export const CIFRAS_VICTIMAS: readonly CifraMostrada[] = [
  { clave: 'fallecidos', valor: formatearCifra(VICTIMAS.fallecidos), etiqueta: 'fallecidas' },
  { clave: 'heridos', valor: formatearCifra(VICTIMAS.heridos), etiqueta: 'heridas' },
  {
    clave: 'damnificados',
    valor: formatearCifra(VICTIMAS.damnificados),
    etiqueta: 'damnificadas',
  },
  {
    clave: 'colegios',
    valor: `${INSTITUCIONES_EDUCATIVAS_DANADAS} instituciones educativas`,
    etiqueta: 'con daños estructurales (UGEL Chupaca)',
  },
]

/** Total de sismos reportados por el IGP en la zona (suma de la secuencia). */
export function totalEventosSecuencia(): number {
  return SECUENCIA_SISMICA.reduce((total, dia) => total + dia.cantidadEventos, 0)
}

/** Ultimo dia con actividad reportada, para respaldar el aviso de "sigue activa". */
function ultimaFechaSecuencia(): string {
  return SECUENCIA_SISMICA[SECUENCIA_SISMICA.length - 1].fecha
}

function formatearFechaCorta(iso: string): string {
  const [anio, mes, dia] = iso.split('-')
  return `${dia}/${mes}/${anio}`
}

function App() {
  const { sismos, cargando, error } = useSismos()

  const decretos = [...new Set(DISTRITOS_EMERGENCIA.map((d) => d.decreto))]
  const corte = formatearFechaCorta(
    VICTIMAS.damnificados.fechaCorte.toISOString().slice(0, 10),
  )

  return (
    <div className="app">
      <header className="cabecera" role="banner">
        <p className="cabecera__marca">mapa51</p>

        <h1 className="cabecera__titulo">Sismo de Chupaca, Junín</h1>

        <p className="cabecera__linea">
          <time dateTime={`${SISMO_PRINCIPAL.fecha}T${SISMO_PRINCIPAL.horaLocal}-05:00`}>
            18 de julio de 2026, {SISMO_PRINCIPAL.horaLocal} hora local
          </time>
        </p>

        <dl className="ficha">
          <div className="ficha__campo">
            <dt>Magnitud</dt>
            <dd>M {SISMO_PRINCIPAL.magnitud}</dd>
          </div>
          <div className="ficha__campo">
            <dt>Profundidad</dt>
            <dd>{SISMO_PRINCIPAL.profundidadKm} km</dd>
          </div>
          <div className="ficha__campo">
            <dt>Intensidad máxima</dt>
            <dd>{SISMO_PRINCIPAL.intensidad}</dd>
          </div>
          <div className="ficha__campo">
            <dt>Causa</dt>
            <dd>{SISMO_PRINCIPAL.fallaCausante}</dd>
          </div>
        </dl>

        <p className="cabecera__revision">
          Valores de la solución <strong>revisada</strong> del informe técnico del IGP. La
          solución preliminar de la API (M 5.1, 24 km), que replicó la prensa, sigue publicada
          y por eso los sismos del mapa conservan magnitudes preliminares.{' '}
          <a href={URL_INFORME_IGP} target="_blank" rel="noreferrer">
            Informe técnico del IGP
          </a>
        </p>

        <ul className="cifras" aria-label="Cifras oficiales del evento">
          {CIFRAS_VICTIMAS.map(({ clave, valor, etiqueta }) => (
            <li key={clave} className="cifras__item">
              <span className="cifras__valor">{valor}</span> <span>{etiqueta}</span>
            </li>
          ))}
        </ul>

        <p className="cabecera__corte">
          Cifras al corte del {corte} ({VICTIMAS.damnificados.reporte}). El EDAN seguía abierto
          a esa fecha: estas cifras cambian.
        </p>

        <p className="aviso-activo" role="note">
          La secuencia sísmica <strong>sigue activa</strong>: {totalEventosSecuencia()} sismos
          reportados por el IGP en la zona de Chupaca, el último el{' '}
          {formatearFechaCorta(ultimaFechaSecuencia())}. Las réplicas son más someras (9–12 km)
          que el evento principal.
        </p>
      </header>

      <Mapa sismos={sismos} cargando={cargando} error={error} />

      <footer className="pie" role="contentinfo">
        <p>
          <strong>{DISTRITOS_EMERGENCIA.length} distritos</strong> del departamento de Junín en
          estado de emergencia por 60 días, declarado por {decretos.join(' y ')} (
          {DISTRITOS_EMERGENCIA.map((d) => d.nombre).join(', ')}).
        </p>
        <p>
          Datos sísmicos:{' '}
          <a href={URL_IGP} target="_blank" rel="noreferrer">
            Instituto Geofísico del Perú (IGP)
          </a>
          , capa <code>SismosReportados</code> — solo sismos sentidos y reportados, no el
          catálogo instrumental completo. Límites distritales: OpenStreetMap (ODbL). Mapa base:{' '}
          <a href="https://openfreemap.org" target="_blank" rel="noreferrer">
            OpenFreeMap
          </a>{' '}
          con datos de{' '}
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
            OpenStreetMap
          </a>
          .
        </p>
      </footer>
    </div>
  )
}

export default App
