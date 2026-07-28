// ===========================================================================
//
//   ███  TODO LO QUE HAY EN ESTE ARCHIVO ES INVENTADO  ███
//
//   Ni uno solo de estos reportes ocurrio. No hay una via con grietas en
//   Ahuac, no hay un muro caido en Viques, no hay nadie que los haya
//   reportado. Los escribio un programa para poder MIRAR como se veria el
//   mapa con puntos que llevan foto, antes de construir la capa colaborativa
//   de verdad. Es una maqueta de diseño, no una funcionalidad.
//
//   POR QUE ESTO MERECE UN CARTEL TAN GRANDE
//
//   El resto del proyecto documenta un desastre real: el sismo de Chupaca del
//   18 de julio de 2026, con 5 personas fallecidas. La regla del proyecto es
//   no inventar datos NUNCA. Este archivo es la unica excepcion autorizada, y
//   el precio de esa excepcion es que lo ficticio se declare de forma
//   redundante, en las cinco capas por las que puede escaparse:
//
//     1. En la CARPETA       -> src/muestra/, separada de src/data/.
//     2. En el NOMBRE        -> *.muestra.ts.
//     3. En el TIPO          -> `ficticio: true` obligatorio (ver abajo).
//     4. En la IMAGEN        -> "MUESTRA FICTICIA" escrito dentro del SVG.
//     5. En la INTERFAZ      -> banner permanente + distintivo en cada popup.
//
//   Si alguien saca una captura de pantalla de este mapa y la comparte fuera
//   de contexto, la captura tiene que delatarse sola. De ahi que las imagenes
//   sean SVG sinteticos planos y no fotografias: una foto realista de daño
//   circulando sin contexto convertiria a este proyecto en fuente de la misma
//   desinformacion que existe para combatir.
//
//   ESTE ARCHIVO Y SU CARPETA SE BORRAN ENTEROS cuando lleguen los reportes
//   reales. No se editan para "reutilizarlos": se borran. Ver mas abajo
//   "COMO SE REEMPLAZA ESTA MUESTRA POR DATOS REALES".
//
//   src/data/ es sagrado: ahi van datos reales verificados, con su fuente.
//   Aca no hay ninguna fuente que citar porque no hay nada que citar.
//
// ===========================================================================

// Las 8 imagenes se importan (y no se arman con strings de ruta) para que el
// bundler las procese como assets: si alguien borra un SVG, esto no compila,
// en vez de romperse en silencio con un 404 en produccion.
import foto01 from './muestra-01.svg'
import foto02 from './muestra-02.svg'
import foto03 from './muestra-03.svg'
import foto04 from './muestra-04.svg'
import foto05 from './muestra-05.svg'
import foto06 from './muestra-06.svg'
import foto07 from './muestra-07.svg'
import foto08 from './muestra-08.svg'

/**
 * El texto que va escrito DENTRO de cada SVG y que se repite en cada popup.
 *
 * Vive aca, en una sola constante, para que la imagen, la interfaz y los tests
 * no puedan decir cosas distintas. Los tests de reportes.muestra.test.ts
 * comprueban que este texto exacto aparece dentro de los 8 archivos.
 */
export const TEXTO_MARCA_AGUA = 'MUESTRA FICTICIA'

/**
 * Un reporte ciudadano INVENTADO.
 *
 * EL CAMPO `ficticio` NO ES DECORATIVO Y NO SE PUEDE OMITIR.
 *
 * Esta declarado como el tipo literal `true`, no como `boolean`. La diferencia
 * es todo el punto:
 *
 *   - `ficticio: boolean`  -> se puede escribir `false` y el dato inventado
 *                             pasa por real sin que nadie se entere.
 *   - `ficticio?: true`    -> se puede olvidar.
 *   - `ficticio: true`     -> el compilador EXIGE escribirlo y solo acepta
 *                             `true`. Un `false` no compila.
 *
 * O sea: el sistema de tipos impide construir un ReporteMuestra que no se
 * declare ficticio. La marca no es una convencion que haya que recordar; es un
 * error de compilacion si falta.
 *
 * Y al reves: `ReporteMuestra` NO es asignable a ningun tipo de dato real de
 * este proyecto (`Sismo`, `FeatureDistrito`), asi que tampoco puede colarse por
 * una funcion que espere datos verificados.
 */
