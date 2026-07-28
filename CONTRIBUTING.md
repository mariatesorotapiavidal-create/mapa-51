# Cómo contribuir a mapa51

Gracias por querer ayudar. Este documento es corto, pero las reglas sobre datos no
son negociables: este mapa habla de un desastre real con personas fallecidas, y un
dato equivocado acá no es un bug cosmético.

---

## Las tres reglas que importan

### 1. No inventes datos. Nunca.

Si no puedes verificar una coordenada, una cifra o una fecha contra una fuente
primaria, **no la pongas**. Registra el vacío en su lugar.

Un dato faltante es honesto. Un dato inventado en un mapa es una mentira con
apariencia de autoridad.

Esto aplica en particular a las coordenadas. Si un lugar no tiene ubicación
verificable, se marca como no disponible y no se dibuja. No se aproxima, no se
deriva por trigonometría desde una descripción textual, no se "estima".

### 2. Toda cifra lleva su unidad y su fecha de corte.

Los tipos del proyecto lo exigen y no compilan sin eso. No es burocracia:

- Los damnificados pasaron de ~300 a 2 764 en nueve días. Una cifra sin fecha de
  corte es información defectuosa.
- "300 familias" y "300 damnificados" difieren por un factor de seis. Las dos
  aparecieron en prensa como si fueran lo mismo.

### 3. Toda fuente se verifica en el original.

No cites resúmenes ni artículos que citan a otros. Ve al IGP, al COEN-INDECI, a El
Peruano, a OpenStreetMap.

Wikipedia publicó el epicentro de este sismo en latitud **norte**, frente a México.
Por eso existe el test que rechaza cualquier latitud positiva.

---

## Flujo de trabajo

```bash
pnpm install
pnpm test         # deben pasar todos antes de empezar
```

1. Abre un issue antes de trabajar en algo grande, para no duplicar esfuerzo.
2. Rama desde `main`.
3. **TDD**: escribe el test primero, compruébalo en rojo, después implementa.
4. Antes de abrir el PR:
   ```bash
   pnpm test
   pnpm lint                                   # debe quedar en cero warnings
   npx tsc --noEmit -p tsconfig.app.json
   ```
5. Commits con [Conventional Commits](https://www.conventionalcommits.org/):
   `feat:`, `fix:`, `docs:`, `test:`, `refactor:`, `chore:`

No ejecutes `pnpm build` como parte del flujo de contribución.

---

## Sobre los tests

Un test que no falla cuando rompes el código no es un test.

Este proyecto ya tuvo dos casos reales de tests que mentían:

- Un guard de desmontaje cuyo test seguía en verde después de borrar el guard.
- Un mock de MapLibre que emitía `load` una segunda vez tras `setStyle`. **La
  librería real no hace eso.** El test pasaba y la aplicación mostraba un rectángulo
  gris vacío en producción.

Si mockeas una librería, verifica en su documentación qué hace de verdad. Y si dudas
de un test, bórralo temporalmente el código que prueba y comprueba que se pone rojo.

---

## Convenciones de código

- **TypeScript estricto.** Sin `any` sin justificación escrita en un comentario.
- **Comentarios en español**, identificadores en inglés.
- Los comentarios explican **por qué**, no qué. El qué ya está en el código.
- Si documentas una limitación o una trampa, incluye cómo la verificaste.

---

## Si vas a tocar la capa de datos

`src/data/` contiene únicamente datos verificados. `src/muestra/` contiene el
prototipo ficticio. **No los mezcles.**

Todo dato ficticio debe estar marcado de forma redundante: en el tipo, en el nombre
del archivo, en la carpeta, en el contenido y en la interfaz. Si esa redundancia te
parece excesiva, recuerda que basta una captura de pantalla fuera de contexto para
que un dato inventado circule como real.

---

## Si vas a trabajar en la capa colaborativa de fotos

Todavía no existe, y tiene requisitos legales que hay que entender antes de escribir
código. Resumidos:

- **Solo infraestructura y vía pública.** No se documentan personas. Eso no es una
  preferencia estética: elimina la mayor parte del riesgo legal de raíz, en vez de
  gestionarlo.
- **Blur irreversible de rostros y strip de EXIF antes de almacenar.** No después, y
  sin guardar el original "por si acaso". En Perú la responsabilidad es objetiva
  (Ley 29733, art. 38) y no existe puerto seguro para intermediarios en materia de
  protección de datos.
- **El EXIF sirve para leer la coordenada, no para publicarse.** Trae el número de
  serie del dispositivo, que enlaza entre sí todas las fotos de una persona.
- **La coordenada pública se agrega a manzana o centro poblado.** Truncar decimales
  no anonimiza: cuatro decimales dan unos 11 metros, que identifican una vivienda.
- **El dataset abierto publica la URL de la foto, no el binario.** Así una supresión
  en origen surte efecto en todos los clones. Es el patrón de Panoramax.

---

## Consultas

Abre un issue. Y si eres de Junín y algo que muestra este mapa está mal, dilo — ese
reporte vale más que cualquier funcionalidad nueva.
