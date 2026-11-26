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

## Novedades v3

- **Dos personajes:** NOVA y el **Chico de las conchas**, que se eligen en la portada. El personaje se carga al elegirlo y la elección queda guardada.
- **9 bailes:** a Salsa, Running Man y Hip Hop A/B se suman Shuffling, Moonwalk, Hip Hop Dancing, Breakdance 1990 y Northern Soul Floor Combo. Las 5 animaciones FBX de Mixamo se pasaron a cada personaje con retargeting por dirección de hueso, que corrige la diferencia entre la pose T y la pose A y escala la cadera según el largo de pierna. También se neutraliza el desplazamiento horizontal, para que el Moonwalk no saque al personaje del escenario. Los archivos resultantes son `public/assets/nova-dances.glb` y `chico-dances.glb`.
- **Brazos sin cruzar:** cada mano se queda en su lado del cuerpo, con más separación a la altura de la cadera. La portada usa el Shuffle, que mira siempre de frente. En el breakdance y el trabajo de suelo, el corrector y los gestos se apagan solos.

### Reparación del Chico de las conchas

El modelo original traía el esqueleto de NOVA agrandado un 10 %, pero el Chico tiene los brazos unos 8 cm más largos. La mano quedaba pegada a la punta de los dedos del esqueleto, y las costuras tenían pesos distintos a cada lado, lo que abría grietas negras al bailar. `tools/refit.py` hace lo siguiente:

- reajusta hombro, codo, muñeca y mano al eje real del brazo de la malla, y escala los dedos;
- recalcula los pesos de piel de los brazos según la distancia a cada hueso, y los suaviza;
- une los pesos en todas las costuras.

Uso: `python3 tools/refit.py original.glb reparado.glb`. Después de reparar hay que volver a generar los bailes para ese esqueleto. Además, el corrector de brazos ahora impide que codos, manos y puños crucen la línea media, para que los antebrazos no se atraviesen.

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
