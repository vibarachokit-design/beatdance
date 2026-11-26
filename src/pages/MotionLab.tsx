import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { ArmGuard } from '../game/armGuard'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'

export default function MotionLab() {
  const host = useRef<HTMLDivElement>(null)
  const audio = useRef<HTMLAudioElement>(null)
  const runtime = useRef<{ mixer: THREE.AnimationMixer; clips: THREE.AnimationClip[]; action?: THREE.AnimationAction; helper: THREE.SkeletonHelper; guard: ArmGuard } | null>(null)
  const [guardStrength, setGuardStrength] = useState(85)
  const guardRef = useRef(85)
  useEffect(()=>{guardRef.current=guardStrength},[guardStrength])
  const [clips, setClips] = useState<THREE.AnimationClip[]>([])
  const [selected, select] = useState(0)
  const [playing, play] = useState(false)
  const [bpm, setBpm] = useState(112)
  const [beats, setBeats] = useState(22)
  const [sync, setSync] = useState(false)
  const [skeleton, setSkeleton] = useState(false)
  const [position, setPosition] = useState(0)
  const [status, setStatus] = useState('Cargando NOVA…')
  const [song, setSong] = useState('')
  const clock = useRef({playing:false, bpm:112, beats:22, sync:false})
  useEffect(() => { clock.current = {playing,bpm,beats,sync} }, [playing,bpm,beats,sync])
  useEffect(() => {
    const el = host.current!; let disposed = false; let frame = 0; let model: THREE.Group | undefined
    const scene = new THREE.Scene(); scene.background = new THREE.Color(0x101020)
    const camera = new THREE.PerspectiveCamera(38,1,.01,100); camera.position.set(0,1.25,3.5)
    const renderer = new THREE.WebGLRenderer({antialias:true}); renderer.setPixelRatio(Math.min(devicePixelRatio,1.5)); el.appendChild(renderer.domElement)
    const controls = new OrbitControls(camera,renderer.domElement); controls.target.set(0,.85,0); controls.update()
    scene.add(new THREE.HemisphereLight(0xffffff,0x58446d,2.2)); const key = new THREE.DirectionalLight(0xffffff,3); key.position.set(3,5,4); scene.add(key)
    const grid = new THREE.GridHelper(8,32,0x7952b8,0x35354a); scene.add(grid)
    const resize = () => { const w=el.clientWidth,h=el.clientHeight; renderer.setSize(w,h); camera.aspect=w/Math.max(1,h); camera.updateProjectionMatrix() }; const observer=new ResizeObserver(resize); observer.observe(el); resize()
    new GLTFLoader().loadAsync('./assets/guerrera-mixamo.glb').then(g => {
      if(disposed) return; model=g.scene; model.rotation.y=-Math.PI/2; model.updateMatrixWorld(true)
      const b=new THREE.Box3().setFromObject(model); const h=b.max.y-b.min.y; if(!Number.isFinite(h)||h<=0) throw Error('Altura inválida')
      model.scale.multiplyScalar(1.68/h); model.updateMatrixWorld(true); b.setFromObject(model); const c=b.getCenter(new THREE.Vector3()); model.position.sub(new THREE.Vector3(c.x,b.min.y,c.z)); scene.add(model)
      const helper=new THREE.SkeletonHelper(model); helper.visible=false; scene.add(helper)
      runtime.current={mixer:new THREE.AnimationMixer(model),clips:g.animations,helper,guard:new ArmGuard(model)}; setClips(g.animations); setStatus(`${g.animations.length} clips nativos · sin retargeting en tiempo real`)
    }).catch(e=>{if(!disposed)setStatus(String(e))})
    let last=performance.now(), ui=0
    const tick=(now:number)=>{if(disposed)return; const dt=Math.min(.1,(now-last)/1000); last=now; const r=runtime.current, s=clock.current
      if(r?.action && s.playing){const a=r.action; const duration=a.getClip().duration; if(s.sync && audio.current?.src){a.time=(audio.current.currentTime*s.bpm/60/s.beats*duration)%duration; r.mixer.update(0)}else{a.timeScale=s.sync?duration/(s.beats*60/s.bpm):1;r.mixer.update(dt)} }
      if(r?.action){r.mixer.update(0);model?.updateMatrixWorld(true);r.guard.apply(guardRef.current/100)}
      if(r?.action && now-ui>100){setPosition(r.action.time);ui=now} controls.update(); renderer.render(scene,camera);frame=requestAnimationFrame(tick)}; frame=requestAnimationFrame(tick)
    return()=>{disposed=true;cancelAnimationFrame(frame);observer.disconnect();controls.dispose();runtime.current?.mixer.stopAllAction();runtime.current?.helper.dispose();runtime.current=null; model?.traverse(o=>{if(o instanceof THREE.Mesh){o.geometry.dispose();for(const m of Array.isArray(o.material)?o.material:[o.material])m.dispose()}});grid.dispose();renderer.dispose();renderer.domElement.remove()}
  },[])
  useEffect(()=>{const r=runtime.current;if(!r||!clips[selected])return;r.mixer.stopAllAction();r.action=r.mixer.clipAction(clips[selected]);r.action.reset().play();r.mixer.update(0);setPosition(0);setBeats([22,20,12,8][['Salsa','RunningMan','HipHopA','HipHopB'].indexOf(clips[selected].name)]??8)},[clips,selected])
  useEffect(()=>{if(runtime.current)runtime.current.helper.visible=skeleton},[skeleton,clips])
  useEffect(()=>()=>{if(song)URL.revokeObjectURL(song)},[song])
  const toggle=()=>{if(playing){audio.current?.pause();play(false)}else{if(sync&&song)void audio.current?.play().catch(e=>{setStatus(String(e));play(false)});play(true)}}
  return <div style={{position:'fixed',inset:0,display:'flex',background:'#101020',color:'white',fontFamily:'system-ui'}}><div ref={host} style={{flex:1,minWidth:0}}/><aside style={{width:320,maxWidth:'45vw',padding:20,overflow:'auto',display:'flex',flexDirection:'column',gap:14,background:'#19192c'}}><a href="?" style={{color:'#53e7ff'}}>← Juego original</a><h2>BEAT DANCE / Motion Lab</h2><small>{status}</small><label>Corrección de brazos: {guardStrength}%<input type="range" min={0} max={100} value={guardStrength} onChange={e=>setGuardStrength(+e.target.value)} style={{width:"100%"}}/></label><label>Animación<select style={{display:'block',width:'100%'}} value={selected} onChange={e=>{play(false);audio.current?.pause();select(Number(e.target.value))}}>{clips.map((c,i)=><option key={i} value={i}>{c.name} · {c.duration.toFixed(2)} s</option>)}</select></label><button disabled={!clips.length} onClick={toggle}>{playing?'Pausar':'Reproducir'}</button><label>Fotograma / {position.toFixed(2)} s<input style={{width:'100%'}} type="range" min={0} max={clips[selected]?.duration??1} step={1/30} value={position} onChange={e=>{play(false);audio.current?.pause();const r=runtime.current;if(r?.action){r.action.time=Number(e.target.value);r.mixer.update(0);setPosition(r.action.time)}}}/></label><button onClick={()=>{play(false);audio.current?.pause();const r=runtime.current;if(r){r.mixer.stopAllAction();r.action=undefined;setPosition(0)}}}>Postura original</button><button onClick={()=>{const r=runtime.current;if(r&&clips[selected]){r.mixer.stopAllAction();r.action=r.mixer.clipAction(clips[selected]).reset().play();r.mixer.update(0);setPosition(0)}}}>Restaurar clip</button><label><input type="checkbox" checked={skeleton} onChange={e=>setSkeleton(e.target.checked)}/> Mostrar esqueleto</label><label><input type="checkbox" checked={sync} onChange={e=>setSync(e.target.checked)}/> Sincronizar al BPM</label><label>BPM <input type="number" min={40} max={240} value={bpm} onChange={e=>setBpm(Math.max(40,Math.min(240,+e.target.value||112)))}/></label><label>Tiempos por clip <input type="number" min={1} max={64} value={beats} onChange={e=>setBeats(Math.max(1,Math.min(64,+e.target.value||8)))}/></label><label>MP3 local<input type="file" accept="audio/*" onChange={e=>{const f=e.target.files?.[0];if(f){play(false);setSong(URL.createObjectURL(f))}}}/></label><audio ref={audio} src={song||undefined} controls style={{width:'100%'}} onPause={()=>{if(sync)play(false)}} onPlay={()=>{if(sync)play(true)}} onEnded={()=>play(false)}/><small>Modo diagnóstico: sin rotaciones procedurales, sin puntuación. BPM manual; los tiempos por clip son estimados.</small></aside></div>
}
