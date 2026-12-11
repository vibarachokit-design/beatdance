import { useEffect, useRef } from 'react'
import { startGame, stopGame } from '@/game/boot'

export default function Home() {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    startGame(canvas)
    return () => stopGame()
  }, [])

  return (
    <div id="game-root" data-state="loading">
      <canvas id="game-canvas" ref={canvasRef} />

      <section id="loading-screen" className="screen loading-screen">
        <div className="loading-mark">NB</div>
        <p className="eyebrow">PREPARANDO LA PISTA</p>
        <div className="loading-track"><span /></div>
      </section>

      <section id="title-screen" className="screen title-screen hidden">
        <div className="title-panel">
          <div className="brand-line"><span>BEAT DANCE STUDIO</span><b>01</b></div>
          <p className="eyebrow">NOVA PRESENTA</p>
          <h1>BEAT<br /><em>DANCE</em></h1>
          <p className="title-copy">Cada flecha es un paso de tu bailarín. Encadena combos, sostén las notas largas y no dejes caer tu energía.</p>

          <div className="setup">
            <div className="setup-row">
              <span className="setup-label">PERSONAJE</span>
              <div className="seg char-seg" role="group" aria-label="Personaje">
                <button data-char="nova">NOVA</button>
                <button data-char="chico">CHICO DE LAS CONCHAS</button>
              </div>
            </div>
            <div className="setup-row">
              <span className="setup-label">DIFICULTAD</span>
              <div className="seg" role="group" aria-label="Dificultad">
                <button data-diff="easy">FÁCIL<i>1</i></button>
                <button data-diff="normal">NORMAL<i>2</i></button>
                <button data-diff="hard">DIFÍCIL<i>3</i></button>
              </div>
            </div>
            <div className="setup-row">
              <span className="setup-label">CANCIÓN</span>
              <div className="song-list">
                <button className="song-card" data-song="neon-district"><b>NEON DISTRICT</b><small>Sintetizada · 112 BPM</small></button>
                <button id="custom-song-card" className="song-card hidden" data-song="custom"><b id="custom-song-title">TU CANCIÓN</b><small id="custom-song-meta">—</small></button>
                <label className="song-upload">
                  <input id="song-file" type="file" accept="audio/*,.mp3,.m4a,.ogg,.wav" />
                  <span>＋ CARGAR MP3</span>
                </label>
              </div>
              <div id="song-status" className="song-status" aria-live="polite" />
              <div id="bpm-tools" className="bpm-tools hidden">
                <span title="Pulsos por minuto">BPM</span>
                <button data-bpm="half" title="Mitad">÷2</button>
                <button data-bpm="-1" title="−1 BPM">−</button>
                <input id="bpm-input" type="number" min="50" max="240" step="0.5" aria-label="BPM" />
                <button data-bpm="+1" title="+1 BPM">+</button>
                <button data-bpm="double" title="Doble">×2</button>
                <button data-bpm="nudge-" title="Adelantar flechas 10 ms">◀</button>
                <button data-bpm="nudge+" title="Atrasar flechas 10 ms">▶</button>
                <button data-bpm="auto" title="Volver a detectar">AUTO</button>
              </div>
            </div>
          </div>

          <button id="start-button" className="primary-button">JUGAR <span>ESPACIO</span></button>
          <button id="calibrate-button" className="secondary-button calibrate-button">CALIBRAR AUDIO <b id="latency-value">0 ms</b></button>
          {import.meta.env.DEV && <a href="?lab" className="lab-link">MOTION LAB</a>}
          <div className="control-hint">
            <div><kbd>←</kbd><kbd>↓</kbd><kbd>↑</kbd><kbd>→</kbd></div>
            <p>Flechas o WASD · mantén pulsadas las notas largas · <strong>Espacio</strong> activa Neon Rush</p>
          </div>
          <div className="best-line"><span id="best-label">RÉCORD</span><strong id="best-score">000 000</strong></div>
          <div className="vb-credit">
            <img src="./vb-badge.webp" alt="Logo Estudio Creativo Vibarachokit" width="40" height="40" />
            <span>Creado por <b>Vibarachokit (Ibar Araya)</b>Estudio Creativo Vibarachokit
              <a className="vb-wa" href="https://wa.me/56995436140" target="_blank" rel="noopener" aria-label="Escribir por WhatsApp a Vibarachokit">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.6-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.8 11.9 11.9 0 0 0 4.6 4c1.7.7 2.4.8 3.2.7.5-.1 1.5-.6 1.8-1.2.2-.6.2-1.1.1-1.2l-.4-.2Z" /></svg>+56 9 9543 6140
              </a>
            </span>
          </div>
        </div>
        <div className="title-footer"><span>9 BAILES · 2 PERSONAJES</span><span>BAILE REACTIVO</span><span>TU PROPIA MÚSICA</span></div>
      </section>

      <section id="calib-screen" className="screen modal-screen hidden">
        <div className="modal-card calib-card">
          <p className="eyebrow">CALIBRACIÓN DE AUDIO</p>
          <h2>RETRASO</h2>
          <p id="calib-hint" className="calib-hint" />
          <button id="calib-pad" className="calib-pad" aria-label="Tocar al ritmo"><span id="calib-count">TOCA AQUÍ</span></button>
          <div className="calib-result"><span>AJUSTE</span><b id="calib-value">0 ms</b></div>
          <div className="calib-nudge">
            <button data-lat="-10" aria-label="Menos 10 ms">−10</button>
            <input id="calib-range" type="range" min="-100" max="400" step="5" aria-label="Retraso en milisegundos" />
            <button data-lat="10" aria-label="Más 10 ms">+10</button>
          </div>
          <button id="calib-start" className="primary-button">EMPEZAR PRUEBA</button>
          <button id="calib-save" className="secondary-button">LISTO</button>
        </div>
      </section>

      <div id="hud" className="hidden">
        <div className="score-block">
          <span>PUNTUACIÓN</span>
          <strong id="score-value">000 000</strong>
          <div id="combo-value" className="combo-value">0 <small>COMBO</small></div>
        </div>
        <div className="song-block">
          <span id="song-label">NEON DISTRICT · 112 BPM</span>
          <div className="song-track"><i id="song-progress-fill" /></div>
        </div>
        <div className="hud-actions">
          <button id="mute-button" className="icon-button" aria-label="Activar o silenciar sonido">SONIDO</button>
          <button id="pause-button" className="icon-button" aria-label="Pausar">PAUSA</button>
        </div>
        <div className="energy-block">
          <div><span>ENERGÍA</span><b id="energy-value">68%</b></div>
          <div className="meter energy-meter"><i id="energy-fill" /></div>
        </div>
      </div>

      <aside id="note-highway" className="hidden" aria-label="Carriles de ritmo">
        <div className="highway-heading"><span>SINCRONÍA</span><b>LIVE</b></div>
        <div id="note-layer" />
        <div className="hit-line" />
        <div id="receptors">
          <button className="receptor lane-0" data-lane="0" aria-label="Flecha izquierda">←</button>
          <button className="receptor lane-1" data-lane="1" aria-label="Flecha abajo">↓</button>
          <button className="receptor lane-2" data-lane="2" aria-label="Flecha arriba">↑</button>
          <button className="receptor lane-3" data-lane="3" aria-label="Flecha derecha">→</button>
        </div>
        <div className="rush-block">
          <div><span>NEON RUSH</span><b>ESPACIO</b></div>
          <div className="meter rush-meter"><i id="rush-fill" /></div>
        </div>
      </aside>

      <div id="judgement" aria-live="polite" />
      <div id="countdown" className="hidden">3</div>
      <div id="rush-banner" className="hidden">NEON RUSH <span>×2</span></div>
      <div id="milestone" className="hidden" aria-live="polite" />

      <div id="touch-controls" className="hidden">
        <button data-lane="0" className="lane-0" aria-label="Izquierda">←</button>
        <button data-lane="1" className="lane-1" aria-label="Abajo">↓</button>
        <button data-lane="2" className="lane-2" aria-label="Arriba">↑</button>
        <button data-lane="3" className="lane-3" aria-label="Derecha">→</button>
      </div>

      <section id="pause-screen" className="screen modal-screen hidden">
        <div className="modal-card">
          <p className="eyebrow">LA PISTA ESTÁ EN ESPERA</p>
          <h2>PAUSA</h2>
          <button id="resume-button" className="primary-button">CONTINUAR <span>ESC</span></button>
          <button id="pause-restart-button" className="secondary-button">REINICIAR COREOGRAFÍA</button>
          <button id="pause-title-button" className="text-button">VOLVER AL INICIO</button>
        </div>
      </section>

      <section id="results-screen" className="screen results-screen hidden">
        <div className="results-card">
          <p id="result-kicker" className="eyebrow">COREOGRAFÍA COMPLETA</p>
          <div className="result-heading"><div><h2 id="result-title">¡PISTA ENCENDIDA!</h2><p id="result-subtitle">Neon District</p></div><strong id="result-grade">S</strong></div>
          <div className="result-score"><span>PUNTUACIÓN</span><b id="result-score">000 000</b><small id="new-record" className="hidden">NUEVO RÉCORD</small></div>
          <div className="result-grid">
            <div><span>PRECISIÓN</span><b id="result-accuracy">0%</b></div>
            <div><span>COMBO MÁXIMO</span><b id="result-combo">0</b></div>
            <div><span>PERFECT</span><b id="result-perfect">0</b></div>
            <div><span>GREAT</span><b id="result-great">0</b></div>
            <div><span>GOOD</span><b id="result-good">0</b></div>
            <div><span>MISS</span><b id="result-miss">0</b></div>
            <div><span>NOTAS LARGAS</span><b id="result-holds">—</b></div>
          </div>
          <button id="result-restart-button" className="primary-button">BAILAR OTRA VEZ <span>R</span></button>
          <button id="result-title-button" className="text-button">VOLVER AL INICIO</button>
        </div>
      </section>
    </div>
  )
}
