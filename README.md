# BEAT DANCE — NOVA

Juego rítmico 3D para navegador protagonizado por la Guerrera Urbana, con el modelo GLB rigueado y optimizado creado a partir de la imagen original.

## Objetivo

Completa la coreografía sin quedarte sin energía. Pulsa cada flecha cuando alcance su receptor, **mantén pulsadas las notas largas** hasta el final, encadena combos y activa **Neon Rush** para duplicar temporalmente la puntuación.

## Controles

- **Flechas / WASD:** cuatro direcciones de ritmo (mantener pulsado en las notas largas).
- **Espacio:** empezar, activar Neon Rush cuando el medidor esté lleno o reanudar.
- **1 / 2 / 3:** dificultad Fácil / Normal / Difícil (en el inicio).
- **C:** abrir la calibración de audio (en el inicio).
- **Esc:** pausar o continuar. **M:** sonido. **R:** repetir desde resultados.
- En pantallas táctiles se muestran cuatro botones de dirección (también sirven para mantener).

## Novedades v2

- **Baile reactivo:** cada flecha es un paso de NOVA. ← y → apuntan hacia ese lado de la pantalla (con el brazo que esté de ese lado, aunque el clip la gire), ↑ lanza los brazos arriba con un salto y ↓ empuja hacia abajo con el torso. Las notas largas mantienen el gesto. Un fallo la hace tropezar y los combos 25/50/100/150… disparan un giro completo con brazos arriba, partículas y barrido de cámara.
- **Brazos y hombros por delante:** `armGuard.ts` (v2) adelanta un poco los hombros, mantiene codos y manos delante del pecho y empuja los brazos fuera del torso y la pelvis. El volumen del cuerpo se mide a partir de la malla real. La corrección se aplica después de los clips y de los gestos.
- **Dificultades:** Fácil / Normal / Difícil cambian la velocidad de las flechas, el margen de acierto, la energía inicial, el daño por fallo y la densidad de la coreografía. Cada canción y dificultad guarda su propio récord.
- **Calibración de audio:** una prueba de 24 golpes mide el retraso de tus audífonos o parlantes (mediana recortada) y lo guarda. También se ajusta a mano con el deslizador o con ±10 ms.
- **Tu propia música:** carga un MP3, M4A, OGG o WAV. El juego detecta el BPM (autocorrelación del flujo espectral) y la fase del compás (priorizando el bombo), y genera la coreografía a partir de los golpes reales de la canción. Si las flechas no calzan, usa ÷2 / ×2, ± o ◀ ▶ (10 ms), o AUTO. La última canción queda guardada en el navegador (IndexedDB).
- **Notas largas y dobles:** notas largas con estela y bonificación al sostenerlas hasta el final; soltarlas antes rompe el combo. Las notas dobles salen en tiempos fuertes.
- **Cámara dinámica:** golpe de cámara en los PERFECT, órbita y acercamiento durante el Neon Rush, y barrido en los hitos de combo.

## Sistemas

- Valoraciones Perfect, Great, Good y Miss por precisión temporal. El instante de cada pulsación se toma del evento del teclado o de la pantalla (no del cuadro de juego) y se corrige con la calibración.
- Puntuación por combo, energía, notas dobles y largas, y dificultad progresiva.
- Neon Rush cargado mediante aciertos: multiplicador ×2 durante 16 pulsos.
- Cuatro clips Mixamo (Salsa, Running Man, Hip Hop A/B) sincronizados al BPM de la canción elegida.
- Música original sintetizada con Web Audio (Neon District, 112 BPM) o tu propio archivo.
- Récords, dificultad, calibración y ajustes de BPM se guardan en `localStorage`. La última canción se guarda en IndexedDB. Todo es local al navegador.

## Ejecución

```bash
npm install
npm run dev
```

Producción:

```bash
npm run build
npm run preview
```

## Técnica

Three.js + TypeScript + React para el montaje. La lógica usa un bucle fijo a 60 Hz y no provoca renderizados de React por fotograma. El avatar conserva 55 huesos, materiales y piel, con una malla optimizada a aproximadamente 179 000 triángulos y cuatro clips retargetados desde los FBX de Mixamo. La escena usa geometría paramétrica, instancing, partículas con pool y shader propio para la pantalla LED.

## Motion Lab
Añadir `?lab` a la URL (en `npm run dev` también aparece un enlace en el inicio). Reproduce los cuatro clips integrados sin retargeting ni movimientos procedurales, permite inspeccionar el esqueleto, avanzar por fotogramas y sincronizar un MP3 local con BPM manual. Los tiempos por clip son estimaciones editables. El modo de juego original conserva su música sintetizada y sus controles.
