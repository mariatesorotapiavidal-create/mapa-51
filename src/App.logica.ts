// Logica pura de la cabecera: formato de cifras de victimas y de fechas.
//
// Vive fuera de App.tsx a proposito. Un modulo que exporta el componente Y
// ademas funciones sueltas rompe el Fast Refresh de React
// (react/only-export-components): al tocar cualquiera de esas funciones, Vite
// recarga el modulo entero y se pierde el estado de la aplicacion. Separandolas,
// App.tsx exporta unicamente el componente.
import { SECUENCIA_SISMICA, SECUENCIA_SISMICA_CORTE, VICTIMAS } from './data/evento'
import type { CifraVictimas } from './data/evento'

// ---------------------------------------------------------------------------
// Fechas
// ---------------------------------------------------------------------------

/**
 * Zona horaria oficial del Peru. TODA fecha de este evento (cortes del COEN,
 * horas del IGP) es hora peruana y se formatea en esta zona, nunca en UTC ni en
 * la zona de la maquina que renderiza.
 */
export const ZONA_HORARIA_PERU = 'America/Lima'

/**
 * Formateador fijado a la zona del Peru. Se construye una sola vez: instanciar
 * un Intl.DateTimeFormat es caro y esto se usa en cada render.
 */
const FORMATO_FECHA_PERU = new Intl.DateTimeFormat('es-PE', {
  timeZone: ZONA_HORARIA_PERU,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/**
 * Formatea un instante como "DD/MM/AAAA" en hora del Peru.
 *
 * GOTCHA que motivo esta funcion: el corte oficial de las cifras es el
 * 27/07/2026 a las 20:00 hora peruana, o sea 2026-07-28T01:00Z. Publicarlo con
 * `fecha.toISOString().slice(0, 10)` devolvia "2026-07-28", un dia MAS que el
 * corte real. No era un caso raro: le pasa a cualquier corte posterior a las
 * 19:00 hora peruana, que es justo cuando el COEN cierra sus reportes.
 *
 * Se leen las partes por su `type` y no el string que devuelve `format()`
 * porque el orden y los separadores dependen del locale disponible en el
 * entorno; `formatToParts` no. Y fijar `timeZone` hace que el resultado no
 * dependa de la zona horaria de la maquina.
 */
export function formatearFechaPeru(instante: Date): string {
  const partes = FORMATO_FECHA_PERU.formatToParts(instante)
  const parte = (tipo: Intl.DateTimeFormatPartTypes): string =>
    partes.find((candidata) => candidata.type === tipo)?.value ?? ''

  return `${parte('day')}/${parte('month')}/${parte('year')}`
}

/**
 * Formatea una fecha que YA viene como texto ISO local ("AAAA-MM-DD").
 *
 * No pasa por Date a proposito: `new Date('2026-07-27')` se interpreta como
 * medianoche UTC y al oeste de Greenwich -Peru incluido- se leeria como el dia
 * anterior. Sobre el texto no hay zona horaria que pueda correr el dia.
 */
export function formatearFechaIso(iso: string): string {
  const [anio, mes, dia] = iso.split('-')
  return `${dia}/${mes}/${anio}`
}

/** Fecha del corte oficial de las cifras, ya en hora peruana y lista para pintar. */
export function fechaDeCorte(): string {
  return formatearFechaPeru(VICTIMAS.damnificados.fechaCorte)
}

/**
 * Fecha del corte del conteo de la secuencia sismica.
 *
 * Va aparte del corte de victimas porque son dos snapshots distintos: las
 * cifras del COEN cierran a las 20:00 y el conteo se verifico contra la API a
 * las 23:15 del mismo dia. Publicar un conteo estatico sin su corte lo hace
 * parecer el numero de hoy, y la secuencia sigue activa.
 */
export function fechaDeCorteSecuencia(): string {
  return formatearFechaPeru(SECUENCIA_SISMICA_CORTE)
}

/** Ultimo dia con actividad reportada, para respaldar el aviso de "sigue activa". */
export function ultimaFechaSecuencia(): string {
  return SECUENCIA_SISMICA[SECUENCIA_SISMICA.length - 1].fecha
}

// ---------------------------------------------------------------------------
// Profundidad de las replicas
// ---------------------------------------------------------------------------

/** Lo que la UI necesita saber de las profundidades, sin acoplarse al modulo. */
export interface ProfundidadReplicas {
  minimaKm: number
  maximaKm: number
  masSomerasQuePrincipal: boolean
}

/**
 * Frase que compara la profundidad de las replicas con la del evento principal.
 *
 * REGRESION que motivo esta funcion: la pagina afirmaba "las réplicas son más
 * someras (9–12 km) que el evento principal". Era cierto cuando el principal se
 * creia de 24 km (solucion PRELIMINAR), pero la solucion REVISADA lo ubica a
 * 9.5 km, asi que las replicas son iguales o MAS profundas. Ademas el rango
 * omitia la replica de 18 km.
 *
 * La comparacion NO esta escrita a mano en el texto: sale de
 * `masSomerasQuePrincipal`. Si el dato vuelve a cambiar, la frase cambia con el
 * en vez de quedar mintiendo otra vez.
 */
export function describirProfundidadReplicas(
  replicas: ProfundidadReplicas,
  profundidadPrincipalKm: number,
): string {
  const comparacion = replicas.masSomerasQuePrincipal
    ? 'son más someras que'
    : 'no son más someras que'

  return (
    `Las réplicas van de ${replicas.minimaKm} a ${replicas.maximaKm} km de profundidad: ` +
    `${comparacion} el sismo principal, que la solución revisada ubica a ` +
    `${profundidadPrincipalKm} km.`
  )
}

// ---------------------------------------------------------------------------
// Cifras de victimas
// ---------------------------------------------------------------------------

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
 * Las cifras tal como se muestran.
 *
 * Ya no se publica el conteo de instituciones educativas danadas: evento.ts lo
 * retiro porque el "10 con danos estructurales (UGEL Chupaca)" que se mostraba
 * no lo respalda ninguna fuente (la DRE Junin reporta 22 AFECTADAS en todo
 * Junin, otro ambito y otra severidad). Una cifra sin fuente no se pinta.
 */
export const CIFRAS_VICTIMAS: readonly CifraMostrada[] = [
  { clave: 'fallecidos', valor: formatearCifra(VICTIMAS.fallecidos), etiqueta: 'fallecidas' },
  { clave: 'heridos', valor: formatearCifra(VICTIMAS.heridos), etiqueta: 'heridas' },
  {
    clave: 'damnificados',
    valor: formatearCifra(VICTIMAS.damnificados),
    etiqueta: 'damnificadas',
  },
]

/** Total de sismos reportados por el IGP en la zona (suma de la secuencia). */
export function totalEventosSecuencia(): number {
  return SECUENCIA_SISMICA.reduce((total, dia) => total + dia.cantidadEventos, 0)
}

// ---------------------------------------------------------------------------
// CTA de reporte ciudadano (andamiaje, sin backend todavía)
//
// Es el esqueleto de una futura capa colaborativa: un vecino documentaría con
// una foto el estado de su zona tras el sismo. AÚN NO EXISTE ese backend, así
// que el botón se muestra DESACTIVADO ("próximamente") y no envía nada. No es un
// adorno: comunica la intención participativa y, sobre todo, publica desde ya la
// regla que protegerá a las personas cuando la función se abra.
//
// El texto vive aquí, separado del componente, por el mismo motivo que el resto
// de la lógica de App: se puede afirmar sobre él en un test sin montar la UI.
// ---------------------------------------------------------------------------

/**
 * Regla de participación, SIEMPRE visible junto al CTA.
 *
 * No es letra chica ni una condición que se acepta escondida: se enseña antes
 * de que exista el botón funcional, porque marca el límite de qué se documenta.
 * Fotografiar personas en una emergencia -heridos, damnificados- las expone y
 * las revictimiza; la unidad de análisis es la INFRAESTRUCTURA, pública o
 * privada, no la gente. Esa frontera se dice en voz alta desde el andamiaje.
 */
export const REGLA_REPORTE_CIUDADANO =
  'Documentamos infraestructura pública y privada, evitamos exponer personas.'

/** Etiqueta del botón (sin el ícono, que es decorativo). */
export const ETIQUETA_CTA_REPORTE = 'Reportar estado de zona'

/** Marca de que la función todavía no está disponible: acompaña al botón. */
export const ESTADO_CTA_REPORTE = 'próximamente'
