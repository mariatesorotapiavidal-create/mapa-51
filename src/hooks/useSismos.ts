// Hook que consume el cliente del IGP y expone carga / datos / error.
import { useEffect, useState } from 'react'
import { fetchSismos } from '../lib/igp/client'
import type { Sismo } from '../lib/igp/types'

export interface EstadoSismos {
  sismos: Sismo[]
  cargando: boolean
  /** Mensaje ya legible para mostrar en pantalla, o null si no hubo error. */
  error: string | null
}

const ERROR_GENERICO = 'No se pudieron cargar los sismos del IGP'

/**
 * Normaliza cualquier motivo de rechazo a un string mostrable. Un `catch` en
 * JS puede recibir cualquier valor, no solo Error; sin esto se terminaria
 * pintando "[object Object]" al usuario.
 */
function mensajeDeError(motivo: unknown): string {
  return motivo instanceof Error ? motivo.message : ERROR_GENERICO
}

/**
 * Carga los sismos reportados de la zona de Chupaca una sola vez, al montar.
 * No reintenta ni refresca: la API del IGP no es de tiempo real y un poll
 * agregaria carga a un servicio publico sin beneficio para esta vista.
 */
export function useSismos(): EstadoSismos {
  const [estado, setEstado] = useState<EstadoSismos>({
    sismos: [],
    cargando: true,
    error: null,
  })

  useEffect(() => {
    // Guarda de desmontaje: si el componente muere antes de que resuelva la
    // promesa, no se escribe estado sobre un hook que ya no existe.
    let vigente = true

    fetchSismos()
      .then((sismos) => {
        if (!vigente) return
        setEstado({ sismos, cargando: false, error: null })
      })
      .catch((motivo: unknown) => {
        if (!vigente) return
        setEstado({ sismos: [], cargando: false, error: mensajeDeError(motivo) })
      })

    return () => {
      vigente = false
    }
  }, [])

  return estado
}
