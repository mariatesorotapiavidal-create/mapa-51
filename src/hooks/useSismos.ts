// Hook que consume el cliente del IGP y expone carga / datos / error.
import { useEffect, useState } from 'react'
import { esErrorIgp, fetchResultadoSismos } from '../lib/igp/client'
import type { CodigoErrorIgp } from '../lib/igp/client'
import type { Sismo } from '../lib/igp/types'

export interface EstadoSismos {
  sismos: Sismo[]
  cargando: boolean
  /**
   * Mensaje YA traducido para mostrar en pantalla, o null si no hay nada que
   * avisar. Nunca contiene texto crudo del cliente: ver MENSAJES_ERROR_IGP.
   */
  error: string | null
  /**
   * true cuando el IGP entrego una lista INCOMPLETA de sismos (ArcGIS pagina en
   * silencio). Los sismos que llegaron siguen siendo validos, pero no son
   * todos, y la UI tiene que decirlo.
   */
  truncado: boolean
}

// ---------------------------------------------------------------------------
// Traduccion de errores
//
// El cliente dice QUE paso con un `codigo` tipado; traducirlo a algo que una
// persona entienda es responsabilidad de esta capa. Esta pagina es sobre un
// desastre con fallecidos y se lee desde un celular, a veces con mala señal:
// "TypeError: Failed to fetch" no le sirve a nadie que este buscando si su
// distrito esta en la lista de emergencia.
//
// Se clasifica por `codigo`, NUNCA por regex sobre el mensaje: acoplarse a la
// redaccion de otro modulo hace que baste corregir una tilde alla para que aca
// deje de coincidir, en silencio y sin ningun test que lo note.
//
// El motivo crudo no se pierde: se escribe entero en consola para quien depura.
// ---------------------------------------------------------------------------

/**
 * Familias de fallo que la interfaz sabe explicar.
 *
 * Se deriva de CodigoErrorIgp para que, si el cliente agrega un codigo nuevo,
 * TypeScript rompa MENSAJES_ERROR_IGP en vez de dejar al usuario con un aviso
 * vacio. `cancelado` queda EXCLUIDO porque no es un fallo: lo dispara nuestro
 * propio cleanup al desmontar y no se muestra jamas.
 */
export type TipoErrorIgp = Exclude<CodigoErrorIgp, 'cancelado'> | 'desconocido'

/**
 * Mensajes finales. Son los que lee la persona: frases completas, en español,
 * sin nombres de excepciones, sin codigos HTTP y con algo que pueda hacer.
 */
export const MENSAJES_ERROR_IGP: Record<TipoErrorIgp, string> = {
  'sin-conexion':
    'No se pudo conectar con el servicio de sismos del IGP. Revisa tu conexión a internet y vuelve a cargar la página.',
  'tiempo-agotado':
    'El servicio de sismos del IGP está tardando demasiado en responder. Vuelve a intentarlo en unos minutos.',
  'servicio-no-disponible':
    'El servicio de sismos del IGP no está disponible en este momento. Vuelve a intentarlo en unos minutos.',
  'error-api':
    'El servicio de sismos del IGP rechazó la consulta. Vuelve a intentarlo en unos minutos.',
  'respuesta-invalida':
    'El servicio de sismos del IGP respondió algo que no se pudo leer. Vuelve a intentarlo en unos minutos.',
  desconocido: 'No se pudieron cargar los sismos del IGP. Vuelve a intentarlo en unos minutos.',
}

/**
 * Clasifica el motivo de un rechazo. Pura y total: cualquier valor devuelve
 * algo valido y nunca lanza.
 *
 * Devuelve `null` cuando NO hay nada que mostrarle a la persona, que hoy es
 * solo la cancelacion: abandonar la pagina no es un fallo, y seria feo que al
 * navegar fuera apareciera un cartel de error.
 */
export function clasificarErrorIgp(motivo: unknown): TipoErrorIgp | null {
  if (!esErrorIgp(motivo)) return 'desconocido'
  if (motivo.codigo === 'cancelado') return null
  return motivo.codigo
}

const ESTADO_INICIAL: EstadoSismos = {
  sismos: [],
  cargando: true,
  error: null,
  truncado: false,
}

/**
 * Carga los sismos reportados de la zona de Chupaca una sola vez, al montar.
 * No reintenta ni refresca: la API del IGP no es de tiempo real y un poll
 * agregaria carga a un servicio publico sin beneficio para esta vista.
 */
export function useSismos(): EstadoSismos {
  const [estado, setEstado] = useState<EstadoSismos>(ESTADO_INICIAL)

  useEffect(() => {
    // Dos mecanismos distintos, y ninguno sobra:
    //
    // 1) `controlador.abort()` CANCELA la peticion de verdad: corta la conexion
    //    en vez de dejarla corriendo para tirar su resultado. Es lo que
    //    corresponde hacerle a un servicio publico.
    //
    // 2) `vigente` cierra una carrera que el abort NO cubre. Verificado leyendo
    //    el cliente (src/lib/igp/client.ts:294-308): el codigo 'cancelado' se
    //    produce DENTRO del catch, o sea solo si `fetch` o `response.json()`
    //    alcanzaron a lanzar. Si la respuesta ya habia llegado y se parseo,
    //    abortar despues no rechaza nada y el `.then` viejo corre igual. Sin
    //    esta guarda, la respuesta de un efecto ya descartado pisa a la
    //    vigente, y eso pasa en cada montaje bajo StrictMode.
    let vigente = true
    const controlador = new AbortController()

    fetchResultadoSismos({ signal: controlador.signal })
      .then(({ sismos, truncado }) => {
        if (!vigente) return
        setEstado({ sismos, cargando: false, error: null, truncado })
      })
      .catch((motivo: unknown) => {
        // La cancelacion se filtra ANTES que `vigente`, y a proposito: es la
        // salida que explica POR QUE no se muestra nada, en vez de taparlo con
        // un generico "este efecto ya no manda".
        const tipo = clasificarErrorIgp(motivo)
        if (tipo === null) return
        if (!vigente) return

        // El detalle tecnico va a consola, entero y sin aplanar (conserva stack
        // y `cause`), para quien depura. A pantalla solo va la traduccion.
        console.error('useSismos: fallo la consulta a la API del IGP', motivo)
        setEstado({
          sismos: [],
          cargando: false,
          error: MENSAJES_ERROR_IGP[tipo],
          truncado: false,
        })
      })

    return () => {
      vigente = false
      controlador.abort()
    }
  }, [])

  return estado
}