export interface ReporteMuestra {
  /** Siempre `true`. Ver el comentario de la interfaz: es una barrera de tipos. */
  readonly ficticio: true
  /** Lleva "ficticio" en el texto para que se note en cualquier log, URL o export. */
  readonly id: string
  readonly lat: number
  readonly lon: number
  /** Fecha ISO local "AAAA-MM-DD". Nunca se pinta cruda: se formatea a DD/MM/AAAA. */
  readonly fecha: string
  /** Distrito real que contiene el punto. Solo para trazabilidad del prototipo. */
  readonly distrito: string
  /** Tipo de daño, generico y en español. Nada atribuible a una direccion concreta. */
  readonly descripcion: string
  /** URL del SVG sintetico. NUNCA una fotografia. */
  readonly foto: string
}

/**
 * Los 8 reportes de la maqueta.
 *
 * DE DONDE SALEN LAS COORDENADAS (lo unico real de este archivo): son puntos
 * INTERIORES de los poligonos de src/data/distritos.geo.json, los limites
 * distritales de OSM. Se obtuvieron con un barrido sobre el bbox de cada
 * poligono, quedandose con el punto interior mas alejado del borde (>= 0.85 km
 * en el peor caso, Viques).
 *
 * No es un capricho: si los puntos cayeran en el vacio, el prototipo no
 * mostraria lo unico que se quiere evaluar, que es como queda el LAYOUT del
 * mapa cuando hay puntos con foto repartidos por los distritos. Que caigan
 * dentro esta verificado por test, con una implementacion de ray casting
 * independiente de la que los produjo.
 *
 * Las fechas son posteriores al sismo (18/07/2026) porque un reporte de daño
 * anterior al evento no tendria ningun sentido ni siquiera en una maqueta.
 */
export const REPORTES_MUESTRA: readonly ReporteMuestra[] = [
  {
    ficticio: true,
    id: 'ficticio-01',
    lat: -12.08542,
    lon: -75.3376,
    fecha: '2026-07-19',
    distrito: 'Ahuac',
    descripcion: 'Vía con grietas',
    foto: foto01,
  },
  {
    ficticio: true,
    id: 'ficticio-02',
    lat: -12.0843,
    lon: -75.34604,
    fecha: '2026-07-20',
    distrito: 'Ahuac',
    descripcion: 'Muro perimetral caído',
    foto: foto02,
  },
  {
    ficticio: true,
    id: 'ficticio-03',
    lat: -12.21739,
    lon: -75.29332,
    fecha: '2026-07-20',
    distrito: 'Chongos Bajo',
    descripcion: 'Poste inclinado',
    foto: foto03,
  },
  {
    ficticio: true,
    id: 'ficticio-04',
    lat: -12.13061,
    lon: -75.30738,
    fecha: '2026-07-21',
    distrito: 'San Juan de Iscos',
    descripcion: 'Tapia de adobe agrietada',
    foto: foto04,
  },
  {
    ficticio: true,
    id: 'ficticio-05',
    lat: -12.20523,
    lon: -75.24407,
    fecha: '2026-07-22',
    distrito: 'Chupuro',
    descripcion: 'Fachada con fisuras',
    foto: foto05,
  },
  {
    ficticio: true,
    id: 'ficticio-06',
    lat: -12.16011,
    lon: -75.23245,
    fecha: '2026-07-23',
    distrito: 'Viques',
    descripcion: 'Techo de calamina desprendido',
    foto: foto06,
  },
  {
    ficticio: true,
    id: 'ficticio-07',
    lat: -12.18657,
    lon: -75.21215,
    fecha: '2026-07-24',
    distrito: 'Huacrapuquio',
    descripcion: 'Canal de riego obstruido',
    foto: foto07,
  },
  {
    ficticio: true,
    id: 'ficticio-08',
    lat: -12.13575,
    lon: -75.22341,
    fecha: '2026-07-25',
    distrito: 'Huayucachi',
    descripcion: 'Vereda hundida',
    foto: foto08,
  },
]

