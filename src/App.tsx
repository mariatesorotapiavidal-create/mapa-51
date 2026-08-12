import './App.css'
import Mapa from './components/Mapa'
import { useSismos } from './hooks/useSismos'
import {
  DISTRITOS_EMERGENCIA,
  PROFUNDIDAD_REPLICAS_KM,
  SISMO_PRINCIPAL,
  VICTIMAS,
} from './data/evento'
import {
  CIFRAS_VICTIMAS,
  ESTADO_CTA_REPORTE,
  ETIQUETA_CTA_REPORTE,
  REGLA_REPORTE_CIUDADANO,
  describirProfundidadReplicas,
  fechaDeCorte,
  fechaDeCorteSecuencia,
  formatearFechaIso,
  totalEventosSecuencia,
  ultimaFechaSecuencia,
} from './App.logica'

const URL_IGP = 'https://www.gob.pe/igp'
const URL_INFORME_IGP = SISMO_PRINCIPAL.fuente

function App() {
  const { sismos, cargando, error, truncado } = useSismos()

  const decretos = [...new Set(DISTRITOS_EMERGENCIA.map((d) => d.decreto))]
  const corte = fechaDeCorte()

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
          reportados por el IGP en la zona de Chupaca al corte del {fechaDeCorteSecuencia()}, el
          último el {formatearFechaIso(ultimaFechaSecuencia())}. Ese conteo es una foto de esa
          fecha, no el total de hoy.{' '}
          {describirProfundidadReplicas(PROFUNDIDAD_REPLICAS_KM, SISMO_PRINCIPAL.profundidadKm)}
        </p>
      </header>

      <Mapa sismos={sismos} cargando={cargando} error={error} truncado={truncado} />

      {/*
        ANDAMIAJE del reporte ciudadano. Todavia NO hay backend: el boton se
        muestra desactivado ("proximamente") y no envia nada. Existe para
        comunicar la intencion participativa y, sobre todo, para publicar desde
        ya la regla que protege a las personas. La regla va SIEMPRE visible,
        arriba del boton: no es una condicion escondida que se acepta al enviar.
      */}
      <section className="reporte" aria-labelledby="reporte-titulo">
        <h2 id="reporte-titulo" className="reporte__titulo">
          Reporte ciudadano
        </h2>
        <p className="reporte__intro">
          Pronto podrás documentar con una foto el estado de tu zona tras el sismo.
        </p>
        <p id="reporte-regla" className="reporte__regla">
          {REGLA_REPORTE_CIUDADANO}
        </p>
        <button
          type="button"
          className="reporte__cta"
          disabled
          aria-describedby="reporte-regla"
        >
          <span className="reporte__cta-icono" aria-hidden="true">
            📷
          </span>
          {ETIQUETA_CTA_REPORTE}
          <span className="reporte__cta-estado"> ({ESTADO_CTA_REPORTE})</span>
        </button>
      </section>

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