// ===========================================================================
// COMO SE REEMPLAZA ESTA MUESTRA POR DATOS REALES
//
// Lo que sigue no es una lista de deseos: es lo que hay que resolver ANTES de
// aceptar la primera foto de una persona real. Mientras algo de esto falte, la
// capa se queda como maqueta.
//
// 1) QUE CAMBIA EN LOS CAMPOS
//
//    - `ficticio: true` DESAPARECE. No se pone en false: el tipo deja de
//      existir. `ReporteMuestra` se reemplaza por un `Reporte` que vive en otro
//      modulo, y esta carpeta entera se borra. Mientras los dos tipos convivan,
//      un dato de muestra no puede pasar por real porque no son asignables.
//    - `foto: string` deja de ser la URL de un asset del bundle y pasa a ser la
//      URL de un objeto en almacenamiento, con su version en miniatura aparte
//      (no se sirve el original de 4 MB para un popup de 220 px).
//    - `fecha` deja de alcanzar: hace falta el instante con zona horaria
//      (America/Lima) y, por separado, la fecha en que se MODERO. No son la
//      misma.
//    - `distrito` deja de ser un texto suelto y pasa a derivarse de la
//      geometria (que poligono contiene al punto), no de lo que alguien tipeo.
//    - `descripcion` pasa a ser texto de un tercero: se escribe con textContent
//      -como ya hace crearContenidoPopupMuestra- y nunca con innerHTML.
//    - APARECEN campos que hoy no tienen sentido: `estado` (pendiente /
//      aprobado / rechazado), `precisionUbicacionM`, `fuente` (quien lo envio),
//      y la licencia con la que esa persona cedio la imagen.
//
// 2) QUE FALTA CONSTRUIR (nada de esto existe hoy)
//
//    - MODERACION previa a la publicacion. Una capa abierta sobre un desastre
//      recibe fotos equivocadas, duplicadas y malintencionadas. Publicar sin
//      revisar convierte al proyecto en el problema. Ningun reporte se pinta
//      antes de ser aprobado por una persona.
//    - BLUR DE ROSTROS y de placas, aplicado en el servidor y de forma
//      IRREVERSIBLE, sobre la imagen que se guarda. No un filtro CSS: eso solo
//      esconde, el original se sigue descargando. En una zona en emergencia hay
//      gente fotografiada en su peor dia; su cara no es dato publico.
//    - STRIP DE EXIF antes de guardar. Una foto de celular trae GPS con
//      precision de metros, modelo del equipo y numero de serie: publicar el
//      EXIF es publicar la direccion exacta de la casa dañada y de quien la
//      fotografio. La ubicacion que se muestra debe ser la que la persona
//      ACEPTO compartir, redondeada, no la que venia escondida en el archivo.
//    - ALMACENAMIENTO. Hoy el proyecto es 100% estatico y sin backend: no hay
//      donde subir nada, no hay quien lo modere y no hay a quien reclamarle.
//      Hace falta bucket + base de datos + endpoint de carga con limite de
//      tamaño y de frecuencia, y una politica de retencion y de borrado a
//      pedido de la persona que envio la foto.
//    - CONSENTIMIENTO Y LICENCIA explicitos en el momento de subir, y una via
//      de contacto para pedir que se baje una imagen.
//
// 3) QUE SE PUEDE APROVECHAR
//
//    El patron de fuente GeoJSON + capa + popup de src/muestra/muestra.logica.ts
//    sirve tal cual: cambia de donde salen los datos, no como se dibujan. El
//    popup ya escribe con textContent, que es lo que hara falta cuando el texto
//    lo escriba un tercero.
// ===========================================================================
