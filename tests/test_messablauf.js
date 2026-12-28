// Ablauf-Harness (v3.4.27): das ECHTE <script> aus index.html laeuft gegen eine
// simulierte Kamera, simulierte Frames und eine virtuelle Uhr - Kamerastart,
// Belichtungs-Tuning, Einschwingen, Messschleife, Kalibrieren, Trainingspunkt.
//
// Warum es das braucht: die uebrigen Harnesses pruefen reine Funktionen
// (test_pipeline.js) oder Modul-Zustand ohne laufende Messung
// (test_calib_storage.js). Fehler, die erst im ZUSAMMENSPIEL entstehen, sahen
// sie nicht - mehrere davon wurden nur am Quelltext "verdrahtet"-geprueft:
//   - die Anzeige lief nach dem Einschwingen von fast 0 hoch,
//   - ein Platzhalter-Wert (Auto-Belichtung ohne Meldung) liess sich kalibrieren,
//   - der Software-Gain-Regler landete in der Kalibrierung,
//   - eine Kamera, die alle Stellbefehle ignoriert, galt als "Manuell".
// Hier wird jeweils der ganze Weg gefahren und am Bildschirm-Text bzw. am
// gespeicherten Wert geprueft.
// Ohne Abhaengigkeiten. Aufruf: node tests/test_messablauf.js [pfad/zu/index.html]
'use strict';
const fs=require('fs'),path=require('path'),assert=require('assert');
const htmlPath=process.argv[2]||path.join(__dirname,'..','index.html');
const html=fs.readFileSync(htmlPath,'utf8'),src=html.match(/<script>([\s\S]*)<\/script>/)[1];
const TITEL=html.match(/<title>(.*?)<\/title>/)[1],VERSION=TITEL.match(/v(\d+\.\d+\.\d+)/)[1];

// ---------------------------------------------------------------- Attrappe ----
const W=320,H=240;
function makeApp(opts={}){
  // Virtuelle Uhr: setTimeout laeuft in Reihenfolge der Faelligkeit, ohne zu warten.
  let now=1e6,seq=0;const timers=new Map();
  const setTimeoutV=(fn,ms=0)=>{const id=++seq;timers.set(id,{t:now+Math.max(0,ms),fn,id});return id;};
  const clearTimeoutV=id=>{timers.delete(id);};
  const flush=()=>new Promise(r=>setImmediate(r));
  async function advance(ms){
    const end=now+ms;
    for(;;){
      await flush();
      let next=null;
      for(const x of timers.values()) if(x.t<=end&&(!next||x.t<next.t||(x.t===next.t&&x.id<next.id))) next=x;
      if(!next) break;
      timers.delete(next.id);now=next.t;next.fn();
    }
    now=end;await flush();
  }
  const store=opts.store||{};
  const localStorage={getItem:k=>k in store?store[k]:null,setItem:(k,v)=>{store[k]=String(v);},removeItem:k=>{delete store[k];}};
  const els=new Map();
  function mkEl(id){
    const cls=new Set(),handlers={};
    // kinder: echte Kindliste (v3.4.28, fuer die Kalibrierpunkt-Liste);
    // textContent='' leert sie wie im Browser.
    let text='';
    const el={id,value:'',disabled:false,className:'',kinder:[],
      get textContent(){return text;},set textContent(v){text=String(v);el.kinder=[];},
      style:{setProperty(k,v){this[k]=v;},removeProperty(){}},
      classList:{add:c=>cls.add(c),remove:c=>cls.delete(c),contains:c=>cls.has(c)},
      addEventListener(ev,fn){(handlers[ev]=handlers[ev]||[]).push(fn);},
      dispatch(ev,e){(handlers[ev]||[]).forEach(fn=>fn(e));},
      appendChild(c){el.kinder.push(c);return c;},removeChild(){},click(){},get offsetWidth(){return 0;}};
    return el;
  }
  const frame={data:new Uint8ClampedArray(W*H*4)};
  function setFrame(v){
    const d=frame.data;
    for(let p=0;p<W*H;p++){const c=typeof v==='function'?v(p%W,(p/W)|0):v;d[p*4]=c[0];d[p*4+1]=c[1];d[p*4+2]=c[2];d[p*4+3]=255;}
  }
  setFrame([128,128,128]);
  const ctx2d={drawImage(){},getImageData:()=>({data:frame.data})};
  const document={title:TITEL,
    getElementById(id){
      if(!els.has(id)){
        const el=mkEl(id);
        if(id==='videoFeed'){el.readyState=4;el.srcObject=null;el.play=async()=>{};}
        if(id==='processCanvas'){el.getContext=()=>ctx2d;}
        els.set(id,el);
      }
      return els.get(id);
    },
    createElement:()=>mkEl('_'),addEventListener(ev,fn){(docHandlers[ev]=docHandlers[ev]||[]).push(fn);},
    body:mkEl('body'),hidden:false,visibilityState:'visible'};
  const docHandlers={};
  const audio=function(){this.state='running';this.currentTime=0;this.destination={};
    this.createOscillator=()=>({frequency:{setValueAtTime(){},exponentialRampToValueAtTime(){}},connect(){},start(){},stop(){}});
    this.createGain=()=>({gain:{setValueAtTime(){},linearRampToValueAtTime(){},exponentialRampToValueAtTime(){}},connect(){}});};
  const window={AudioContext:audio,addEventListener:(ev,fn)=>{if(ev==='load'&&opts.navigator) fn();}};
  // Kamera: caps/settings wie getCapabilities()/getSettings(); onApply entscheidet,
  // ob und wie ein Stellbefehl wirkt (ein Treiber darf ihn ignorieren).
  const cam=Object.assign({caps:{},settings:{},applied:[],onApply:null},opts.cam||{});
  // Je Kamerastart ein eigener Track (v3.4.31): Ein gestoppter nimmt keine Befehle
  // mehr an - so faellt auf, wenn ein abgebrochener Ablauf weiterstellt.
  const neuerStream=()=>{
    const track={label:'TestCam',readyState:'live',getCapabilities:()=>cam.caps,getSettings:()=>Object.assign({},cam.settings),
      applyConstraints:async c=>{
        if(track.readyState==='ended') throw Object.assign(new Error('Track beendet'),{name:'InvalidStateError'});
        cam.applied.push(c);if(cam.onApply) await cam.onApply(c,cam,app);},
      stop(){track.readyState='ended';}};
    app.tracks.push(track);
    return{getVideoTracks:()=>[track],getTracks:()=>[track]};
  };
  const navigator=Object.assign({userAgent:'Node-Test',mediaDevices:{getUserMedia:async()=>neuerStream()}},opts.navigator);
  // requestAnimationFrame als Warteschlange wie im Browser (v3.4.28): Vorher
  // hielt die Attrappe nur EINEN Callback - jeder weitere rAF-Aufruf (etwa die
  // Balken-Animation in measureBlackLevel) verdraengte die Messschleife.
  const raf=new Map();let rafSeq=0;
  const toasts=[];
  const api=new Function('localStorage','document','window','navigator','console','requestAnimationFrame','cancelAnimationFrame',
    'performance','alert','confirm','setTimeout','clearTimeout','__toast',
    src+';showError=function(m){__toast(m);};return {ev:(s)=>eval(s)};')(
    localStorage,document,window,navigator,{log(){},warn(){},error(){}},cb=>{const id=++rafSeq;raf.set(id,cb);return id;},id=>{raf.delete(id);},
    {now:()=>now},()=>{},()=>true,setTimeoutV,clearTimeoutV,m=>toasts.push(m));
  const app={ev:api.ev,store,cam,toasts,setFrame,advance,tracks:[],
    el:id=>document.getElementById(id),txt:id=>document.getElementById(id).textContent,
    async frames(n,fps=30){for(let i=0;i<n;i++){now+=1000/fps;const cbs=[...raf.values()];raf.clear();for(const cb of cbs) cb(now);await advance(0);}},
    // Messschleife UND Uhr laufen lassen (frames() allein loest keine Timer aus).
    async lauf(sekunden){for(let i=0;i<sekunden*6;i++){await app.frames(5);await app.advance(0);}},
    sichtbar(ja){document.hidden=!ja;document.visibilityState=ja?'visible':'hidden';(docHandlers.visibilitychange||[]).forEach(fn=>fn());},
    async start(){
      let done=false;api.ev('startCamera()').then(()=>{done=true;},()=>{done=true;});
      for(let i=0;i<800&&!done;i++) await advance(50);
      assert.ok(done,'startCamera() kam nicht zum Ende');
      return api.ev('hardwareSettings');
    },
    raw:()=>api.ev('currentRawPPFDUncalibrated'),
    kalibrieren(ref){document.getElementById('refPPFD').value=String(ref);const n=toasts.length;api.ev('applyCalibration()');return toasts.slice(n);},
    trainingspunkt(ref){document.getElementById('trainDevice').value='TestPhone';document.getElementById('trainDiffusor').value='papier-1';document.getElementById('trainRefPPFD').value=String(ref);
      const n=toasts.length;api.ev('saveTrainPoint()');return toasts.slice(n);},
    punkte:()=>JSON.parse(store['ppfd_traindata_v1']||'[]'),
    kalibKeys:()=>Object.keys(store).filter(k=>k.startsWith('ppfd_calib'))};
  return app;
}
// Kamera-Typen
const SW_OHNE_MELDUNG=()=>({caps:{},settings:{}});                               // z.B. iPhone: nichts einstellbar, nichts gemeldet
const SW_MIT_MELDUNG=(iso=100)=>({caps:{},settings:{exposureTime:40,iso}});      // Auto-Belichtung, nennt Zeit und ISO (in Chrome: Zwischenspeicher)
const folgsam=(c,cam)=>{for(const a of c.advanced||[]) for(const k of ['exposureTime','iso','exposureMode']) if(a[k]!==undefined) cam.settings[k]=a[k];};
const MANUELL=(settings={exposureTime:40,iso:100,exposureMode:'manual'},caps={})=>({
  caps:Object.assign({exposureMode:['continuous','manual'],exposureTime:{min:1,max:10000},iso:{min:50,max:3200}},caps),
  settings:Object.assign({},settings),onApply:folgsam});
const EINSCHWINGEN=300;
// Android-Kamera, wie Chrome sie bedient - nach dem Quellcode nachgebaut
// (VideoCaptureCamera2.java, image_capture.cc), NICHT an einem Geraet gemessen:
//   - Im Auto-Modus regelt sie selbst auf gleiche Bildhelligkeit.
//   - getSettings() nennt nach dem ersten Stellbefehl nur noch den zuletzt
//     ANGEFORDERTEN Wert, auch wenn die Automatik laengst anders belichtet.
//   - 'manual' wird als 'none' gemeldet.
// licht(p): Licht in umol - die Formel der App ergibt bei richtiger Belichtung p.
// verzug: so viele Aufnahmen sind unterwegs, bevor ein Befehl im Bild ankommt; die
// Kamera laeuft dann im eigenen Takt und meldet echte Bilder ueber
// requestVideoFrameCallback (fps begrenzt die Bildrate nach oben).
// manuell:false = Geraet ohne feste Belichtung.
// verloren:1 = Die Rueckmeldung der Automatik ueberschreibt den ersten
// Belichtungsbefehl, sobald der naechste Befehl (Weissabgleich) kommt - so stand es
// in den Protokollen von A17 und A20s vom 24.12.2026. 2 = auch der erneut gesendete
// Befehl geht verloren (angenommen, nicht beobachtet).
// farbe (v3.4.33): Anteil des Lichts je Farbkanal [R,G,B], linear.
// ACHTUNG: Diese Kamera folgt exakt der sRGB-Kurve, die auch die App annimmt. Dass die
// angezeigten Werte hier stimmen, sagt deshalb NICHTS ueber die Genauigkeit an einem
// echten Handy - A17 und A20s folgen der Kurve nicht (s. KURVEN, HANDOFF Punkt 19).
//
// bereich (v3.5.0): {melden, streckung} - was VideoFrame als colorSpace.fullRange meldet und
// ob der Browser die Werte (faelschlich) von 16-235 auf 0-255 streckt (HANDOFF Punkt 22).
// taub(n,zeit): true = der n-te Belichtungsbefehl wird angenommen, aber nicht ausgefuehrt.
// fleck: jede fuenfte Bildspalte ist 8-mal so hell wie der Rest.
//
// kurve (v3.4.33): statt der sRGB-Kurve die gemessene Helligkeit eines Handys.
// licht=1 ist dann die Lampe aus den Protokollen vom 24.12.2026.
const KURVEN={
  // punkte: [Belichtung in 100 us, mittlere Bildhelligkeit Y in 8 Bit] bei ISO 100,
  // Mittel aus den Diagnose-Protokollen (v3.4.30 und v3.4.31). rgb: mittlere Farbe der
  // Kontrollbilder bei 16 ms. Angenommen, nicht gemessen: Gerade durch 0 und zwischen
  // den Punkten, oberhalb des letzten Punkts geht es mit dessen Steigung weiter, mehr
  // Licht wirkt wie laengere Belichtung, und bei farbigem Licht gilt die Kurve je Kanal.
  A17:{punkte:[[0,0],[40,16.4],[100,52.9],[160,88.7],[200,103]],rgb:[102,85,68]},
  A20s:{punkte:[[0,0],[40,1.8],[160,53.8],[300,97.1],[600,156.9]],rgb:[99,42,0.7]}};
function kurvenWert(punkte,x){
  let i=1;while(i<punkte.length-1&&x>punkte[i][0]) i++;
  const [x0,y0]=punkte[i-1],[x1,y1]=punkte[i];
  return Math.min(255,Math.max(0,y0+(y1-y0)*(x-x0)/(x1-x0)));
}
function kurvenZeit(punkte,y){let x=0;while(x<5000&&kurvenWert(punkte,x)<y) x++;return x;}
function androidKamera({manuell=true,max=2533.57195,verzug=0,fps=30,verloren=0,farbe=null,kurve=null,bereich=null,taub=()=>false,fleck=false,navigator,store,facingMode}={}){
  const K=4*1284*0.0185;                                          // PPFD = Ylin*K/(ISO*t), Profil Sonnenlicht
  const pixel=y=>{y=Math.min(1,Math.max(0,y));return Math.round(255*(y<=0.0031308?12.92*y:1.055*Math.pow(y,1/2.4)-0.055));};
  let licht=0,app=null,weg=0,steht=false,roh=[0,0,0],gemeldet=null;const befehle=[];const soll={auto:true,zeit:333,iso:100};
  const autoZeit=kurve?kurvenZeit(kurve.punkte,155):0.29*K/100/1e-4;   // bei licht=1
  const zeit=()=>soll.auto?Math.min(333,Math.max(0.13,autoZeit/Math.max(licht,1e-6))):soll.zeit;   // 100 us
  const bild=()=>{
    const h=licht*(soll.auto?100:soll.iso)*zeit();
    if(!kurve) return (farbe||[1,1,1]).map(w=>pixel(w*h*1e-4/K));
    if(farbe) return farbe.map(w=>Math.round(kurvenWert(kurve.punkte,w*h/100)));
    const [r,g,b]=kurve.rgb,y=kurvenWert(kurve.punkte,h/100)/(0.299*r+0.587*g+0.114*b);
    return kurve.rgb.map(c=>Math.min(255,Math.round(c*y)));
  };
  const zeige=w=>{
    roh=w;if(bereich?.streckung) w=w.map(v=>Math.min(255,Math.max(0,Math.round((v-16)*255/219))));
    app.setFrame(fleck?x=>x%5===0?w.map(v=>Math.min(255,Math.round(v*2.4))):w:w); // 2,4 in 8 Bit = rund 8 linear
  };
  const cam={caps:manuell?{exposureMode:['continuous','manual'],exposureTime:{min:0.13196,max},iso:{min:100,max:800},
      ...(verloren?{whiteBalanceMode:['continuous','manual'],colorTemperature:{min:2850,max:7000,step:50}}:{})}:{},
    settings:{exposureMode:'continuous',exposureTime:333,iso:100,facingMode},
    onApply:(c,k)=>{
      for(const x of c.advanced||[]){
        if(x.exposureMode) soll.auto=x.exposureMode==='continuous';
        if(x.exposureTime){befehle.push(x.exposureTime);if(taub(befehle.length,x.exposureTime)) gemeldet=x.exposureTime;else{soll.zeit=x.exposureTime;gemeldet=null;}}
        if((x.whiteBalanceMode&&weg<verloren)||(x.exposureTime&&weg===1&&weg<verloren)){weg++;soll.auto=true;const z=zeit();soll.auto=false;soll.zeit=z;}
        if(x.iso) soll.iso=x.iso;
      }
      k.settings={facingMode,exposureMode:soll.auto?'continuous':'none',exposureTime:gemeldet??soll.zeit,iso:soll.iso};
      if(!verzug) zeige(bild());
    }};
  app=makeApp({cam,store,navigator});
  app.licht=p=>{licht=p;if(!verzug) zeige(bild());};
  app.befehle=befehle;
  app.rohY=()=>Math.round(0.299*roh[0]+0.587*roh[1]+0.114*roh[2]);
  app.belichtung=()=>zeit()*1e-4;
  app.einfrieren=ja=>{steht=ja;};                                 // nur mit verzug: Kamera liefert keine Bilder mehr
  if(verzug){
    let rufe=[],nr=0;const unterwegs=[],spaeter=app.ev('setTimeout'),video=app.el('videoFeed');
    video.readyState=0;                                           // bis zum ersten Bild, wie im Browser
    video.requestVideoFrameCallback=cb=>{rufe.push(cb);return rufe.length;};
    const takt=()=>{if(!steht) unterwegs.push(bild());spaeter(()=>{
      if(!steht&&unterwegs.length>verzug){
        zeige(unterwegs.shift());nr++;
        if(nr===1){video.readyState=4;video.dispatch('loadeddata');}
        const r=rufe;rufe=[];r.forEach(f=>f(app.ev('performance.now()'),{presentedFrames:nr,mediaTime:nr/fps}));
      }
      takt();},Math.max(1000/fps,zeit()/10));};
    takt();
  }
  return app;
}

let pass=0,fail=0;
async function t(name,fn){
  if(process.env.NUR&&!new RegExp(process.env.NUR).test(name)) return;
  try{await fn();pass++;console.log('  PASS  '+name);}
  catch(e){fail++;console.log('  FAIL  '+name+'\n        '+(e&&e.message||e));}
}
const nahe=(a,b,rel,msg)=>assert.ok(Math.abs(a-b)<=rel*Math.abs(b),`${msg||''} ${a} gegen ${b} (Toleranz ${rel*100} %)`);
const zahl=s=>Number(String(s).replace(',','.'));
const protokoll=app=>app.ev('diagLog');

(async()=>{

console.log('== Anzeige nach dem Einschwingen ==');

await t('REGRESSION: erster angezeigter Wert ist der Messwert - kein Hochlaufen von 0 (im Software-Modus gar keine Zahl)', async()=>{
  for(const [name,cam] of [['Software',SW_MIT_MELDUNG()],['Manuell',MANUELL()]]){
    const app=makeApp({cam});
    const hs=await app.start();
    assert.strictEqual(hs.constraintsApplied,name==='Manuell',name+': falscher Modus');
    await app.frames(EINSCHWINGEN-1);
    assert.strictEqual(app.txt('ppfdVal'),'–––',name+': vor Ende des Einschwingens darf nichts stehen');
    for(let i=1;i<=5;i++){
      await app.frames(1);
      if(name==='Manuell') nahe(zahl(app.txt('ppfdVal')),app.raw(),0.02,name+' Frame +'+i+':');
      else assert.strictEqual(app.txt('ppfdVal'),'–––',name+': Platzhalter zeigt eine Zahl'); // v3.4.33
    }
  }
});

await t('Wird von Beginn an gehalten, steht "–––" statt einer gehaltenen 0.0 - und danach der richtige Wert', async()=>{
  const app=makeApp({cam:MANUELL()});
  app.setFrame((x)=>x<W/2?[40,40,40]:[230,230,230]);          // stark ungleich ausgeleuchtet
  await app.start();await app.frames(EINSCHWINGEN+30);
  assert.strictEqual(app.txt('ppfdVal'),'–––');
  assert.ok(/Gehalten/.test(app.txt('zoneBadge')),'Abzeichen: '+app.txt('zoneBadge'));
  app.setFrame([128,128,128]);await app.frames(40);
  nahe(zahl(app.txt('ppfdVal')),app.raw(),0.02,'nach dem Halt:');   // nicht aus verworfenen Frames gesetzt
});

console.log('== Platzhalter-Wert: Auto-Belichtung ist keine Messung ==');

await t('REGRESSION: keine Prozentzahl, abgedunkelt, Kalibrieren und Trainingspunkt gesperrt', async()=>{
  const app=makeApp({cam:SW_OHNE_MELDUNG()});
  await app.start();await app.frames(EINSCHWINGEN+60);
  assert.ok(/Keine Messung/.test(app.txt('uncertaintyVal')),'Zeile: '+app.txt('uncertaintyVal'));
  assert.ok(!/±/.test(app.txt('uncertaintyVal')),'trotzdem eine Prozentzahl: '+app.txt('uncertaintyVal'));
  assert.strictEqual(app.txt('ppfdVal'),'–––','Platzhalter zeigt eine Zahl');
  assert.strictEqual(app.txt('luxVal'),'–','Lux aus einem Platzhalter');
  assert.strictEqual(app.el('ppfdVal').style.opacity,'0.4');
  assert.ok(/Platzhalter/.test(app.txt('zoneBadge')),'Abzeichen: '+app.txt('zoneBadge'));
  assert.ok(/12h: – · 18h: –/.test(app.txt('dliVal')),'DLI aus einem Platzhalter hochgerechnet: '+app.txt('dliVal'));
  const m1=app.kalibrieren(500);
  assert.deepStrictEqual(app.kalibKeys(),[],'Kalibrierung auf einen Platzhalter gespeichert');
  assert.ok(/Platzhalter/.test(m1.join(' ')),'keine verstaendliche Meldung: '+m1);
  app.trainingspunkt(500);
  assert.strictEqual(app.punkte().length,0,'Trainingspunkt aus einem Platzhalter gespeichert');
  assert.strictEqual(app.ev('lastFrameSnapshot.uRel'),null);
  assert.strictEqual(app.ev('lastFrameSnapshot.belichtungGemeldet'),0);
  assert.strictEqual(app.ev('lastFrameSnapshot.isoGemeldet'),0);
  // Kommt ein Halt dazu, bleibt der Platzhalter die Auskunft (es gibt keinen Messwert, der gehalten wuerde).
  app.setFrame((x)=>x<W/2?[40,40,40]:[230,230,230]);await app.frames(10);
  assert.ok(/Platzhalter/.test(app.txt('zoneBadge')),'Halt ueberdeckt den Platzhalter: '+app.txt('zoneBadge'));
});

await t('REGRESSION v3.4.31: Auto-Belichtung MIT gemeldeter Zeit und ISO ist ebenso ein Platzhalter - die Zahl folgt dem Licht nicht', async()=>{
  const app=androidKamera({manuell:false});
  app.licht(20);await app.start();
  const zahlen=[];
  for(const p of [20,300,1200]){app.licht(p);await app.lauf(13);zahlen.push(Math.round(app.raw()));assert.strictEqual(app.txt('ppfdVal'),'–––','Zahl trotz Auto-Belichtung');}
  assert.strictEqual(new Set(zahlen).size,1,'Testaufbau: Automatik haelt die Bildhelligkeit nicht konstant: '+zahlen);
  assert.ok(app.cam.settings.exposureTime>0&&app.cam.settings.iso>0,'Testaufbau: Kamera nennt keine Werte');
  assert.ok(/^Keine Messung: .*keine feste Belichtung/.test(app.txt('uncertaintyVal')),app.txt('uncertaintyVal'));
  assert.ok(/Platzhalter/.test(app.txt('zoneBadge')),app.txt('zoneBadge'));
  assert.strictEqual(app.el('ppfdVal').style.opacity,'0.4','Zahl sieht aus wie ein Messwert');
  assert.ok(/12h: – · 18h: –/.test(app.txt('dliVal')),app.txt('dliVal'));
  assert.ok(/Platzhalter/.test(app.kalibrieren(100).join(' ')));
  assert.ok(/Platzhalter/.test(app.trainingspunkt(100).join(' ')));
  assert.deepStrictEqual(app.kalibKeys(),[],'Kalibrierung auf einen Platzhalter gespeichert');
  assert.strictEqual(app.punkte().length,0,'Trainingspunkt aus einem Platzhalter gespeichert');
  assert.strictEqual(protokoll(app).filter(e=>e.typ==='neuversuch').length,0,'Neuversuch auf einem Geraet ohne feste Belichtung');
});

await t('Manuell-Modus mit gemeldeter Belichtung und ISO ist eine Messung: Prozentzahl, kalibrierbar, Datenpunkt', async()=>{
  const app=makeApp({cam:MANUELL()});
  await app.start();await app.frames(EINSCHWINGEN+60);
  assert.ok(/^Unsicherheit ±\d+ %/.test(app.txt('uncertaintyVal')),app.txt('uncertaintyVal'));
  assert.ok(!/nicht gemeldet/.test(app.txt('uncertaintyVal')));
  assert.notStrictEqual(app.el('ppfdVal').style.opacity,'0.4');
  app.kalibrieren(100);
  assert.strictEqual(app.kalibKeys().length,1,'Kalibrieren muss moeglich sein');
  app.trainingspunkt(100);
  const p=app.punkte()[0];
  assert.strictEqual(p.belichtungGemeldet,1);assert.strictEqual(p.isoGemeldet,1);
  assert.strictEqual(p.hardwareMode,'manuell');
  assert.strictEqual(p.isoModell,3,'Rohwert-Basis fehlt im Datenpunkt');
});

await t('Manuell-Modus ohne ISO-Meldung: nur ein Hinweis, der sagt was fehlt - Messung und Kalibrierung bleiben', async()=>{
  const app=makeApp({cam:MANUELL({exposureTime:40,exposureMode:'manual'},{iso:undefined})});
  const hs=await app.start();
  assert.strictEqual(hs.constraintsApplied,true);
  await app.frames(EINSCHWINGEN+60);
  assert.ok(/· ISO nicht gemeldet/.test(app.txt('uncertaintyVal')),app.txt('uncertaintyVal'));
  assert.ok(!/Belichtung\/ISO/.test(app.txt('uncertaintyVal')),'meldet auch die Belichtung als fehlend');
  assert.notStrictEqual(app.el('ppfdVal').style.opacity,'0.4');
  app.kalibrieren(100);
  assert.strictEqual(app.kalibKeys().length,1);
});

console.log('== Manuell-Nachweis (Gegenbeispiele aus den Reviews, ganzer Startablauf) ==');

await t('REGRESSION: Kamera ignoriert alle Stellbefehle und meldet continuous -> nicht "Manuell"', async()=>{
  const app=makeApp({cam:{caps:{exposureMode:['continuous','manual'],exposureTime:{min:1,max:10000},iso:{min:50,max:3200}},
    settings:{exposureTime:100,iso:100,exposureMode:'continuous'},onApply:null}});
  const hs=await app.start();
  assert.strictEqual(hs.constraintsApplied,false,'ignorierende Kamera als Manuell akzeptiert');
  assert.strictEqual(hs.fallbackMode,'exposure-mode-unconfirmed');
  // v3.4.31: Belichtung und ISO sind hier "gemeldet" - eine Messung ist es trotzdem nicht.
  assert.strictEqual(hs.exposureReported&&hs.isoReported,true,'Testaufbau: nichts gemeldet');
  await app.frames(20);
  assert.strictEqual(app.ev('exposureStatus(hardwareSettings).placeholder'),true);
  assert.ok(/Platzhalter/.test(app.kalibrieren(100).join(' ')));
});

await t('REGRESSION: ... auch wenn waehrend des Verify-Schritts das Licht wechselt (150 -> 100)', async()=>{
  let n=0;
  const app=makeApp({cam:{caps:{exposureMode:['continuous','manual'],exposureTime:{min:1,max:10000},iso:{min:50,max:3200}},
    settings:{exposureTime:100,iso:100,exposureMode:'continuous'},
    onApply:(c,cam,a)=>{n++;a.setFrame(n%2?[100,100,100]:[150,150,150]);}}});   // Szene aendert sich, Kamera nicht
  app.setFrame([150,150,150]);
  const hs=await app.start();
  assert.strictEqual(hs.constraintsApplied,false,'Helligkeitswechsel als Kamerakontrolle gewertet');
});

await t('REGRESSION: ... und wenn in der Rampe die Szene heller wird (dunkel -> hell)', async()=>{
  let n=0;
  const app=makeApp({cam:{caps:{exposureMode:['continuous','manual'],exposureTime:{min:1,max:10000},iso:{min:50,max:3200}},
    settings:{exposureTime:100,iso:100,exposureMode:'continuous'},
    onApply:(c,cam,a)=>{if((c.advanced||[]).some(x=>x.exposureTime)&&++n>=2) a.setFrame([128,128,128]);}}});
  app.setFrame([10,10,10]);                                                      // loest die Rampe aus
  const hs=await app.start();
  assert.strictEqual(hs.constraintsApplied,false,'hellere Szene als Reaktion der Kamera gewertet');
});

await t('Folgsame Kamera wird als Manuell erkannt (Gegenprobe)', async()=>{
  const app=makeApp({cam:MANUELL()});
  const hs=await app.start();
  assert.strictEqual(hs.constraintsApplied,true);
  assert.strictEqual(hs.exposureReported,true);assert.strictEqual(hs.isoReported,true);
});

console.log('== Kalibrieren: Software-Gain, Fenster-Median, Profilwechsel, Q-Gate ==');

await t('Software-Gain: Der Regler wirkt nur im Auto-Modus und nur auf den Platzhalter - gespeichert wird nichts', async()=>{
  const app=makeApp({cam:SW_MIT_MELDUNG()});
  await app.start();await app.frames(EINSCHWINGEN+60);
  app.el('gainSlider').dispatch('input',{target:{value:'2.0'}});
  await app.frames(60);
  app.kalibrieren(100);app.trainingspunkt(100);
  assert.deepStrictEqual(app.kalibKeys(),[]);assert.strictEqual(app.punkte().length,0);
  assert.ok(app.el('gainControl').classList.contains('visible'));
  const m=makeApp({cam:MANUELL()});await m.start();
  assert.ok(!m.el('gainControl').classList.contains('visible'),'Regler im Manuell-Modus sichtbar');
});

await t('Auto-Modus kurz nach dem Start: Platzhalter-Meldung statt "warten, bis der Messwert angezeigt wird"', async()=>{
  const app=makeApp({cam:SW_MIT_MELDUNG()});
  await app.start();await app.frames(5);
  assert.strictEqual(app.ev('settleTimer.settled'),false,'Testaufbau: schon eingeschwungen');
  for(const m of [app.kalibrieren(100),app.trainingspunkt(100)]) assert.deepStrictEqual(m,[app.ev('EXPOSURE_PLACEHOLDER_MSG')]);
  const man=makeApp({cam:MANUELL()});await man.start();await man.frames(5);
  assert.deepStrictEqual(man.kalibrieren(100),[man.ev('SETTLE_WAIT_MSG')],'im Manuell-Modus stimmt der Rat zu warten');
});

await t('Zweite Sicherung: Waere der Gain doch einmal aktiv, sperrt er Kalibrierung und Trainingspunkt weiter', async()=>{
  const app=makeApp({cam:MANUELL()});
  await app.start();await app.frames(EINSCHWINGEN+60);
  app.ev('useSoftwareGain=true;gainController.setGain(2)');await app.frames(60);
  assert.ok(/Software-Gain/.test(app.kalibrieren(100).join(' ')));
  assert.ok(/Software-Gain/.test(app.trainingspunkt(100).join(' ')));
  assert.deepStrictEqual(app.kalibKeys(),[]);assert.strictEqual(app.punkte().length,0);
});

await t('Kalibrierung uebersteht den Neustart: gleiche Anzeige am selben Licht', async()=>{
  const app=makeApp({cam:MANUELL()});
  await app.start();await app.frames(EINSCHWINGEN+60);
  app.kalibrieren(100);
  assert.strictEqual(app.kalibKeys().length,1);
  await app.frames(120);
  nahe(zahl(app.txt('ppfdVal')),100,0.02,'direkt nach dem Kalibrieren:');
  app.ev('stopCamera()');await app.start();await app.frames(EINSCHWINGEN+60);
  nahe(zahl(app.txt('ppfdVal')),100,0.02,'nach dem Neustart:');
});

await t('REGRESSION: ein Ausreisser-Frame im Moment des Klicks landet nicht in der Kalibrierung', async()=>{
  const app=makeApp({cam:MANUELL()});
  await app.start();await app.frames(EINSCHWINGEN+60);
  const ruhig=app.raw();
  app.setFrame([170,170,170]);await app.frames(1);            // ein einzelner heller Frame
  assert.ok(app.raw()>ruhig*1.5,'Testaufbau: Ausreisser zu klein');
  app.kalibrieren(100);
  const p1=JSON.parse(app.store[app.kalibKeys()[0]]).p1;
  nahe(p1.raw,ruhig,0.005,'kalibriert auf');
  assert.strictEqual(p1.iso,100,'ISO des Punkts nicht gespeichert');
  assert.ok(p1.exp>0,'Belichtungszeit des Punkts nicht gespeichert');
});

await t('Lichtwechsel kurz vor dem Klick: erst "schwankt noch", dann der NEUE Wert', async()=>{
  const app=makeApp({cam:MANUELL()});
  await app.start();await app.frames(EINSCHWINGEN+60);
  const alt=app.raw();
  app.setFrame([110,110,110]);await app.frames(12);              // Licht faellt, Fenster ist gemischt
  const m=app.kalibrieren(100);
  assert.deepStrictEqual(app.kalibKeys(),[],'in ein gemischtes Fenster kalibriert');
  assert.ok(/schwankt/.test(m.join(' ')),'Meldung: '+m);
  await app.frames(300); // v3.5.3: erst nach dem Feinstellen kalibrierbar
  app.kalibrieren(100);
  const p1=JSON.parse(app.store[app.kalibKeys()[0]]).p1;
  nahe(p1.raw,app.raw(),0.005,'kalibriert auf');
  assert.ok(p1.raw<alt*0.8,'alter Rohwert in der Kalibrierung');
});

await t('REGRESSION: Profilwechsel - Kalibrierung und Trainingspunkt erst mit Rohwerten des NEUEN Profils', async()=>{
  const app=makeApp({cam:MANUELL(),store:{'ppfd_lightsrc_v1':'SUNLIGHT'}});
  await app.start();await app.frames(EINSCHWINGEN+60);
  const sonne=app.raw();
  app.el('lightSourceSelect').dispatch('change',{target:{value:'SODIUM_HPS'}});
  assert.ok(/gewechselt/.test(app.kalibrieren(100).join(' ')),'Kalibrierung direkt nach dem Wechsel nicht gesperrt');
  assert.ok(/gewechselt/.test(app.trainingspunkt(100).join(' ')),'Trainingspunkt direkt nach dem Wechsel nicht gesperrt');
  assert.strictEqual(app.punkte().length,0);
  await app.frames(2);
  assert.ok(/gemittelt/.test(app.kalibrieren(100).join(' ')),'Fenster mit Rohwerten des alten Profils benutzt');
  assert.deepStrictEqual(app.kalibKeys(),[]);
  // v3.4.28: auch der Trainingspunkt wartet auf ein volles Fenster des neuen Profils.
  assert.ok(/gemittelt/.test(app.trainingspunkt(100).join(' ')),'Trainingspunkt mit Rohwerten des alten Profils');
  assert.strictEqual(app.punkte().length,0);
  await app.frames(40);
  app.trainingspunkt(100);
  assert.strictEqual(app.punkte()[0].lichtquelle,'SODIUM_HPS','Trainingspunkt traegt das alte Profil');
  nahe(app.punkte()[0].rawPPFDUncalibrated,app.raw(),0.005,'Trainingspunkt-Rohwert');
  app.kalibrieren(100);
  const key=app.kalibKeys()[0];
  assert.ok(/SODIUM_HPS$/.test(key),'unter falschem Profil gespeichert: '+key);
  const p1=JSON.parse(app.store[key]).p1;
  nahe(p1.raw,app.raw(),0.005,'kalibriert auf');
  assert.ok(Math.abs(p1.raw-sonne)>0.2*sonne,'Rohwert des alten Profils gespeichert');
  await app.frames(120);
  nahe(zahl(app.txt('ppfdVal')),100,0.02,'Anzeige unter HPS nach Kalibrierung auf 100:');
});

await t('REGRESSION: bei geschlossenem Q-Gate wird nicht kalibriert', async()=>{
  const app=makeApp({cam:MANUELL()});
  await app.start();await app.frames(EINSCHWINGEN+60);
  app.setFrame((x)=>x<W/2?[40,40,40]:[230,230,230]);await app.frames(10);
  const m=app.kalibrieren(100);
  assert.deepStrictEqual(app.kalibKeys(),[]);
  assert.ok(/Messgüte/.test(m.join(' ')),'Meldung: '+m);
});

console.log('== Kalibrier-Bereich und Altkalibrierung ==');

const ZWEI_PUNKT_NEG_OFFSET=()=>JSON.stringify({p1:{raw:200,ref:100},p2:{raw:400,ref:300},isoModel:3});   // x1 -100

await t('REGRESSION: schwarzer Frame (Rohwert exakt 0) meldet die Null-Zone - Zeile und Datenpunkt', async()=>{
  const app=makeApp({cam:MANUELL(),store:{'ppfd_calib2_v1_user_AUTO':ZWEI_PUNKT_NEG_OFFSET()}});
  await app.start();await app.frames(EINSCHWINGEN+20);
  app.setFrame([0,0,0]);await app.frames(200);                 // laenger als die 90 Frames, nach denen bis v3.4.30 auf Auto geschaltet wurde
  assert.strictEqual(app.raw(),0);
  assert.ok(/Null-Zone/.test(app.txt('calibRangeVal')),'Warnzeile: "'+app.txt('calibRangeVal')+'"');
  assert.strictEqual(app.ev('lastFrameSnapshot.calibBereich'),'zero-zone');
  assert.ok(/nicht zuverlässig quantifizierbar/.test(app.txt('uncertaintyVal')),app.txt('uncertaintyVal'));
  assert.strictEqual(app.ev('lastFrameSnapshot.uRel'),null);
});

await t('v3.5.0: Kalibrierung aus v3.4.x wird nicht angewendet, einmal gemeldet und im Dialog erklaert', async()=>{
  const store={'ppfd_calib2_v1_user_AUTO':JSON.stringify({p1:{raw:50,ref:100},p2:null,isoModel:2,autoModel:2})};
  const app=makeApp({cam:MANUELL(),store});
  await app.start();await app.frames(EINSCHWINGEN+120);
  nahe(zahl(app.txt('ppfdVal')),app.raw(),0.02,'alte Kalibrierung wirkt noch:');
  assert.ok(/unkalibriert/.test(app.txt('uncertaintyVal')),app.txt('uncertaintyVal'));
  assert.strictEqual(app.toasts.filter(x=>/Umrechnung wurde/.test(x)).length,1,''+app.toasts);
  app.ev('updateCalibDisplay()');
  assert.ok(/vor v3\.5\.0/.test(app.txt('activeCalibVal')),app.txt('activeCalibVal'));
  const wieder=makeApp({cam:MANUELL(),store});await wieder.start();await wieder.frames(EINSCHWINGEN);
  assert.ok(!wieder.toasts.some(x=>/Umrechnung wurde/.test(x)),'Meldung bei jedem Start');
  const neu=makeApp({cam:MANUELL()});await neu.start();await neu.frames(EINSCHWINGEN);
  assert.ok(!neu.toasts.some(x=>/Umrechnung wurde/.test(x)),'Meldung ohne Kalibrierung');
});

await t('Neu kalibriert: Altpunkt wird nicht mit dem neuen gemischt', async()=>{
  const app=makeApp({cam:MANUELL(),store:{'ppfd_calib2_v1_user_AUTO':JSON.stringify({p1:{raw:3,ref:100},p2:null,isoModel:2})}});
  app.setFrame([200,200,200]);                                 // heller Rohwert, damit kalibrierbar
  await app.start();await app.frames(EINSCHWINGEN+60);
  const m=app.kalibrieren(100);
  const d=JSON.parse(app.store['ppfd_calib2_v1_user_AUTO']);
  assert.strictEqual(d.isoModel,3);assert.strictEqual(d.p2,null,'alter und neuer Punkt zu einer Geraden gemischt');
  assert.ok(/verworfen/.test(m.join(' ')),'kein Hinweis auf den verworfenen Altpunkt: '+m);
  await app.frames(60);
  assert.ok(!/unkalibriert/.test(app.txt('uncertaintyVal')),app.txt('uncertaintyVal'));
});

console.log('== v3.4.28: Trainingspunkt als Median, Schwarzwert-Basis, Kalibrierpunkte loeschbar, ISO gesteuert ==');

await t('Trainingspunkt: Median der letzten Frames, Einzelframe bleibt als rawPPFDFrame erhalten', async()=>{
  const app=makeApp({cam:MANUELL()});
  await app.start();await app.frames(EINSCHWINGEN+60);
  const ruhig=app.raw();
  app.setFrame([170,170,170]);await app.frames(1);            // einzelner heller Frame im Moment des Klicks
  const ausreisser=app.raw();
  assert.ok(ausreisser>ruhig*1.5,'Testaufbau: Ausreisser zu klein');
  app.trainingspunkt(100);
  const p=app.punkte()[0];
  nahe(p.rawPPFDUncalibrated,ruhig,0.005,'gespeicherter Rohwert');
  nahe(p.rawPPFDFrame,ausreisser,1e-9,'Einzelframe');
  assert.strictEqual(p.rawFenster,app.ev('CALIB_RAW_WINDOW'));
});

await t('Trainingspunkt: schwankt der Wert noch, wird abgelehnt (wie beim Kalibrieren)', async()=>{
  const app=makeApp({cam:MANUELL()});
  await app.start();await app.frames(EINSCHWINGEN+60);
  app.setFrame([90,90,90]);await app.frames(12);
  assert.ok(/schwankt/.test(app.trainingspunkt(100).join(' ')));
  assert.strictEqual(app.punkte().length,0);
});

async function schwarzwertMessen(app,rgb){
  app.setFrame(rgb);
  let fertig=false;app.ev('measureBlackLevel()').then(()=>{fertig=true;});
  for(let i=0;i<60&&!fertig;i++) await app.advance(100);
  assert.ok(fertig,'Schwarzwertmessung kam nicht zum Ende');
}

await t('REGRESSION: Schwarzwert nach dem Kalibrieren gemessen -> Meldung und Hinweis mit Groesse', async()=>{
  const app=makeApp({cam:MANUELL()});
  await app.start();await app.frames(EINSCHWINGEN+60);
  app.kalibrieren(100);
  assert.strictEqual(JSON.parse(app.store[app.kalibKeys()[0]]).p1.bl,0,'Schwarzwert nicht mit dem Punkt gespeichert');
  await app.frames(60);
  assert.ok(!/Schwarzwert/.test(app.txt('uncertaintyVal')),'Hinweis ohne Aenderung');
  const n=app.toasts.length;
  await schwarzwertMessen(app,[18,18,18]);                     // Linse abgedeckt, Restlicht
  assert.ok(app.ev('blackLevelLin')>0,'Testaufbau: kein Schwarzwert gemessen');
  assert.ok(app.toasts.slice(n).some(x=>/vorherigen Schwarzwert/.test(x)),'keine Meldung: '+app.toasts.slice(n));
  app.setFrame([60,60,60]);await app.frames(60);              // schwaches Licht: Effekt deutlich
  assert.ok(/Schwarzwert seit Kalibrierung geändert: −\d+ %/.test(app.txt('uncertaintyVal')),app.txt('uncertaintyVal'));
  const f=app.ev('lastFrameSnapshot.calibSchwarzwertFaktor');
  assert.ok(f<0.99,'Faktor im Datenpunkt: '+f);
});

await t('Zweiter Kalibrierpunkt mit anderem Schwarzwert: der erste wird verworfen, nicht gemischt', async()=>{
  const app=makeApp({cam:MANUELL()});
  await app.start();await app.frames(EINSCHWINGEN+60);
  app.kalibrieren(100);
  await schwarzwertMessen(app,[18,18,18]);
  app.setFrame([200,200,200]);await app.frames(300); // v3.5.3: erst nach dem Feinstellen kalibrierbar
  const m=app.kalibrieren(400);
  const d=JSON.parse(app.store[app.kalibKeys()[0]]);
  assert.strictEqual(d.p2,null,'Punkte mit verschiedenem Schwarzwert gemischt');
  assert.ok(d.p1.bl>0&&d.p1.ref===400);
  assert.ok(/anderen Schwarzwert/.test(m.join(' ')),'Meldung: '+m);
  await app.frames(60);
  assert.ok(!/Schwarzwert/.test(app.txt('uncertaintyVal')),'Hinweis bleibt nach Neukalibrierung');
});

await t('REGRESSION: Kalibrierpunkte einzeln loeschbar - Punkt 1 loeschen laesst Punkt 2 als einzigen stehen', async()=>{
  const app=makeApp({cam:MANUELL()});
  await app.start();await app.frames(EINSCHWINGEN+60);
  app.kalibrieren(100);
  app.setFrame([200,200,200]);await app.frames(300); // v3.5.3: erst nach dem Feinstellen kalibrierbar
  const raw2=app.raw();
  app.kalibrieren(500);
  assert.strictEqual(app.ev('calibPoints'),2);
  app.ev('openCalibModal()');
  assert.strictEqual(app.el('calibPointsList').kinder.length,2,'Liste zeigt nicht beide Punkte');
  app.ev('deleteCalibPoint(1)');
  const d=JSON.parse(app.store[app.kalibKeys()[0]]);
  assert.strictEqual(d.p2,null);
  assert.strictEqual(d.p1.ref,500,'falscher Punkt geloescht');
  nahe(d.p1.raw,raw2,0.005,'verbliebener Punkt');
  assert.strictEqual(app.ev('calibPoints'),1);
  assert.strictEqual(app.ev('calibOffset'),0,'ein Punkt muss offsetfrei sein');
  await app.frames(240); // v3.5.2: nach 3 s ruhigem Bild stellt die App einmal genau ein, solange haelt die Anzeige
  nahe(zahl(app.txt('ppfdVal')),500,0.02,'Anzeige nach dem Loeschen:');
  app.ev('deleteCalibPoint(1)');
  assert.deepStrictEqual(app.kalibKeys(),[],'letzter Punkt geloescht, Eintrag bleibt');
  assert.strictEqual(app.ev('customCalibFactor'),null);
  assert.ok(app.toasts.some(x=>/unkalibriert/.test(x)));
});

await t('Kalibrierpunkte: Punkt 2 loeschen; andere Profile bleiben unberuehrt', async()=>{
  const app=makeApp({cam:MANUELL(),store:{'ppfd_calib2_v1_user_WHITE_LED':JSON.stringify({p1:{raw:50,ref:80},p2:null,isoModel:3})}});
  await app.start();await app.frames(EINSCHWINGEN+60);
  app.kalibrieren(100);
  app.setFrame([200,200,200]);await app.frames(60);
  app.kalibrieren(500);
  app.ev('deleteCalibPoint(2)');
  const d=JSON.parse(app.store['ppfd_calib2_v1_user_AUTO']);
  assert.strictEqual(d.p1.ref,100);assert.strictEqual(d.p2,null);
  assert.ok(app.store['ppfd_calib2_v1_user_WHITE_LED'],'anderes Profil mitgeloescht');
});

await t('Kalibrierpunkt-Liste im Dialog: zwei Zeilen mit Rohwert und Referenz, Knopf loescht den Punkt', async()=>{
  const app=makeApp({cam:MANUELL()});
  await app.start();await app.frames(EINSCHWINGEN+60);
  app.kalibrieren(100);
  app.setFrame([200,200,200]);await app.frames(300); // v3.5.3: erst nach dem Feinstellen kalibrierbar
  app.kalibrieren(500);
  const zeilen=app.el('calibPointsList').kinder;
  assert.strictEqual(zeilen.length,2,'Zeilen: '+zeilen.length);
  const text=zeilen.map(r=>r.kinder[0].textContent);
  assert.ok(/^P1: roh \d+ → 100 µmol$/.test(text[0])&&/^P2: roh \d+ → 500 µmol$/.test(text[1]),JSON.stringify(text));
  zeilen[0].kinder[1].dispatch('click');
  assert.strictEqual(JSON.parse(app.store[app.kalibKeys()[0]]).p1.ref,500,'Knopf loescht nicht Punkt 1');
});

await t('isoGesteuert ist nach gescheiterter Belichtungs-Einstellung 0 - die Automatik regelt die ISO wieder selbst', async()=>{
  const app=androidKamera();app.licht(0);                        // Linse abgedeckt: Rampe laeuft ins Leere
  const hs=await app.start();await app.frames(20);
  assert.strictEqual(hs.isoControlled,true,'Testaufbau: ISO wurde nicht gesetzt');
  assert.strictEqual(app.ev('lastFrameSnapshot.hardwareMode'),'software');
  assert.strictEqual(app.ev('lastFrameSnapshot.isoGesteuert'),0);
});

await t('ISO gesteuert: Kamera mit ISO-Steuerung 1, ohne 0 - im Datenpunkt', async()=>{
  for(const [cam,erwartet] of [[MANUELL(),1],[MANUELL({exposureTime:40,exposureMode:'manual'},{iso:undefined}),0]]){
    const app=makeApp({cam});
    await app.start();await app.frames(EINSCHWINGEN+40);
    app.trainingspunkt(100);
    assert.strictEqual(app.punkte()[0].isoGesteuert,erwartet,JSON.stringify(cam.caps));
  }
});

console.log('== v3.4.29: Diagnose-Protokoll (HANDOFF Punkt 16) ==');

// Kamera wie fuer den Feldfall A20s vermutet: Belichtungsbefehle werden gemeldet,
// wirken beim Start aber nicht aufs Bild; nach dem Rueckfall auf Auto belichtet sie
// real kurz (Bild normal hell), MELDET aber weiter den letzten manuellen Wert.
const A20S_VERDACHT=()=>({caps:{exposureMode:['continuous','manual'],exposureTime:{min:0.13196,max:2533.57195},iso:{min:50,max:3200}},
  settings:{exposureTime:40,iso:100,exposureMode:'continuous'},
  onApply:(c,cam,app)=>{for(const a of c.advanced||[]){
    if(a.exposureTime!==undefined) cam.settings.exposureTime=a.exposureTime;
    if(a.iso!==undefined) cam.settings.iso=a.iso;
    if(a.exposureMode==='continuous'){cam.settings.exposureMode='continuous';app.setFrame([146,146,146]);}
    if(a.exposureMode==='manual') cam.settings.exposureMode='manual';}}});

await t('Feldfall A20s nachgestellt: das Protokoll zeigt Rampe, Rueckfall und den Widerspruch "253 ms gemeldet, Bild hell"', async()=>{
  const app=makeApp({cam:A20S_VERDACHT()});app.setFrame([18,18,18]);
  await app.start();await app.frames(50);                        // 1,7 s: noch vor dem ersten Neuversuch
  const p=protokoll(app).slice();
  const anf=p.filter(e=>e.typ==='stellbefehl').flatMap(e=>(e.anforderung.advanced||[]).map(a=>a.exposureTime)).filter(v=>v!==undefined);
  assert.deepStrictEqual(anf.slice(0,4),[40,160,640,2533.57195],'Rampe nicht protokolliert: '+anf);
  assert.ok(p.some(e=>e.typ==='helligkeit'&&e.y<25),'Bildhelligkeit waehrend der Rampe fehlt');
  const erg=p.find(e=>e.typ==='ergebnis');
  assert.strictEqual(erg.modus,'software');assert.strictEqual(erg.rueckfall,'exposure-out-of-range');
  const z=p.filter(e=>e.typ==='zustand').pop();
  assert.ok(z,'kein Zustandseintrag');
  assert.strictEqual(z.gemeldet.exposureTime,2533.57195,'live gemeldete Belichtung fehlt');
  assert.strictEqual(z.gemeldet.exposureMode,'continuous');
  assert.ok(z.bild.yGamma>100,'Bildhelligkeit im Zustand fehlt oder falsch: '+z.bild.yGamma);
  assert.ok(Math.abs(z.app.belichtung_s-0.004)<1e-9,'womit die App rechnet, fehlt: '+z.app.belichtung_s);
  assert.strictEqual(z.platzhalter,true);
  assert.strictEqual(z.anzeige,app.txt('ppfdVal'));
  // v3.4.31: Danach stellt sich die Kamera im Hellen selbst neu ein - auch das steht im Protokoll.
  await app.lauf(30);
  const danach=protokoll(app).slice(p.length);
  assert.deepStrictEqual(danach.filter(e=>e.typ==='neuversuch').map(e=>[e.versuch,e.von,e.vorher]),[[1,3,'exposure-out-of-range']]);
  assert.deepStrictEqual(danach.filter(e=>e.typ==='ergebnis').map(e=>[e.versuch,e.modus]),[[1,'manuell']]);
  assert.strictEqual(danach.filter(e=>e.typ==='zustand').pop().platzhalter,false);
});

await t('Protokoll aendert keinen Messwert (gleiche Anzeige wie ohne Huelle)', async()=>{
  const a=makeApp({cam:MANUELL()});await a.start();await a.frames(EINSCHWINGEN+60);
  const b=makeApp({cam:MANUELL()});b.ev('diagInstrumentTrack=function(){}');await b.start();await b.frames(EINSCHWINGEN+60);
  assert.strictEqual(a.txt('ppfdVal'),b.txt('ppfdVal'));
  assert.strictEqual(a.ev('currentRawPPFDUncalibrated'),b.ev('currentRawPPFDUncalibrated'));
});

await t('Stellfehler werden protokolliert und weitergereicht', async()=>{
  const cam=MANUELL();
  cam.onApply=async c=>{if((c.advanced||[]).some(a=>a.exposureMode==='manual')) throw Object.assign(new Error('nein'),{name:'OverconstrainedError'});};
  const app=makeApp({cam});
  const hs=await app.start();
  assert.strictEqual(hs.fallbackMode,'software-lock','Fehler wurde verschluckt');
  assert.ok(protokoll(app).some(e=>e.typ==='stellfehler'&&/OverconstrainedError: nein/.test(e.fehler)));
});

await t('Echte Kamerabilder: mit requestVideoFrameCallback je Sekunde Bildrate und uebersprungene Bilder', async()=>{
  const app=makeApp({cam:MANUELL()});
  const q=[];app.el('videoFeed').requestVideoFrameCallback=cb=>{q.push(cb);return q.length;};
  await app.start();await app.frames(10);
  // 30 Kamerabilder je Sekunde, jedes dritte geht verloren (presentedFrames springt)
  let pf=0;
  for(let i=0;i<70;i++){pf+=(i%3===2)?2:1;const cbs=q.splice(0);cbs.forEach(cb=>cb(5000+i*33.34,{presentedFrames:pf,mediaTime:i/30}));}
  const k=protokoll(app).filter(e=>e.typ==='kamerabilder'&&e.fps);
  assert.ok(k.length>=2,'keine Kamerabild-Eintraege');
  assert.ok(Math.abs(k[0].fps-30)<1.5,'Kamera-Bildrate '+k[0].fps);
  assert.ok(k[0].uebersprungen>=9,'uebersprungene Bilder nicht gezaehlt: '+k[0].uebersprungen);
  await app.frames(40);
  const z=protokoll(app).filter(e=>e.typ==='zustand').pop();
  assert.ok(Math.abs(z.fpsKamera-30)<1.5,'Zustand nennt die Kamera-Bildrate nicht');
});

await t('Ohne requestVideoFrameCallback: vermerkt, kein Fehler', async()=>{
  const app=makeApp({cam:MANUELL()});await app.start();await app.frames(EINSCHWINGEN+40);
  assert.ok(protokoll(app).some(e=>e.typ==='kamerabilder'&&e.verfuegbar===false));
  assert.strictEqual(protokoll(app).filter(e=>e.typ==='zustand').pop().fpsKamera,null);
});

await t('Clip-Stufe, Schwarzbild, Stopp und Meldungen landen im Protokoll', async()=>{
  const app=makeApp({cam:MANUELL()});await app.start();await app.frames(EINSCHWINGEN+20);
  app.setFrame(x=>x<W*0.2?[255,255,255]:[128,128,128]);await app.frames(130); // heller Fleck: im Mittel passt es, trotzdem uebersteuert
  app.setFrame([0,0,0]);await app.frames(400); // erst laenger belichten, dann der Hinweis
  app.ev('stopCamera()');
  const typen=new Set(protokoll(app).map(e=>e.typ));
  // 'meldung' fehlt hier bewusst: die Attrappe ersetzt showError (geprueft im Browserlauf).
  for(const x of ['start','stellbefehl','gemeldet','ergebnis','zustand','clipStufe','schwarzbild','stop']) assert.ok(typen.has(x),'fehlt: '+x+' (vorhanden: '+[...typen]+')');
});

await t('Export: gueltiges JSON mit Version und allen Eintraegen; Ringpuffer begrenzt', async()=>{
  const app=makeApp({cam:MANUELL()});await app.start();await app.frames(EINSCHWINGEN+20);
  const j=JSON.parse(app.ev('diagExportText()'));
  assert.strictEqual(j.meta.version,VERSION);
  assert.strictEqual(j.eintraege.length,protokoll(app).length);
  assert.ok(j.meta.protokollStart);
  const max=app.ev('DIAG_MAX');
  for(let i=0;i<max+50;i++) app.ev("diag('test',{i:"+i+"})");
  assert.strictEqual(protokoll(app).length,max);
  assert.ok(app.ev('diagDropped')>=50);
});

await t('Export ohne Daten: Meldung statt leerer Datei', async()=>{
  const app=makeApp({cam:MANUELL()});
  app.ev('exportDiagnostics()');
  assert.ok(app.toasts.some(x=>/Noch keine Diagnose-Daten/.test(x)));
});

console.log('== v3.4.29: Rec - Momentaufnahmen fuers Protokoll ==');
const aufnahmen=app=>app.ev('diagLog').filter(e=>e.typ==='aufnahme');

await t('Rec: 3 Aufnahmen nach 30, 60 und 90 s, danach Ende mit Meldung', async()=>{
  const app=makeApp({cam:MANUELL()});await app.start();await app.frames(EINSCHWINGEN+30);
  app.ev('recToggle()');
  assert.strictEqual(aufnahmen(app).length,0,'erste Aufnahme schon beim Antippen');
  assert.ok(/⏹ Rec 0\/3 · nächste in 30 s/.test(app.txt('recBtn')),app.txt('recBtn'));
  await app.frames(450);                                          // 15 s
  assert.ok(/0\/3 · nächste in 1[45] s/.test(app.txt('recBtn')),'Zaehler laeuft nicht: '+app.txt('recBtn'));
  assert.strictEqual(aufnahmen(app).length,0,'zu frueh aufgenommen');
  await app.frames(460);await app.advance(0);                     // 30 s (+ Rundungsreserve der Test-Uhr)
  assert.strictEqual(aufnahmen(app).length,1);
  await app.frames(910);await app.advance(0);                     // 60 s
  assert.strictEqual(aufnahmen(app).length,2);
  await app.frames(910);await app.advance(0);                     // 90 s
  const a=aufnahmen(app);
  assert.strictEqual(a.length,3);
  assert.deepStrictEqual(a.map(x=>x.nr),[1,2,3]);
  assert.ok(a[2].t-a[0].t>=59000&&a[2].t-a[0].t<=62000,'Abstand: '+(a[2].t-a[0].t));
  assert.strictEqual(app.ev('rec.aktiv'),false);
  assert.ok(app.toasts.some(x=>/Aufnahme fertig \(3\/3\)/.test(x)));
  assert.ok(/letzte Serie: 3\/3/.test(app.txt('recBtn')),app.txt('recBtn'));
  await app.frames(900);await app.advance(0);
  assert.strictEqual(aufnahmen(app).length,3,'nach 3 nicht aufgehoert');
});

await t('Rec-Aufnahme enthaelt, was auf dem Bildschirm steht, plus App- und Kamerawerte', async()=>{
  const app=makeApp({cam:MANUELL()});await app.start();await app.frames(EINSCHWINGEN+30);
  app.ev('recToggle()');await app.frames(910);await app.advance(0);
  const a=aufnahmen(app)[0];
  assert.strictEqual(a.anzeige.ppfd,app.txt('ppfdVal'));
  assert.strictEqual(a.anzeige.hardwareModus,'Manuell');
  assert.strictEqual(a.anzeige.unsicherheit,app.txt('uncertaintyVal'));
  assert.ok(a.anzeige.debug.startsWith('min='),'Debug-Zeile fehlt');
  assert.strictEqual(a.gemeldet.exposureTime,40);
  assert.ok(a.bild.yGamma>100&&a.bild.roh>0);
  assert.strictEqual(a.serie,1);assert.strictEqual(a.von,3);
  assert.ok('kamerabild' in a,'Feld kamerabild fehlt'); // Bild selbst: im Browser geprueft (Attrappe hat keine Canvas)
  const j=JSON.parse(app.ev('diagExportText()'));
  assert.strictEqual(j.eintraege.filter(e=>e.typ==='aufnahme').length,1,'Aufnahme fehlt im Export');
});

await t('Rec bricht ab, wenn die Messung stoppt; erneutes Tippen bricht ebenfalls ab', async()=>{
  const app=makeApp({cam:MANUELL()});await app.start();await app.frames(EINSCHWINGEN+30);
  app.ev('recToggle()');await app.frames(910);await app.advance(0);await app.frames(300);
  app.ev('stopCamera()');
  assert.strictEqual(app.ev('rec.aktiv'),false);
  await app.advance(60000);
  assert.strictEqual(aufnahmen(app).length,1,'nach dem Stopp weiter aufgenommen');
  assert.ok(app.ev('diagLog').some(e=>e.typ==='rec'&&e.aktion==='ende'&&e.grund==='Messung gestoppt'));
  await app.start();await app.frames(EINSCHWINGEN+30);
  app.ev('recToggle()');app.ev('recToggle()');
  assert.strictEqual(app.ev('rec.aktiv'),false);
  assert.ok(app.ev('diagLog').some(e=>e.typ==='rec'&&e.grund==='abgebrochen'));
  assert.strictEqual(aufnahmen(app).filter(x=>x.serie===2).length,0);
});

await t('Rec ohne laufende Messung: Hinweis, keine Aufnahme', async()=>{
  const app=makeApp({cam:MANUELL()});
  app.ev('recToggle()');
  assert.strictEqual(app.ev('rec.aktiv'),false);
  assert.ok(app.toasts.some(x=>/Erst die Kamera starten/.test(x)));
  assert.strictEqual(aufnahmen(app).length,0);
});

console.log('== v3.4.30: Protokoll beantwortet die Frage "altes Bild oder ignorierter Befehl?" ==');
// Kamerabilder von Hand liefern; je Bild ein Aufruf der wartenden Callbacks.
function kameraBilder(app){
  let q=[],i=0;
  app.el('videoFeed').requestVideoFrameCallback=cb=>{q.push(cb);return ++i;};
  let nr=0;
  return (n,dt)=>{for(let k=0;k<n;k++,nr++){const c=q;q=[];c.forEach(f=>f(5000+nr*dt,{presentedFrames:nr+1,mediaTime:nr*dt/1000}));}};
}

await t('Rampe im Dunkeln: Kamera steht (0 neue Bilder) gegen Kamera liefert, ignoriert aber den Befehl (>0)', async()=>{
  for(const liefert of [false,true]){
    const cam=A20S_VERDACHT();const wirkung=cam.onApply;let bilder;
    // Kommen nach jedem Befehl neue Kamerabilder (weiter dunkel) oder keine?
    cam.onApply=(c,k,app)=>{wirkung(c,k,app);if(liefert) Promise.resolve().then(()=>Promise.resolve()).then(()=>bilder(10,33));};
    const app=makeApp({cam});app.setFrame([18,18,18]);bilder=kameraBilder(app);
    await app.start();
    const p=protokoll(app),ab=p.findIndex(e=>e.typ==='stellbefehl'&&(e.anforderung.advanced||[]).some(a=>a.exposureTime===160));
    const h=p.slice(ab).filter(e=>e.typ==='helligkeit');
    assert.ok(h.length>0,'keine Helligkeit nach dem Rampenschritt');
    for(const e of h) assert.strictEqual(e.neueBilderSeitBefehl>0,liefert,'neueBilderSeitBefehl='+e.neueBilderSeitBefehl+', Kamera liefert: '+liefert);
    assert.strictEqual(h[0].gemeldet.exposureTime,160,'gemeldete Belichtung zum Zeitpunkt der Messung fehlt');
  }
});

await t('Eingefrorene Kamera: Bildrate wird null, Alter des letzten Bildes waechst', async()=>{
  const app=makeApp({cam:MANUELL()});const bilder=kameraBilder(app);
  await app.start();await app.frames(5);bilder(70,33.34);await app.frames(35);
  const z=()=>protokoll(app).filter(e=>e.typ==='zustand').pop();
  assert.ok(Math.abs(z().fpsKamera-30)<0.5,'laufende Kamera: '+z().fpsKamera);
  const nr=z().bildNr;assert.strictEqual(nr,70);
  await app.frames(300);                                          // 10 s ohne neues Bild
  assert.strictEqual(z().fpsKamera,null,'Stillstand sieht aus wie laufende Kamera');
  assert.ok(z().bildAlter_ms>9000,'Alter: '+z().bildAlter_ms);
  assert.strictEqual(z().bildNr,nr);
});

await t('Bildrate stimmt schon in der ersten Sekunde (4 Bilder/s, nicht 5)', async()=>{
  const app=makeApp({cam:MANUELL()});const bilder=kameraBilder(app);
  await app.start();await app.frames(5);bilder(9,250);
  assert.deepStrictEqual(protokoll(app).filter(e=>e.typ==='kamerabilder').map(e=>e.fps),[4,4]);
});

await t('Voller Puffer: Kamerastart, Rampe und Rec-Aufnahmen bleiben, Sekunden-Eintraege weichen', async()=>{
  const app=makeApp({cam:A20S_VERDACHT()});app.setFrame([18,18,18]);
  await app.start();app.ev("diag('aufnahme',{nr:1})");
  const wichtig=()=>JSON.stringify(protokoll(app).filter(e=>!['zustand','kamerabilder'].includes(e.typ)));
  const vorher=wichtig();
  app.ev("for(let i=0;i<DIAG_MAX*2;i++) diag(i%2?'zustand':'kamerabilder',{i})");
  assert.strictEqual(protokoll(app).length,app.ev('DIAG_MAX'));
  assert.strictEqual(wichtig(),vorher,'Start oder Rampe verdraengt');
  assert.strictEqual(protokoll(app).pop().i,app.ev('DIAG_MAX')*2-1,'neuester Eintrag fehlt');
  const zeiten=protokoll(app).map(e=>e.t);
  assert.ok(zeiten.every((x,i)=>i===0||x>=zeiten[i-1]),'Reihenfolge zerstoert');
});

console.log('== v3.4.31: Feste Belichtung - abgedeckte Linse, Neuversuch, traege Kamera ==');
const neuversuche=app=>protokoll(app).filter(e=>e.typ==='neuversuch');
const stimmt=(app,p,msg)=>{
  assert.strictEqual(app.txt('hardwareVal'),'Manuell',msg);
  nahe(zahl(app.txt('ppfdVal')),p,0.03,msg);
  assert.notStrictEqual(app.el('ppfdVal').style.opacity,'0.4',msg+' abgedunkelt');
  assert.ok(Math.abs(app.ev('hardwareSettings.exposureTime')-app.belichtung())<1e-9,msg+' App rechnet nicht mit der echten Belichtung');
};

await t('Testkamera: im Licht gestartet misst die App bei jedem Licht richtig (auch nach Clip-Stufen)', async()=>{
  const app=androidKamera();app.licht(73);await app.start();
  for(const p of [73,20,300,1200]){app.licht(p);await app.lauf(13);stimmt(app,p,'Licht '+p+':');}
});

await t('REGRESSION: Linse 10 s abgedeckt - bleibt Manuell, zeigt 0, misst danach richtig weiter', async()=>{
  const app=androidKamera();app.licht(73);await app.start();await app.lauf(13);
  app.licht(0);await app.lauf(10);
  assert.strictEqual(app.txt('hardwareVal'),'Manuell');
  assert.strictEqual(app.txt('ppfdVal'),'0.0');
  assert.ok(!app.cam.applied.some(c=>(c.advanced||[]).some(a=>a.exposureMode==='continuous')),'Kamera auf Automatik gestellt');
  for(const p of [20,300]){app.licht(p);await app.lauf(13);stimmt(app,p,'danach, Licht '+p+':');}
});

await t('Schwarzes Bild: genau ein Hinweis je Dunkelphase, kein Neustart-Rat wegen "schwachem Signal"', async()=>{
  const app=androidKamera();app.licht(73);await app.start();app.licht(300);await app.lauf(13);
  stimmt(app,300,'v3.5.0: nachgeregelt');
  const hinweise=()=>app.toasts.filter(x=>/ganz schwarz/.test(x)).length;
  app.licht(0);await app.frames(89);assert.strictEqual(hinweise(),0,'zu frueh');
  await app.lauf(20);assert.strictEqual(hinweise(),1);
  assert.ok(!app.toasts.some(x=>/Signal schwach/.test(x)),'raet zum Neustart, obwohl die Linse abgedeckt ist');
  app.licht(300);await app.lauf(3);app.licht(0);await app.lauf(8); // v3.5.2: 8 statt 5 s, das Nachregeln zaehlt nicht als Dunkelphase
  assert.strictEqual(hinweise(),2,'zweite Dunkelphase');
});

await t('REGRESSION: Schwarzwert gemessen, Linse erst 5 s nach dem Ton freigegeben - bleibt Manuell und richtig', async()=>{
  const app=androidKamera();app.licht(73);await app.start();await app.lauf(13);
  let fertig=false;app.ev('measureBlackLevel()').then(()=>{fertig=true;});app.licht(0);
  for(let i=0;i<60&&!fertig;i++) await app.lauf(1);
  assert.ok(fertig&&app.store['ppfd_blackLevelRGB_v1_user'],'Testaufbau: nichts gespeichert');
  await app.lauf(5);app.licht(73);await app.lauf(5);
  stimmt(app,73,'nach dem Schwarzwert:');
});

await t('REGRESSION: Schwarzwert im Auto-Modus gesperrt - die Automatik verstaerkt das Rauschen, der Wert bliebe gespeichert', async()=>{
  const app=androidKamera();app.licht(0);await app.start();await app.lauf(12);
  app.setFrame([14,14,14]);                                      // Rauschen bei voller Verstaerkung
  let fertig=false;app.ev('measureBlackLevel()').then(()=>{fertig=true;});
  for(let i=0;i<5&&!fertig;i++) await app.lauf(1);
  assert.ok(fertig);
  assert.deepStrictEqual(Object.keys(app.store).filter(k=>/blackLevel/.test(k)),[],'Schwarzwert aus dem Auto-Modus gespeichert');
  assert.ok(app.toasts.some(x=>/nur mit fester Belichtung/.test(x)),'keine Erklaerung: '+app.toasts);
});

await t('REGRESSION: Start mit abgedeckter Linse, dann Licht - stellt sich selbst neu ein und misst richtig', async()=>{
  const app=androidKamera();app.licht(0);
  const hs=await app.start();
  assert.strictEqual(hs.fallbackMode,'exposure-out-of-range');
  await app.lauf(20);
  assert.strictEqual(neuversuche(app).length,0,'Neuversuch im Dunkeln');
  assert.ok(/zu dunkel.*neuer Versuch/.test(app.txt('uncertaintyVal')),app.txt('uncertaintyVal'));
  assert.ok(/Platzhalter/.test(app.txt('zoneBadge')),app.txt('zoneBadge'));
  const sitzung=app.ev('currentSessionId');
  app.licht(73);await app.lauf(20);
  assert.strictEqual(neuversuche(app).length,1);
  stimmt(app,73,'nach dem Neuversuch:');
  assert.ok(app.toasts.some(x=>/misst jetzt im Manuell-Modus/.test(x)));
  assert.ok(/· Neuversuch 1 · Regelung/.test(app.txt('debugExpVal')),app.txt('debugExpVal'));
  assert.ok(!app.el('gainControl').classList.contains('visible'),'Gain-Regler des Auto-Modus bleibt stehen');
  assert.ok(!app.el('warmupOverlay').classList.contains('active'),'Einblendung bleibt stehen');
  assert.strictEqual(app.ev('currentSessionId'),sitzung,'gleicher Aufbau, aber neue Sitzungs-Kennung');
  for(const p of [20,300,1200]){app.licht(p);await app.lauf(13);stimmt(app,p,'danach, Licht '+p+':');}
  app.trainingspunkt(1200);
  assert.strictEqual(app.punkte()[0].hardwareMode,'manuell');
});

await t('Waehrend des Neuversuchs: Einblendung nennt den Versuch, keine Zahl aus unpassender Belichtung, nichts speicherbar', async()=>{
  const app=androidKamera();app.licht(0);await app.start();await app.lauf(12);
  app.licht(73);
  for(let i=0;i<200&&!app.ev('exposureRetry.running');i++) await app.frames(1);
  assert.strictEqual(app.ev('exposureRetry.running'),true,'Testaufbau: kein Neuversuch');
  const vorher=app.txt('ppfdVal');
  await app.frames(10);
  assert.ok(app.el('warmupOverlay').classList.contains('active'));
  assert.strictEqual(app.txt('warmupTitle'),'BELICHTUNG WIRD NEU EINGESTELLT...');
  assert.strictEqual(app.txt('warmupText'),'Versuch 1 von 3');
  assert.strictEqual(app.txt('ppfdVal'),vorher,'Bilder waehrend der Umstellung ausgewertet');
  app.kalibrieren(100);app.trainingspunkt(100);
  assert.deepStrictEqual(app.kalibKeys(),[]);assert.strictEqual(app.punkte().length,0);
  await app.lauf(5);
  assert.strictEqual(app.txt('warmupTitle'),'KAMERA STELLT SICH EIN...');
});

// Belichtung laesst sich nie einstellen: manuell bleibt das Bild dunkel, die
// Automatik macht es hell.
const NIE_EINSTELLBAR=()=>{const cam=A20S_VERDACHT(),wirkung=cam.onApply;
  cam.onApply=(c,k,app)=>{wirkung(c,k,app);if((c.advanced||[]).some(a=>a.exposureMode==='manual')) app.setFrame([18,18,18]);};return cam;};

await t('Gelingt es nie: hoechstens 3 Neuversuche mit wachsender Pause, danach Ruhe und ein klarer Hinweis', async()=>{
  const app=makeApp({cam:NIE_EINSTELLBAR()});app.setFrame([18,18,18]);
  await app.start();await app.lauf(200);
  const n=neuversuche(app),erg=protokoll(app).filter(e=>e.typ==='ergebnis');
  assert.deepStrictEqual(n.map(e=>e.versuch),[1,2,3]);
  assert.deepStrictEqual(erg.map(e=>e.versuch),[0,1,2,3]);
  const pausen=n.map((e,i)=>e.t-erg[i].t),soll=app.ev('EXPOSURE_RETRY_WAIT_MS');
  pausen.forEach((x,i)=>assert.ok(x>=soll[i]&&x<soll[i]+1500,'Pause vor Versuch '+(i+1)+': '+x+' ms, Soll '+soll[i]));
  assert.ok(/zu dunkel.*im Licht neu starten/.test(app.txt('uncertaintyVal')),app.txt('uncertaintyVal'));
  assert.ok(!/neuer Versuch/.test(app.txt('uncertaintyVal')),'verspricht einen Versuch, der nicht mehr kommt');
  assert.strictEqual(app.toasts.filter(x=>/nach 3 Neuversuchen/.test(x)).length,1);
  // Ein neuer Kamerastart faengt von vorn an.
  app.ev('stopCamera()');await app.start();
  assert.strictEqual(app.ev('exposureRetry.n'),0);
  assert.ok(!/Neuversuch/.test(app.txt('debugExpVal')),app.txt('debugExpVal'));
});

await t('Stopp bzw. Neustart mitten im Neuversuch: der alte Versuch fasst nichts mehr an', async()=>{
  for(const neustart of [false,true]){
    const app=androidKamera();app.licht(0);await app.start();await app.lauf(12);
    app.licht(73);
    for(let i=0;i<200&&!app.ev('exposureRetry.running');i++) await app.frames(1);
    assert.strictEqual(app.ev('exposureRetry.running'),true,'Testaufbau: kein Neuversuch');
    await app.advance(600);                                      // mitten in der Rampe
    app.ev('stopCamera()');
    const n=app.toasts.length,befehle=app.cam.applied.length;
    if(neustart){
      await app.start();await app.lauf(20);
      stimmt(app,73,'nach dem Neustart:');
      assert.ok(!/Neuversuch/.test(app.txt('debugExpVal')));
    }else{
      await app.lauf(20);
      assert.strictEqual(app.ev('hardwareSettings'),null);
      assert.strictEqual(app.txt('ppfdVal'),'–––');
      assert.strictEqual(app.el('debugExpRow').style.display,'none','Debug-Zeile wieder eingeblendet');
      assert.strictEqual(app.cam.applied.length,befehle,'gestoppte Kamera weiter verstellt');
      assert.ok(!app.el('warmupOverlay').classList.contains('active'));
    }
    assert.strictEqual(app.ev('exposureRetry.running'),false);
    assert.ok(!app.toasts.slice(n).some(x=>/Manuell-Modus|Neuversuch/.test(x)),'Meldung des alten Versuchs: '+app.toasts.slice(n));
  }
});

await t('Kamera antwortet nie auf den Neuversuch: nach 15 s Stopp mit Meldung statt Haenger', async()=>{
  const app=androidKamera();app.licht(0);await app.start();await app.lauf(12);
  app.cam.onApply=()=>new Promise(()=>{});
  app.licht(73);app.setFrame([146,146,146]);
  await app.lauf(25);
  assert.strictEqual(neuversuche(app).length,1,'Testaufbau: kein Neuversuch');
  assert.strictEqual(app.ev('isMeasuring'),false,'App haengt im Neuversuch');
  assert.ok(app.toasts.some(x=>/reagiert nicht/.test(x)),''+app.toasts);
});

await t('Solange ein Neuversuch aussteht, stellt die App im Auto-Modus nicht an der Belichtungskorrektur (EV)', async()=>{
  const ev=app=>app.cam.applied.filter(c=>(c.advanced||[]).some(a=>a.exposureCompensation!==undefined)).length;
  const app=androidKamera();app.cam.caps.exposureCompensation={min:-4,max:4};
  app.licht(0);await app.start();app.setFrame([255,255,255]);await app.lauf(10);
  assert.strictEqual(ev(app),0,'EV-Befehl trotz ausstehendem Neuversuch');
  const ohne=androidKamera({manuell:false});ohne.cam.caps.exposureCompensation={min:-4,max:4};
  await ohne.start();ohne.setFrame([255,255,255]);await ohne.lauf(10);
  assert.strictEqual(ev(ohne),1,'Geraet ohne feste Belichtung: EV-Befehl fehlt');
});

await t('REGRESSION: traege Kamera (8 Bilder Verzug) - die Rampe wertet keine alten Bilder aus', async()=>{
  // Schwaches Licht, das die laengste Belichtung (253 ms) braucht: Bis ein Befehl
  // im Bild ankommt, vergehen dort rund 2 s. Mit festen Wartezeiten bewertete die
  // Rampe alte, dunkle Bilder und gab auf.
  const app=androidKamera({verzug:8});app.licht(0.13);
  const hs=await app.start();
  assert.strictEqual(hs.constraintsApplied,true,'aufgegeben: '+app.txt('debugExpVal'));
  await app.lauf(60);
  nahe(zahl(app.txt('ppfdVal')),0.13,0.25,'Anzeige:');             // eine Nachkommastelle
  nahe(app.raw(),0.13,0.05,'Rohwert:');
});

await t('Browser zaehlt nur selten neue Bilder (1 je Sekunde): das Warten darauf verbraucht nicht das ganze Zeitbudget', async()=>{
  // Das Bild selbst ist hier sofort aktuell, nur der Zaehler hinkt. Bei 0,2 umol
  // braucht die Rampe zwei Schritte (4 -> 16 -> 64 ms).
  const app=androidKamera(),spaeter=app.ev('setTimeout');let rufe=[],nr=0;
  app.el('videoFeed').requestVideoFrameCallback=cb=>{rufe.push(cb);return rufe.length;};
  const takt=()=>{nr++;const r=rufe;rufe=[];r.forEach(f=>f(app.ev('performance.now()'),{presentedFrames:nr,mediaTime:nr}));spaeter(takt,1000);};
  spaeter(takt,10);
  app.licht(0.2);const von=app.ev('performance.now()');
  const hs=await app.start();
  assert.strictEqual(hs.constraintsApplied,true,'aufgegeben: '+app.txt('debugExpVal'));
  assert.strictEqual(hs.exposureTuneTrail,'40→160→640');
  assert.ok(app.ev('performance.now()')-von<10000,'Start dauerte '+(app.ev('performance.now()')-von)+' ms');
});

const VERZUG=[[0,30],[8,30],[12,30],[14,30],[16,30],[14,20],[16,15]];   // [Bilder Verzug, Bilder je Sekunde]
await t('REGRESSION (Protokolle A17/A20s): erster Belichtungsbefehl geht verloren - die App sendet ihn noch einmal und startet richtig belichtet', async()=>{
  for(const [verzug,fps] of VERZUG) for(const [licht,trail] of [[2,'40→160'],[600,'40→10']]){
    const app=androidKamera({verloren:1,verzug,fps}),wo=verzug+' Bilder Verzug, '+fps+'/s, Licht '+licht+': ';app.licht(licht);
    const hs=await app.start();
    assert.strictEqual(hs.exposureTuneTrail,trail,wo+app.txt('debugExpVal'));
    assert.ok(hs.exposureTuneY>=25&&hs.exposureTuneY<=220,wo+'Y='+hs.exposureTuneY);
    await app.lauf(13);stimmt(app,licht,wo);
  }
});

await t('Ohne Verlust wird nichts doppelt gesendet', async()=>{
  const app=androidKamera({verzug:8});app.licht(73);await app.start();
  const zeiten=app.cam.applied.flatMap(c=>c.advanced||[]).map(a=>a.exposureTime).filter(x=>x!==undefined);
  assert.strictEqual(zeiten.filter((x,i)=>x===zeiten[i-1]).length,0,'Befehle: '+zeiten);
});

await t('REGRESSION: auch der wiederholte Befehl geht verloren - nach der Kontrolle wird weitergeregelt statt im Dunkeln geblieben', async()=>{
  // Das Bild der Automatik (33 ms) liegt im Zielband, die 4 ms der App nicht. Mit
  // Verzug: Direkt nach dem Zurueckstellen ist noch das alte, helle Bild da - am
  // A20s nach 10 Bildern, nach 14 nicht mehr.
  for(const [verzug,fps] of VERZUG){
    const app=androidKamera({verloren:2,verzug,fps}),wo=verzug+' Bilder Verzug, '+fps+'/s: ';app.licht(2);
    const von=app.ev('performance.now()'),hs=await app.start(),dauer=app.ev('performance.now()')-von;
    assert.strictEqual(hs.exposureTuneTrail,'40→333→666(verifySY)→160',wo+app.txt('debugExpVal'));
    assert.ok(hs.exposureTuneY>=25&&hs.exposureTuneY<=60,wo+'Bild der falschen Belichtung bewertet: Y='+hs.exposureTuneY);
    assert.ok(dauer<11000,wo+'Start dauerte '+dauer+' ms');
    await app.lauf(13);stimmt(app,2,wo);
  }
});

await t('Traege Kamera im Hellen: Start und Nachregeln ohne falsche Zwischenwerte', async()=>{
  const app=androidKamera({verzug:8,fps:12});app.licht(73);await app.start();await app.lauf(30);
  stimmt(app,73,'vorher:');
  app.licht(250);                                                // knapp uebersteuert: ein Wert ueber 250 waere ein Ueberschwinger
  let hoch=0;
  for(let i=0;i<300;i++){await app.frames(2);await app.advance(0);const z=zahl(app.txt('ppfdVal'));if(Number.isFinite(z)) hoch=Math.max(hoch,z);}
  assert.strictEqual(protokoll(app).filter(e=>e.typ==='regelung').length,2,'Testaufbau: nicht nachgeregelt');
  stimmt(app,250,'nachher:');
  assert.ok(hoch<=250*1.05,'altes Bild durch neue Belichtung geteilt: zwischendurch '+hoch);
});

await t('REGRESSION: App geht waehrend des Starts in den Hintergrund - Start bricht ab, Kamera aus, danach normal startbar', async()=>{
  const app=androidKamera();app.licht(73);
  let fertig=false;app.ev('startCamera()').then(()=>{fertig=true;});
  await app.advance(700);
  assert.strictEqual(fertig,false,'Testaufbau: Start schon fertig');
  app.sichtbar(false);await app.advance(50);
  assert.strictEqual(fertig,true,'Start laeuft im Hintergrund weiter');
  assert.strictEqual(app.tracks[0].readyState,'ended','Kamera bleibt an');
  assert.strictEqual(app.ev('isMeasuring'),false);
  assert.ok(app.toasts.some(x=>/Tab im Hintergrund/.test(x)),''+app.toasts);
  app.sichtbar(true);await app.advance(20000);
  assert.strictEqual(app.ev('isMeasuring'),false,'abgebrochener Start lebt wieder auf');
  await app.start();await app.lauf(13);
  stimmt(app,73,'nach erneutem Start:');
});

await t('Abgebrochener Start kommt spaet zurueck - die Einstellungen des naechsten Starts bleiben', async()=>{
  const app=androidKamera();app.licht(73);
  const normal=app.cam.onApply;let loslassen=null;
  app.cam.onApply=(c,k)=>new Promise(r=>{loslassen=r;});          // erster Stellbefehl haengt
  app.ev('startCamera()');await app.advance(16000);                // Watchdog bricht nach 15 s ab
  assert.ok(app.toasts.some(x=>/>15s/.test(x)),'Testaufbau: Watchdog nicht ausgeloest');
  app.cam.onApply=normal;
  await app.start();await app.lauf(13);
  stimmt(app,73,'zweiter Start:');
  const hs=app.ev('hardwareSettings');
  loslassen();await app.lauf(15);
  assert.strictEqual(app.ev('hardwareSettings'),hs,'Einstellungen des laufenden Starts ueberschrieben');
  assert.strictEqual(neuversuche(app).length,0);
  stimmt(app,73,'nachdem der erste zurueckkam:');
});

await t('Nach dem Stopp ist "–––" nicht mehr abgedunkelt', async()=>{
  const app=makeApp({cam:SW_OHNE_MELDUNG()});await app.start();await app.frames(EINSCHWINGEN+20);
  assert.strictEqual(app.el('ppfdVal').style.opacity,'0.4','Testaufbau');
  app.ev('stopCamera()');
  assert.strictEqual(app.txt('ppfdVal'),'–––');
  assert.strictEqual(app.el('ppfdVal').style.opacity,'');
});

console.log('== v3.4.33: Belichtung nach dem hellsten Farbkanal ==');
const FARBEN={weiss:[1,1,1],blau:[0,0,1],rot:[1,0.05,0.02],blurple:[1,0.05,1]};
// Geprueft wird nur, was ohne echte Kamera pruefbar ist: Ist nach dem Start kein Kanal
// ausgebrannt, liegt der hellste im Zielband, reicht das Signal? NICHT der PPFD-Wert.
async function belichtungPasst(app,wo){
  const hs=await app.start();
  assert.strictEqual(hs.constraintsApplied,true,wo+'nicht Manuell: '+app.txt('debugExpVal'));
  await app.frames(30);
  assert.strictEqual(app.txt('clippingVal'),'OK',wo+'uebersteuert nach dem Start: '+app.txt('debugExpVal'));
  const kanal=app.ev('Math.max(lastFrameSnapshot.avgR_gamma,lastFrameSnapshot.avgG_gamma,lastFrameSnapshot.avgB_gamma)');
  assert.ok(kanal>=25&&kanal<=220,wo+'hellster Kanal '+kanal);
  assert.strictEqual(app.txt('signalVal'),'OK',wo+'gut belichtet, aber Signal '+app.txt('signalVal'));
  assert.ok(!/clip↓/.test(app.txt('debugExpVal')),wo+'erst die Notbremse hat es gerichtet: '+app.txt('debugExpVal'));
}
await t('REGRESSION: Blau, Rot und Blurple starten ohne ausgebrannten Kanal (sRGB-Testkamera; keine Aussage zur Genauigkeit)', async()=>{
  for(const [name,farbe] of Object.entries(FARBEN)) for(const licht of [20,200,800,1500]){
    const app=androidKamera({farbe});app.licht(licht);
    await belichtungPasst(app,name+' '+licht+': ');
  }
});
await t('REGRESSION: dasselbe mit den gemessenen Kurven von A17 und A20s', async()=>{
  for(const [geraet,kurve] of Object.entries(KURVEN)) for(const [name,farbe] of Object.entries(FARBEN)) for(const licht of [1,10,100]){
    const app=androidKamera({kurve,farbe});app.licht(licht);
    await belichtungPasst(app,geraet+', '+name+', '+licht+'fach: ');
  }
});
await t('Die Kurven-Kamera gibt die Protokolle wieder - und ist nicht linear', async()=>{
  // Handwerte aus den Protokollen vom 24.12.2026 (y bei 4 und 16 ms). Faellt dieser
  // Test, stimmt die Testkamera nicht mehr mit den Messungen ueberein.
  for(const [geraet,[y4min,y4max],[y16min,y16max],faktorMin] of [['A17',[16.3,16.5],[88.2,89.2],15],['A20s',[1.5,2.5],[51.5,56.1],40]]){
    const app=androidKamera({kurve:KURVEN[geraet]});app.licht(1);
    const hs=await app.start(),h=protokoll(app).filter(e=>e.typ==='helligkeit');
    assert.strictEqual(hs.exposureTuneTrail,'40→160',geraet+': '+app.txt('debugExpVal'));
    const y4=h.find(e=>e.gemeldet.exposureTime===40&&e.neueBilderSeitBefehl===null&&e.y<25).y,y16=h.filter(e=>e.gemeldet.exposureTime===160).pop().y;
    assert.ok(y4>=y4min-0.5&&y4<=y4max+0.5,geraet+' bei 4 ms: '+y4);
    assert.ok(y16>=y16min-0.5&&y16<=y16max+0.5,geraet+' bei 16 ms: '+y16);
    const lin=v=>app.ev('srgbInverseEOTF('+v+'/255)');
    assert.ok(lin(y16)/lin(y4)>faktorMin,geraet+': 4fache Zeit gibt nach der sRGB-Kurve nur '+(lin(y16)/lin(y4)).toFixed(1)+'fach');
  }
});
await t('Protokoll: "y" bleibt die Augenhelligkeit (mit aelteren Protokollen vergleichbar), "kanal" ist der Regelwert', async()=>{
  const app=androidKamera({farbe:FARBEN.blau});app.licht(800);await app.start();
  const h=protokoll(app).filter(e=>e.typ==='helligkeit').pop();
  nahe(h.y,0.114*h.kanal,0.02,'y:');
  assert.ok(new RegExp('Kanal='+h.kanal.toFixed(1)).test(app.txt('debugExpVal')),app.txt('debugExpVal')+' / '+h.kanal);
});
await t('Neuversuch unter blauem Licht: "genug Licht" misst sich am selben Kanal wie die Einstellung', async()=>{
  const app=androidKamera({farbe:FARBEN.blau});app.licht(0);
  const hs=await app.start();assert.strictEqual(hs.constraintsApplied,false,'Testaufbau');
  app.licht(100);await app.lauf(25);
  assert.strictEqual(app.txt('hardwareVal'),'Manuell','kein Neuversuch: '+app.txt('uncertaintyVal'));
});

console.log('== v3.4.33: Stehendes Kamerabild ==');
const uhrLauf=async(app,sekunden)=>{for(let i=0;i<sekunden*30;i++){await app.frames(1);await app.advance(0);}};
await t('REGRESSION: Bild friert ein - kein Messwert, alles gesperrt, danach ohne Altlast weiter', async()=>{
  const app=androidKamera({verzug:3});app.licht(500);await app.start();await uhrLauf(app,12);
  stimmt(app,500,'vorher:');
  app.einfrieren(true);app.licht(50);await uhrLauf(app,1.5);
  assert.notStrictEqual(app.txt('ppfdVal'),'–––','kurzer Aussetzer von 1,5 s gilt schon als Stillstand');
  await uhrLauf(app,1.5);
  assert.strictEqual(app.txt('ppfdVal'),'–––');
  assert.ok(/steht/.test(app.txt('zoneBadge')),app.txt('zoneBadge'));
  assert.ok(/^Keine Messung/.test(app.txt('uncertaintyVal')),app.txt('uncertaintyVal'));
  assert.ok(/12h: – · 18h: –/.test(app.txt('dliVal')));
  assert.strictEqual(app.txt('reliabilityVal'),'–','Messqualitaet '+app.txt('reliabilityVal'));
  assert.strictEqual(app.el('qualityStatus').style.display,'none','"Stabilitaet" steht noch da');
  const msg=[app.ev('CAMERA_STALL_MSG')];
  assert.strictEqual(app.toasts.filter(x=>x===msg[0]).length,1,'Meldung nicht genau einmal');
  assert.deepStrictEqual(app.kalibrieren(500),msg);assert.deepStrictEqual(app.kalibKeys(),[]);
  assert.deepStrictEqual(app.trainingspunkt(500),msg);assert.strictEqual(app.punkte().length,0);
  const n=app.toasts.length;await app.ev('measureBlackLevel()');assert.deepStrictEqual(app.toasts.slice(n),msg);
  app.ev('openCalibModal()');assert.strictEqual(app.txt('currentRawVal'),'–––');app.ev('closeCalibModal()');
  await uhrLauf(app,5);
  assert.ok(protokoll(app).filter(e=>e.typ==='zustand'&&e.stillstand).length>=4,'Luecke im Protokoll');
  // Weiter geht es mit dem neuen Licht - auch der erste Wert darf nichts vom alten haben.
  app.einfrieren(false);let erster=null;
  for(let i=0;i<60&&erster===null;i++){await uhrLauf(app,1/30);const z=zahl(app.txt('ppfdVal'));if(Number.isFinite(z)) erster=z;}
  nahe(erster,50,0.05,'erster Wert danach:');
  await uhrLauf(app,5);stimmt(app,50,'danach:');
  assert.strictEqual(app.el('qualityStatus').style.display,'block');
  assert.deepStrictEqual(protokoll(app).filter(e=>e.typ==='kamerastillstand').map(e=>e.steht),[true,false]);
  app.kalibrieren(50);assert.strictEqual(app.kalibKeys().length,1,'Sperre bleibt haengen');
});
await t('Kein Fehlalarm: Browser meldet keine Bilder mehr, das Bild lebt aber (z.B. Video nicht sichtbar)', async()=>{
  const app=androidKamera({verzug:3});app.licht(500);await app.start();await uhrLauf(app,12);
  app.einfrieren(true);
  for(let i=0;i<150;i++){const v=126+(i>>1)%3;app.setFrame([v,v,v]);await uhrLauf(app,1/30);}
  assert.notStrictEqual(app.txt('ppfdVal'),'–––');assert.strictEqual(app.ev('camStall.active'),false);
});
await t('Kein Fehlalarm: abgedeckte Linse bei laufender Kamera ist 0, kein Stillstand', async()=>{
  const app=androidKamera({verzug:3});app.licht(73);await app.start();await uhrLauf(app,12);
  app.licht(0);await uhrLauf(app,8);
  assert.strictEqual(app.txt('ppfdVal'),'0.0');assert.strictEqual(app.ev('camStall.active'),false);
});
await t('Beendeter Track ist immer Stillstand; "muted" nur, wo der Browser keine Bilder zaehlt', async()=>{
  const a=makeApp({cam:MANUELL()});await a.start();await a.frames(EINSCHWINGEN+20);
  assert.ok(Number.isFinite(zahl(a.txt('ppfdVal'))),'Testaufbau');
  a.tracks.at(-1).muted=true;await a.frames(2);assert.strictEqual(a.txt('ppfdVal'),'–––','muted');
  a.tracks.at(-1).muted=false;await a.frames(30);assert.ok(Number.isFinite(zahl(a.txt('ppfdVal'))),'kommt nicht zurueck');
  a.tracks.at(-1).readyState='ended';await a.frames(2);assert.strictEqual(a.txt('ppfdVal'),'–––','ended');
  const b=androidKamera({verzug:3});b.licht(73);await b.start();await uhrLauf(b,12);
  b.tracks.at(-1).muted=true;await uhrLauf(b,1);stimmt(b,73,'muted, aber es kommen Bilder:');
});

console.log('== v3.4.33: Flacker-Pruefung auch bei Pixel-Step 8 ==');
const rand=(x,y)=>1-0.55*(((x-W/2)/(W/2))**2+((y-H/2)/(H/2))**2)/2;
const grau=f=>(x,y)=>{const v=Math.round(f(x,y));return [v,v,v];};
const step8=async bild=>{
  const app=makeApp({cam:MANUELL()});await app.start();app.ev('updatePixelStep=()=>8');
  app.setFrame(grau(bild));await app.frames(EINSCHWINGEN+30);
  assert.strictEqual(app.ev('pixelStep'),8,'Testaufbau');
  return app;
};
await t('Randabfall ohne Flackern warnt nicht (Step 8)', async()=>{
  for(const [name,bild] of [['Randabfall',(x,y)=>180*rand(x,y)],['steiler Randabfall',(x,y)=>200*rand(x,y)**2],['Lichtfleck',(x,y)=>60+120*Math.exp(-(((x-90)/50)**2+((y-80)/50)**2))]]){
    const app=await step8(bild);
    assert.strictEqual(app.txt('flickerVal'),'Stabil',name+': '+app.txt('flickerVal'));
    assert.notStrictEqual(app.el('flickerWarning').style.display,'block',name);
  }
});
await t('REGRESSION: Streifen warnen auch bei Step 8, in beiden Richtungen, und die Warnung bleibt stehen', async()=>{
  for(const [name,s] of [['senkrecht',(x)=>Math.sin(2*Math.PI*3*x/W)],['waagerecht',(x,y)=>Math.sin(2*Math.PI*3*y/H)]]){
    const app=await step8((x,y)=>150*rand(x,y)*(1+0.12*s(x,y)));
    for(let i=0;i<10;i++){
      assert.strictEqual(app.txt('flickerVal'),'WARNUNG',name+', Sekunde '+i);
      assert.strictEqual(app.el('flickerWarning').style.display,'block',name);
      await app.frames(30);
    }
    assert.strictEqual(app.ev('lastFrameSnapshot.uniformityCV')>0,true);
  }
});
await t('Die Flacker-Pruefung laeuft einmal je Sekunde und aendert den Messwert nicht', async()=>{
  const app=await step8((x,y)=>180*rand(x,y));
  const vorher=app.raw();
  app.ev("var zaehler=0;const orig=analyzeFrame;analyzeFrame=function(...a){if(a[3]===4) zaehler++;return orig.apply(this,a);};globalThis.__z=()=>zaehler");
  await app.frames(300);
  const n=globalThis.__z();delete globalThis.__z;
  assert.ok(n>=9&&n<=10,'in 10 s '+n+' Auswertungen mit Step 4');
  assert.strictEqual(app.raw(),vorher);
});

console.log('== v3.4.33: Lichtquelle "Unbekannt" ==');
const A20S_FARBE=[99,42,0.7];
const autoApp=async(bild,store)=>{const app=makeApp({cam:MANUELL({exposureTime:160,iso:100,exposureMode:'manual'}),store});app.setFrame(bild);await app.start();await app.frames(EINSCHWINGEN+80);return app;};
await t('REGRESSION: Farbe des A20s (99/42/0,7) heisst "Unbekannt", nicht "Natriumdampf"', async()=>{
  const app=await autoApp(A20S_FARBE,{});
  assert.strictEqual(app.txt('lightSourceVal'),'Unbekannt (fixiert)');
  assert.strictEqual(app.txt('confVal'),'0%');
  assert.strictEqual(app.txt('spectralFactorVal'),'×0.0185');
  assert.ok(/±\d+ %.*Lichtquelle unbekannt/.test(app.txt('uncertaintyVal')),app.txt('uncertaintyVal'));
  const s=app.ev('lastFrameSnapshot');
  assert.strictEqual(s.lichtquelle,'UNKNOWN');assert.strictEqual(s.rechenProfil,'UNKNOWN');
  assert.strictEqual(s.profilFaktor,0.0185);assert.strictEqual(s.profilUnsicherheit,0.15);
});
await t('Manuell gewaehltes Profil bleibt, was gewaehlt wurde - auch bei fremder Farbe', async()=>{
  const app=await autoApp(A20S_FARBE,{ppfd_lightsrc_v1:'WHITE_LED'});
  assert.strictEqual(app.ev('lastFrameSnapshot.lichtquelle'),'WHITE_LED');
  assert.ok(!/unbekannt/.test(app.txt('uncertaintyVal')),app.txt('uncertaintyVal'));
});
console.log('== v3.4.33: App-Version und Diffusor im Datenpunkt ==');
await t('Datenpunkt traegt Version und Diffusor; ohne Diffusor wird nicht gespeichert; Auswahl bleibt erhalten', async()=>{
  const app=makeApp({cam:MANUELL()});await app.start();await app.frames(EINSCHWINGEN+60);
  app.trainingspunkt(100);
  const p=app.punkte()[0];
  assert.strictEqual(p.appVersion,VERSION);assert.strictEqual(p.diffusor,'papier-1');
  app.el('trainDiffusor').value='';app.ev('saveTrainPoint()');
  assert.strictEqual(app.punkte().length,1,'ohne Diffusor gespeichert');
  assert.ok(/Diffusor auswählen/.test(app.toasts.at(-1)),app.toasts.at(-1));
  const neu=makeApp({store:app.store});assert.strictEqual(neu.el('trainDiffusor').value,'papier-1');
});
await t('Auswahlfeld und zulaessige Werte stimmen ueberein', async()=>{
  const feld=html.match(/<select id="trainDiffusor"[\s\S]*?<\/select>/)[0];
  const werte=[...feld.matchAll(/<option value="([^"]*)"/g)].map(m=>m[1]).filter(Boolean);
  assert.deepStrictEqual(werte,makeApp().ev('TRAIN_DIFFUSORS'));
});

console.log('== v3.4.34: Update-Hinweis und Rohbild ==');
await t('Neue Version: Hinweis nur, wenn schon eine aeltere lief - und beim Zurueckkehren wird nachgesehen', async()=>{
  for(const vorher of [true,false]){
    let cb=null,geprueft=0;
    const serviceWorker={controller:vorher?{}:null,addEventListener:(ev,fn)=>{if(ev==='controllerchange') cb=fn;},
      register:async()=>({update:async()=>{geprueft++;}})};
    const app=makeApp({navigator:{serviceWorker}});await app.advance(1);
    assert.notStrictEqual(app.el('updateHint').style.display,'block','Hinweis ohne neue Version');
    app.sichtbar(false);assert.strictEqual(geprueft,0);app.sichtbar(true);assert.strictEqual(geprueft,1);
    cb();
    assert.strictEqual(app.el('updateHint').style.display==='block',vorher,vorher?'Hinweis fehlt':'Hinweis beim ersten Besuch');
  }
});
await t('Rohbild: Protokoll zeigt Bereich und unmoegliche Tonwerte, alle 5 s, jedes Bild wird freigegeben', async()=>{
  let offen=0,format='I420';
  globalThis.VideoFrame=class{ // 8x4, halb Y=5, halb Y=100 - im Bereich 16-235 gaebe es keine 5
    constructor(){offen++;this.format=format;this.codedWidth=8;this.codedHeight=4;this.visibleRect={width:8,height:4};this.colorSpace={fullRange:false,matrix:'smpte170m'};}
    allocationSize(){return 60;}
    async copyTo(b){for(let y=0;y<4;y++) for(let x=0;x<10;x++) b[y*10+x]=x>=8?250:x<4?5:100;return [{offset:0,stride:10}];}
    close(){offen--;}
  };
  try{
    const app=makeApp({cam:MANUELL()});await app.start();await app.lauf(12);
    const r=protokoll(app).filter(e=>e.typ==='rohbild');
    assert.ok(r.length===2||r.length===3,'Eintraege in 12 s: '+r.length);
    assert.strictEqual(r[0].vollbereich,false);assert.strictEqual(r[0].unter16,0.5);assert.strictEqual(r[0].ueber235,0,'Fuellbytes am Zeilenende mitgezaehlt');
    assert.strictEqual(r[0].y1,5);assert.strictEqual(r[0].yMittel,52.5);assert.strictEqual(r[0].yAnzeige,128);
    format=null;await app.lauf(6);
    assert.strictEqual(protokoll(app).filter(e=>e.typ==='rohbild').pop().format,null,'nicht lesbares Format muss im Protokoll stehen');
    assert.strictEqual(offen,0,'VideoFrame nicht freigegeben - die Kamera bliebe irgendwann stehen');
  }finally{delete globalThis.VideoFrame;}
  const ohne=makeApp({cam:MANUELL()});await ohne.start();await ohne.lauf(12);
  assert.ok(/kein VideoFrame/.test(protokoll(ohne).find(e=>e.typ==='rohbild').fehler));
  assert.ok(zahl(ohne.txt('ppfdVal'))>0,'Messung ohne VideoFrame gestoert');
});

console.log('== v3.5.0: Belichtung auf feste Bildhelligkeit ==');
const regeln=app=>protokoll(app).filter(e=>e.typ==='regelung');
// VideoFrame-Attrappe: gibt das rohe Y der Kamera aus, wie copyTo im Browser.
async function mitRohbild(melden,fn){
  let app=null;
  globalThis.VideoFrame=class{
    constructor(){this.format='I420';this.codedWidth=8;this.codedHeight=4;this.visibleRect={width:8,height:4};this.colorSpace={fullRange:melden,matrix:'smpte170m'};}
    allocationSize(){return 48;}
    async copyTo(b){b.fill(app.rohY());return [{offset:0,stride:8}];}
    close(){}
  };
  try{await fn(a=>app=a);}finally{delete globalThis.VideoFrame;}
}
for(const g of ['A17','A20s']) await t('REGRESSION '+g+': doppeltes Licht = doppelter Wert, trotz der Kennlinie des Handys', async()=>{
  // Bis v3.4.34 ergab vierfaches Licht hier das 18- bis 67-Fache.
  const app=androidKamera({kurve:KURVEN[g],verzug:14,verloren:1});app.licht(1);await app.start();await app.lauf(14);
  const eins=zahl(app.txt('ppfdVal'));assert.ok(eins>0,app.txt('ppfdVal'));
  for(const l of [2,8,64,4,1]){app.licht(l);await app.lauf(8);nahe(zahl(app.txt('ppfdVal')),l*eins,0.03,'Licht '+l+':');}
});
await t('Handy erst nach dem Start in die Messlage gelegt: gleicher Wert wie andersherum', async()=>{
  const werte=[];
  for(const vorher of [1,0.2,20]){
    const app=androidKamera({kurve:KURVEN.A20s,verzug:14,verloren:1});app.licht(vorher);await app.start();await app.lauf(3);
    app.licht(1);await app.lauf(18);werte.push(app.raw());
  }
  nahe(werte[1],werte[0],0.03);nahe(werte[2],werte[0],0.03);
});
await t('REGRESSION Helligkeitsbereich: falsch gestrecktes Bild wird erkannt und gibt denselben Wert wie ein richtiges', async()=>{
  const kam=(bereich,store)=>androidKamera({kurve:KURVEN.A20s,verzug:4,bereich,store});
  let soll=0,sollDunkel=0;
  await mitRohbild(true,async setze=>{
    const app=kam({streckung:false});setze(app);app.licht(1);await app.start();await app.lauf(13);
    assert.strictEqual(app.ev('regelung.bereich'),'richtig');soll=app.raw();
    app.licht(0.1);await app.lauf(12);sollDunkel=app.raw();
  });
  const store={};
  await mitRohbild(false,async setze=>{
    const app=kam({streckung:true},store);setze(app);app.licht(1);await app.start();await app.lauf(13);
    assert.strictEqual(app.ev('regelung.bereich'),'voll');
    assert.strictEqual(protokoll(app).find(e=>e.typ==='bereich').quelle,'Dunkeltest');
    nahe(app.raw(),soll,0.02,'gestrecktes Bild:');
    for(const l of [5,0.5]){app.licht(l);await app.lauf(8);nahe(app.raw(),l*soll,0.03,'Licht '+l+':');}
    app.licht(0.1);await app.lauf(12); // an der laengsten Zeit, weit unter dem Ziel: hier zaehlt die Rueckrechnung
    nahe(app.raw(),sollDunkel,0.05,'schwaches Licht:');
    assert.ok(!app.toasts.some(x=>/schwarz/.test(x)),'Dunkeltest loest den Schwarzbild-Hinweis aus');
  });
  await mitRohbild(false,async setze=>{ // zweiter Start: gespeichert, kein zweiter Dunkeltest
    const app=kam({streckung:true},store);setze(app);app.licht(1);await app.start();await app.lauf(13);
    assert.strictEqual(protokoll(app).find(e=>e.typ==='bereich').quelle,'gespeichert');
    assert.ok(Math.min(...app.befehle)>1,'wieder verdunkelt: '+Math.min(...app.befehle));
    nahe(app.raw(),soll,0.02,'zweiter Start:');
  });
  for(const k of Object.keys(store)) if(/bereich/.test(k)) store[k]=store[k].replace(/"ua":"[^"]*"/,'"ua":"andere Version"');
  await mitRohbild(false,async setze=>{ // Browser aktualisiert: neu pruefen
    const app=kam({streckung:true},store);setze(app);app.licht(1);await app.start();await app.lauf(13);
    assert.strictEqual(protokoll(app).find(e=>e.typ==='bereich').quelle,'Dunkeltest');
  });
});
await t('Helligkeitsbereich: Browser nennt keinen Bereich - in Chrome wie falsch gedeutet, sonst keine Annahme', async()=>{
  for(const [userAgent,soll] of [['Mozilla/5.0 (Linux; Android 10) Chrome/140.0 Mobile','voll'],['Mozilla/5.0 (Android 10; Mobile) Firefox/140.0','unbekannt']]){
    await mitRohbild(null,async setze=>{
      const app=androidKamera({kurve:KURVEN.A20s,verzug:4,bereich:{streckung:true},navigator:{userAgent}});setze(app);app.licht(1);await app.start();await app.lauf(13);
      assert.strictEqual(app.ev('regelung.bereich'),soll,userAgent);
      assert.strictEqual(app.ev('gammaLUT[20]>srgbInverseEOTF(20/255)*1.5'),soll==='voll');
    });
  }
});
await t('Helle Stellen im Bild: kein Pendeln zwischen zu dunkel und uebersteuert', async()=>{
  const app=androidKamera({verzug:4,fleck:true});app.licht(50);await app.start();await app.lauf(14);
  const n=app.befehle.length;await app.lauf(40);
  assert.ok(app.befehle.length-n<=3,'Stellbefehle in 40 s: '+(app.befehle.length-n));
  assert.ok(zahl(app.txt('ppfdVal'))>0&&app.el('ppfdVal').style.opacity!=='0.4','dauerhaft gehalten: '+app.txt('zoneBadge'));
});
await t('Kamera nimmt Befehle an, fuehrt sie aber nicht aus: Regelung gibt auf, Wert bleibt richtig, Hinweis steht da', async()=>{
  let ab=Infinity;
  const app=androidKamera({verzug:4,taub:n=>n>ab});app.licht(50);await app.start();await app.lauf(14);
  stimmt(app,50,'vorher:');
  ab=app.befehle.length;app.licht(150);await app.lauf(20);
  assert.strictEqual(app.ev('regelung.aus'),true);
  const n=app.befehle.length;await app.lauf(20);assert.strictEqual(app.befehle.length,n,'versucht es endlos weiter');
  nahe(zahl(app.txt('ppfdVal')),150,0.05,'Zeit des letzten ausgefuehrten Befehls:');
  assert.ok(/nicht nachregeln/.test(app.txt('uncertaintyVal')),app.txt('uncertaintyVal'));
});
await t('Licht aendert sich mitten im Nachregeln (Handy wird gerade hingelegt): zaehlt nicht als taube Kamera, Wert stimmt', async()=>{
  const ref=androidKamera({kurve:KURVEN.A17,verzug:12});ref.licht(1);await ref.start();await ref.lauf(14);
  for(const [von,d] of [[5,0.1],[5,0.5],[0.6,0.9],[0.6,1.3],[1.5,2]]){
    const app=androidKamera({kurve:KURVEN.A17,verzug:12});app.licht(von);await app.start();await app.lauf(d);app.licht(1);await app.lauf(16);
    const wo='Licht '+von+' nach '+d+' s: ';
    assert.strictEqual(app.ev('regelung.fehler'),0,wo+JSON.stringify(regeln(app).map(e=>e.ergebnis)));
    nahe(app.raw(),ref.raw(),0.12,wo);
  }
});
await t('Waehrend des Nachregelns: nichts speicherbar, kein falscher Wert in der Anzeige', async()=>{
  const app=androidKamera({kurve:KURVEN.A17,verzug:10});app.licht(1);await app.start();await app.lauf(14);
  const eins=zahl(app.txt('ppfdVal'));app.licht(0.4);
  while(!app.ev('clipStepInProgress')) await app.lauf(0.1);
  assert.ok(/Belichtung wird gerade angepasst/.test(app.kalibrieren(100).join(' ')));
  assert.ok(/Belichtung wird gerade angepasst/.test(app.trainingspunkt(100).join(' ')));
  while(app.ev('clipStepInProgress')) await app.lauf(0.1);
  for(let i=0;i<20;i++){await app.lauf(0.2);if(app.ev('acceptedStreak')>20) assert.ok(zahl(app.txt('ppfdVal'))<=eins*1.03,app.txt('ppfdVal'));}
  nahe(zahl(app.txt('ppfdVal')),0.4*eins,0.05);
});
await t('Stopp mitten im Nachregeln: naechster Start regelt wieder von vorn', async()=>{
  const app=androidKamera({verzug:4});app.licht(50);await app.start();
  while(!app.ev('clipStepInProgress')) await app.lauf(0.1);
  app.ev('stopCamera()');await app.advance(3000);
  assert.strictEqual(app.ev('clipStepInProgress'),false);assert.strictEqual(app.ev('regelung.aus'),false);
  await app.start();await app.lauf(14);stimmt(app,50,'nach Neustart:');
  assert.ok(regeln(app).length>=1);
});
await t('Schwarzwertmessung: die Regelung stellt nicht um, solange die Linse abgedeckt ist', async()=>{
  const app=androidKamera({verzug:4});app.licht(50);await app.start();await app.lauf(14);
  const n=app.befehle.length;let fertig=false;
  app.ev('measureBlackLevel()').then(()=>{fertig=true;});app.licht(0.3);  // nicht ganz dicht
  while(!fertig) await app.lauf(0.2);
  assert.strictEqual(app.befehle.length,n,'waehrend der Messung umgestellt');
});
await t('Sehr wenig Licht: Belichtung an der Grenze, Wert mit Hinweis und groesserer Unsicherheit', async()=>{
  const app=androidKamera({kurve:KURVEN.A17,verzug:4});app.licht(0.1);await app.start();await app.lauf(25);
  assert.ok(app.befehle.at(-1)<=1000,'laenger als 100 ms');
  assert.ok(/Bild dunkel/.test(app.txt('uncertaintyVal')),app.txt('uncertaintyVal'));
  assert.ok(app.ev('lastFrameSnapshot.uKurve')>0);
});

console.log('== v3.5.1: Messwert und Speicherung bei Kamerafehlern ==');
const laufendeKamera=async(licht,opts={})=>{
  const app=androidKamera({verzug:4,...opts});
  app.licht(licht);await app.start();await app.lauf(16);
  return app;
};
function keineUebernahme(app){
  assert.strictEqual(app.txt('ppfdVal'),'–––');
  app.kalibrieren(140);app.trainingspunkt(140);
  assert.deepStrictEqual(app.kalibKeys(),[]);
  assert.deepStrictEqual(app.punkte(),[]);
  assert.strictEqual(app.ev('customCalibFactor'),null);
}

await t('R1: verlorene Rueckstellung nach Kennlinien-Test wird wiederholt',async()=>{
  // Die Kamera bestaetigt den ersten Rueckweg von 24 auf 40 nur im Cache.
  let probe=false,verloren=false;
  const app=await laufendeKamera(70,{taub:(i,t)=>{
    if(Math.abs(t-24)<0.01) probe=true;
    if(probe&&!verloren&&t===40){verloren=true;return true;}
    return false;
  }});
  assert.ok(verloren);
  stimmt(app,70,'vor der Kalibrierung');
  app.kalibrieren(70);
  nahe(app.ev('customCalibFactor'),1,0.03);
});

await t('R1: ignorierte Befehle bei Dunkelheit und Saettigung sperren Messwert und Speicherung',async()=>{
  for(const [licht,extrem] of [[150,0],[50,500]]){
    let ignorieren=false;
    const app=await laufendeKamera(licht,{taub:()=>ignorieren});
    stimmt(app,licht,'vorher');
    const n=app.befehle.length;
    ignorieren=true;app.licht(extrem);await app.lauf(10);
    assert.ok(app.befehle.length>n);
    app.licht(licht);await app.lauf(12);
    keineUebernahme(app);
    assert.ok(app.toasts.some(m=>/Belichtung nicht bestätigt/.test(m)));
  }
});

await t('R1: Lichtwechsel beim Aufdecken ersetzt keine Gegenprobe',async()=>{
  let ignorieren=false;
  const app=await laufendeKamera(70,{taub:()=>ignorieren});
  stimmt(app,70,'vorher');
  assert.ok(app.ev('regelung.kurve'));
  ignorieren=true;app.licht(0);await app.lauf(10);
  app.licht(150);await app.lauf(0.5);
  app.licht(70);await app.lauf(10);
  keineUebernahme(app);
  assert.strictEqual(app.tracks[0].readyState,'ended');
});

await t('R1: Lichtwechsel waehrend der Gegenprobe (Handy wird hingelegt) stoppt die Messung nicht',async()=>{
  for(const [g,von,d] of [['A17',5,1.3],['A20s',5,1.7],['A20s',1.5,0.9],['A20s',0.1,0.1]]){
    const wo=g+' Licht '+von+' nach '+d+' s: ';
    const ref=androidKamera({kurve:KURVEN[g],verzug:12});ref.licht(1);await ref.start();await ref.lauf(14);
    const app=androidKamera({kurve:KURVEN[g],verzug:12});app.licht(von);await app.start();await app.lauf(d);app.licht(1);await app.lauf(20);
    assert.strictEqual(app.tracks[0].readyState,'live',wo+app.toasts.join());
    assert.strictEqual(app.ev('regelung.unbestaetigt'),false,wo);
    assert.ok(/\d/.test(app.txt('ppfdVal')),wo+app.txt('ppfdVal'));
    nahe(app.raw(),ref.raw(),0.12,wo);
  }
});

await t('R1: Licht kommt erst waehrend des ersten Einstellens - Kennlinie wird trotzdem gemessen',async()=>{
  for(const g of ['A17','A20s']){
    const app=androidKamera({kurve:KURVEN[g],verzug:12});app.licht(0.05);await app.start();await app.lauf(0.1);app.licht(1);await app.lauf(18);
    assert.ok(app.ev('regelung.kurve'),g);
    const r=app.raw();app.licht(1.3);await app.lauf(4);
    nahe(app.raw(),1.3*r,0.06,g);
  }
});

await t('Schwarzwert geht auch, wenn die Linse schon eine Weile abgedeckt ist; Kalibrieren bleibt gesperrt',async()=>{
  const app=androidKamera({kurve:KURVEN.A20s,verzug:12});app.licht(1);await app.start();await app.lauf(14);
  app.licht(0);await app.lauf(8);
  assert.strictEqual(app.ev('regelung.unbestaetigt'),true);
  app.kalibrieren(140);assert.deepStrictEqual(app.kalibKeys(),[]);
  app.ev('measureBlackLevel()');await app.lauf(6);
  assert.ok(app.store.ppfd_blackLevelRGB_v1_user,app.toasts.join(' | '));
});

await t('R1: Clip-Stufe wirksam, aber Treiber meldet noch die alte Belichtungszeit',async()=>{
  let ignorieren=false;
  const app=await laufendeKamera(70,{taub:()=>ignorieren});
  stimmt(app,70,'vorher');
  ignorieren=true;app.licht(20);await app.lauf(12);
  assert.strictEqual(app.ev('regelung.aus'),true);
  ignorieren=false;
  const track=app.tracks[0],lesen=track.getSettings;
  const vorher=lesen().exposureTime;
  track.getSettings=()=>({...lesen(),exposureTime:vorher});
  app.licht(500);await app.lauf(8);
  nahe(app.belichtung(),vorher*1e-4/4,0.01,'Clip-Stufe am Sensor');
  assert.ok(protokoll(app).some(e=>e.typ==='clipStufe'&&e.reason==='no-effect'));
  keineUebernahme(app);
});

await t('R2: ein verspaeteter Befehl darf keine weitere Messung mit alter Zeit erzeugen',async()=>{
  const app=await laufendeKamera(50);
  stimmt(app,50,'vorher');
  const alt=app.cam.onApply;
  let fertig=false;
  app.cam.onApply=async(...args)=>{
    await new Promise(r=>app.ev('setTimeout')(r,6100));
    alt(...args);fertig=true;
  };
  app.licht(150);await app.lauf(15);
  assert.ok(fertig);assert.strictEqual(app.tracks[0].readyState,'ended');
  keineUebernahme(app);
  app.cam.onApply=alt;
  await app.start();await app.lauf(16);stimmt(app,150,'Neustart');
});

await t('R2: auch die Clip-Stufe hat eine Frist und loest die Sperre',async()=>{
  const app=await laufendeKamera(70);
  stimmt(app,70,'vorher');
  const n=app.befehle.length;
  let wartet=false;
  app.ev('regelung.aus=true'); // gezielt den unabhaengigen Clip-Pfad ausloesen
  app.cam.onApply=()=>{wartet=true;return new Promise(()=>{});};
  app.licht(500);await app.lauf(15);
  assert.ok(wartet);assert.strictEqual(app.befehle.length,n);
  assert.strictEqual(app.ev('clipStepInProgress'),false);
  assert.strictEqual(app.tracks[0].readyState,'ended');
  keineUebernahme(app);
});

await t('R3: kein aktuelles Videobild, auch bei beendetem Track keine alten Daten speichern',async()=>{
  const app=await laufendeKamera(100);
  stimmt(app,100,'vorher');
  app.el('videoFeed').readyState=1;
  app.kalibrieren(100);app.trainingspunkt(100); // vor dem naechsten Animationsframe
  await app.frames(2);keineUebernahme(app);
  app.el('videoFeed').readyState=4;await app.lauf(2);stimmt(app,100,'wieder da');
  app.einfrieren(true);app.tracks[0].readyState='ended';app.el('videoFeed').readyState=1;
  await app.lauf(4);keineUebernahme(app);
  assert.strictEqual(app.txt('reliabilityVal'),'–');
});

await t('R4: tatsaechliche Kameraseite bestimmt Kalibrierung, Schwarzwert und Trainingspunkt',async()=>{
  const store={};
  const front=await laufendeKamera(70,{store});
  front.kalibrieren(140);
  const key='ppfd_calib2_v1_user_AUTO';
  assert.strictEqual(JSON.parse(store[key]).p1.ref,140);
  nahe(front.ev('customCalibFactor'),2,0.03);
  front.ev('stopCamera()');
  store.ppfd_blackLevelRGB_v1_user=JSON.stringify({r:0.01,g:0.01,b:0.01});
  const back=await laufendeKamera(70,{store,facingMode:'environment'});
  stimmt(back,70,'Rueckkamera');
  assert.strictEqual(back.ev('blackLevelLin'),0);
  assert.strictEqual(back.ev('customCalibFactor'),null);
  assert.match(back.txt('cameraToggle'),/Rückkamera/);
  back.trainingspunkt(70);assert.strictEqual(back.punkte()[0].kamera,'environment');
  back.kalibrieren(70);
  assert.strictEqual(JSON.parse(store.ppfd_calib2_v1_environment_AUTO).p1.ref,70);
  assert.strictEqual(JSON.parse(store[key]).p1.ref,140);
});

await t('R4: verspaetetes Rohbild der Frontkamera aendert den Bereich der Rueckkamera nicht',async()=>{
  const app=makeApp({cam:MANUELL()});
  let alt=true,beendet=false;
  globalThis.VideoFrame=class{
    constructor(){this.format='I420';this.colorSpace={fullRange:false};this.codedWidth=8;this.codedHeight=4;}
    allocationSize(){return 48;}
    async copyTo(buf){
      if(alt){
        await new Promise(r=>app.ev('setTimeout')(r,800));
        buf.fill(2);beendet=true;
      }else buf.fill(100);
      return [{offset:0,stride:8}];
    }
    close(){}
  };
  try{
    await app.start();await app.frames(2);
    assert.ok(app.ev('regelung.lauf'));
    app.ev('stopCamera()');alt=false;
    app.cam.settings.facingMode='environment';
    await app.start();await app.lauf(12);
    assert.ok(beendet);
    assert.strictEqual(app.ev('cameraFacing'),'environment');
    assert.strictEqual(app.ev('gespeicherterBereich()'),null);
    assert.strictEqual(app.ev('regelung.bereich'),'unbekannt');
  }finally{delete globalThis.VideoFrame;}
});

await t('R5: Speicherfehler beim Kalibrieren aendert weder Speicher noch aktive Kalibrierung',async()=>{
  const app=await laufendeKamera(70);
  const key='ppfd_calib2_v1_user_AUTO';
  app.kalibrieren(140);
  const alt=app.store[key],faktor=app.ev('customCalibFactor');
  assert.strictEqual(JSON.parse(alt).p1.ref,140);
  app.licht(150);await app.lauf(12);
  const versuche=[];
  app.ev('localStorage').setItem=k=>{versuche.push(k);throw new Error('quota');};
  app.ev('openCalibModal()');
  const meldungen=app.kalibrieren(300);
  assert.deepStrictEqual(versuche,[key]);
  assert.match(meldungen.join(' '),/nicht gespeichert/);
  assert.strictEqual(app.store[key],alt);
  assert.strictEqual(app.ev('customCalibFactor'),faktor);
  assert.strictEqual(app.ev('calibPoints'),1);
  assert.ok(app.el('calibModal').classList.contains('open'));
});

await t('R6: keine Bereichskorrektur aus einzelnen Bytes von 10-/12-Bit-Pixeln',async()=>{
  let format,offen=0;
  globalThis.VideoFrame=class{
    constructor(){this.format=format;this.colorSpace={fullRange:false};this.codedWidth=8;this.codedHeight=4;offen++;}
    allocationSize(){return 96;}
    async copyTo(buf){new Uint16Array(buf.buffer).fill(512);return [{offset:0,stride:16}];}
    close(){offen--;}
  };
  try{
    for(format of ['I420P10','I422P12','I444P10']){
      const app=makeApp({store:{ppfd_bereich_v1_user:JSON.stringify({ua:'Node-Test',urteil:'voll'})}});
      assert.strictEqual((await app.ev('leseRohbild()')).y50,undefined);
      await app.ev('pruefeBereich(null,40,null)');
      assert.strictEqual(app.ev('regelung.bereich'),'unbekannt');
      assert.strictEqual(app.ev('gespeicherterBereich()'),null);
      assert.strictEqual(offen,0);
    }
  }finally{delete globalThis.VideoFrame;}
});

console.log('== v3.5.2: bewegtes Handy, farbiges und flimmerndes Licht ==');
// Abstand in cm -> Licht, bezogen auf 25 cm (KURVEN: licht 1 = Birne 1 bei 25 cm)
const beiCm=cm=>(25/cm)**2;
const handy=async(g,licht,s=13,opts={})=>{
  const app=androidKamera({kurve:KURVEN[g],verzug:12,...opts});app.licht(licht);await app.start();await app.lauf(s);return app;
};
const live=(app,wo)=>{
  assert.strictEqual(app.tracks.at(-1).readyState,'live',wo+app.toasts.join(' | '));
  assert.ok(Number.isFinite(zahl(app.txt('ppfdVal')))&&app.el('ppfdVal').style.opacity!=='0.4',wo+app.txt('ppfdVal')+' '+app.txt('zoneBadge'));
};
await t('REGRESSION v3.5.0: Handy kurz naeher an die Lampe und zurueck - danach wieder derselbe Wert, keine Sperre', async()=>{
  for(const g of ['A17','A20s']){
    const soll={};for(const cm of [25,40]) soll[cm]=(await handy(g,beiCm(cm))).raw();
    for(const [von,nah,nach] of [[25,11,25],[25,11,40],[25,5,25],[40,15,40]]) for(const s of [3,4]){
      const wo=`${g} ${von} -> ${nah} cm (${s} s) -> ${nach} cm: `;
      const app=await handy(g,beiCm(von));app.licht(beiCm(nah));await app.lauf(s);app.licht(beiCm(nach));await app.lauf(15);
      live(app,wo);nahe(app.raw(),soll[nach],0.08,wo);
      assert.ok(!/Bild dunkel/.test(app.txt('uncertaintyVal')),wo+app.txt('uncertaintyVal'));
    }
  }
});
await t('REGRESSION v3.5.0: Kalibrieren nach kurzem Annaehern verfaelscht die Skala nicht', async()=>{
  for(const g of ['A17','A20s']){
    const store={};const app=await handy(g,5.2,13,{store});app.licht(60);await app.lauf(3);app.licht(5.2);await app.lauf(20);
    app.kalibrieren(100);assert.strictEqual(app.kalibKeys().length,1,g+app.toasts.join(' | '));
    const neu=await handy(g,5.2,14,{store:app.store});
    nahe(zahl(neu.txt('ppfdVal')),100,0.06,g+' nach Neustart:');
  }
});
await t('REGRESSION v3.5.1: langsam bewegte Hand stoppt die Messung nicht; Hinweis nennt das schwankende Licht, danach stimmt der Wert', async()=>{
  let hinweis=0;
  for(const [g,m,mitte] of [['A17',0.6,8],['A17',1.2,1],['A20s',1.2,1],['A20s',1.2,8]]){
    const wo=`${g} Licht ${mitte} Schwankung ${m}: `,soll=(await handy(g,mitte)).raw(),app=await handy(g,mitte,0);
    for(let i=1;i<=160;i++){
      app.licht(mitte*Math.exp(m*Math.sin(2*Math.PI*i*0.25/12)));await app.lauf(0.25);
      if(/Licht schwankt/.test(app.txt('zoneBadge'))){hinweis++;assert.strictEqual(app.txt('ppfdVal'),'–––',wo);}
    }
    assert.strictEqual(app.tracks[0].readyState,'live',wo+app.toasts.join(' | '));
    app.licht(mitte);await app.lauf(15);live(app,wo);nahe(app.raw(),soll,0.08,wo);
  }
  assert.ok(hinweis>0,'Hinweis "Licht schwankt" kam nie');
});
await t('REGRESSION v3.5.1: Licht aendert sich beim Einregeln - bei ruhigem Handy haengt der Wert danach nicht an der Kennlinie', async()=>{
  for(const g of ['A17','A20s']){
    const soll=(await handy(g,1.6)).raw();
    for(const d of [0.4,0.8,1.2,1.6]){
      const app=await handy(g,1,13);app.licht(6);await app.lauf(1+d);app.licht(1.6);await app.lauf(15);
      live(app,g+' '+d);nahe(app.raw(),soll,0.05,g+' nach '+d+' s: ');
    }
    // Kennlinie absichtlich falsch: Bei ruhigem Licht neben dem Ziel stellt die App neu ein
    const app=await handy(g,1,13);app.ev('regelung.kurve=[{h:0,x:-3},{h:1,x:-2.4}]');app.licht(1.25);await app.lauf(12);
    nahe(app.raw(),(await handy(g,1.25)).raw(),0.05,g+' falsche Kennlinie: ');
  }
});
await t('Falsche Kennlinie (Handy war in Bewegung): Belichtung pendelt nicht zwischen zu hell und zu dunkel', async()=>{
  for(const g of ['A17','A20s']){
    const soll=(await handy(g,1)).raw(),app=await handy(g,2.4);
    app.ev('regelung.kurve=[{h:Math.log(92),x:Math.log(0.056)},{h:Math.log(213),x:Math.log(0.102)}]');
    app.licht(1);await app.lauf(9);live(app,g);nahe(app.raw(),soll,0.05,g+': ');
    const n=app.befehle.length;await app.lauf(20);assert.ok(app.befehle.length-n<=1,g+' pendelt: '+(app.befehle.length-n));
  }
});
await t('Ruhiges Licht: nach dem Einstellen keine weiteren Stellbefehle, auch an der Hoechstzeit', async()=>{
  for(const g of ['A17','A20s']) for(const licht of [0.15,1,5.2]){
    const app=await handy(g,licht,16);const n=app.befehle.length;await app.lauf(30);
    assert.ok(app.befehle.length-n<=1,g+' Licht '+licht+': '+(app.befehle.length-n)+' Befehle in 30 s');
  }
});
await t('Helle Stellen im Bild und Handy weiter weg: Obergrenze faellt, kein Pendeln', async()=>{
  const soll=await (async()=>{const a=androidKamera({verzug:4,fleck:true});a.licht(15);await a.start();await a.lauf(14);return a.raw();})();
  const app=androidKamera({verzug:4,fleck:true});app.licht(50);await app.start();await app.lauf(14);
  app.licht(15);await app.lauf(15);nahe(app.raw(),soll,0.1,'nach dem Entfernen:');
  const n=app.befehle.length;await app.lauf(30);assert.ok(app.befehle.length-n<=3,'pendelt: '+(app.befehle.length-n));
});
await t('Grosser Lichtsprung: Wert nach hoechstens 8,5 s; aufgebrauchte Schritte heissen nicht "eingestellt"', async()=>{
  for(const g of ['A17','A20s']) for(const [von,nach] of [[1,30],[30,1],[0,30]]){
    const soll=(await handy(g,nach)).raw(),app=await handy(g,1);app.licht(von);await app.lauf(12);app.licht(nach);await app.lauf(8.5);
    const wo=`${g} ${von} -> ${nach}: `;live(app,wo);nahe(app.raw(),soll,0.12,wo);
    for(const e of app.ev('diagLog').filter(e=>e.typ==='regelung'&&e.ergebnis==='eingestellt')){
      const l=e.schritte.at(-1);assert.ok(l.clip<=0.15,wo+'"eingestellt" bei '+l.clip*100+' % Uebersteuerung');
    }
  }
});
await t('REGRESSION v3.4.31: Start im Dunkeln, dann stark farbiges Licht - Neuversuch kommt trotz hellem Kanal', async()=>{
  const app=androidKamera({farbe:[2.8,0.9,0.05]});app.licht(0);await app.start();await app.lauf(5);
  assert.strictEqual(app.ev('hardwareSettings.constraintsApplied'),false,'Testaufbau');
  app.licht(60);await app.lauf(2);
  const start=app.ev('exposureRetry.n');await app.lauf(20);
  assert.ok(app.ev('hardwareSettings.constraintsApplied'),'kein Manuell-Modus, Versuche '+start+' '+app.txt('ppfdVal')+' '+app.txt('zoneBadge'));
  assert.ok(/\d/.test(app.txt('ppfdVal')),app.txt('ppfdVal')+' '+app.txt('zoneBadge'));
});
await t('Flimmernde Lampe ohne Messwert: Abzeichen nennt das Flimmern statt der Ausleuchtung', async()=>{
  const app=makeApp({cam:MANUELL()});await app.start();await app.frames(EINSCHWINGEN+90);
  assert.ok(!/flimmert/.test(app.txt('zoneBadge')));
  app.setFrame((x,y)=>{const v=Math.floor(y/70)%2?30:200;return [v,v,v];});await app.frames(90);
  assert.strictEqual(app.ev('lastFlickerResult.isFlickering'),true,'Testaufbau');
  assert.strictEqual(app.txt('zoneBadge'),'Gehalten: Lampe flimmert');
  assert.ok(/gehalten: Lampe flimmert/.test(app.txt('uncertaintyVal'))&&!/Ausleuchtung/.test(app.txt('uncertaintyVal')),app.txt('uncertaintyVal'));
  const neu=makeApp({cam:MANUELL()});neu.setFrame((x,y)=>{const v=Math.floor(y/70)%2?30:200;return [v,v,v];});await neu.start();await neu.frames(EINSCHWINGEN+90);
  assert.strictEqual(neu.txt('ppfdVal'),'–––');
  assert.strictEqual(neu.txt('zoneBadge'),'Lampe flimmert – kein Messwert');
});

console.log('== v3.5.3: Speichern erst mit fertig eingestellter Belichtung ==');
await t('REGRESSION v3.5.2: Kalibrieren vor dem Feinstellen wird abgelehnt - gespeichert wird nur der richtige Wert, auch nach Neustart', async()=>{
  for(const g of ['A17','A20s']){
    const soll=(await handy(g,1.25)).raw();let gesperrt=0;
    for(const s of [1,1.5,2,2.5,3]){
      const app=await handy(g,1);app.ev('regelung.kurve=[{h:0,x:-3},{h:1,x:-2.4}]');app.licht(1.25);await app.lauf(s);
      const wo=`${g} nach ${s} s: `;assert.ok(app.raw()>soll*1.3,wo+'Testaufbau, Rohwert '+app.raw());
      const m=app.kalibrieren(10).join(' | ');app.trainingspunkt(10);
      assert.deepStrictEqual(app.kalibKeys(),[],wo+'kalibriert auf falschen Rohwert');assert.strictEqual(app.punkte().length,0,wo+'Trainingspunkt');
      if(/noch nicht fertig eingestellt/.test(m)) gesperrt++;
      await app.lauf(12);app.kalibrieren(10);assert.strictEqual(app.kalibKeys().length,1,wo+app.toasts.join(' | '));
      nahe(JSON.parse(app.store[app.kalibKeys()[0]]).p1.raw,soll,0.05,wo);
      app.trainingspunkt(10);nahe(app.punkte()[0].rawPPFDUncalibrated,soll,0.05,wo+'Trainingspunkt');
      if(s===2.5){const neu=await handy(g,1.25,14,{store:app.store});nahe(zahl(neu.txt('ppfdVal')),10,0.06,wo+'nach Neustart');}
    }
    assert.ok(gesperrt>=3,g+': Hinweis auf das Einstellen kam nur '+gesperrt+'-mal');
  }
});
await t('REGRESSION v3.5.2: Handy mitten im Einregeln bewegt - Lauf endet nicht an einer veralteten Eingrenzung', async()=>{
  for(const g of ['A17','A20s']){
    const soll=(await handy(g,3.66)).raw(),app=await handy(g,40.6);
    for(const [l,s] of [[3.27,1.6],[35,0.47],[3.66,15]]){app.licht(l);await app.lauf(s);}
    live(app,g);nahe(app.raw(),soll,0.05,g+': ');
  }
});
await t('Kalibrieren bleibt moeglich: flackerndes Licht, Hoechstzeit, Lampe weit weg - Sperre haelt nie laenger als 8 s', async()=>{
  for(const g of ['A17','A20s']){
    const app=await handy(g,5);let ok=0;
    for(let i=0;i<120;i++){                                       // nach dem Wechsel dauernd +-9 %, nie 3 s ruhig
      app.licht(6.4*(1+0.09*(i%2?1:-1)));await app.lauf(0.1);
      if(i>=95&&i%5===0){app.kalibrieren(100);if(app.kalibKeys().length){ok++;app.ev('resetCalibration()');}}
    }
    assert.ok(ok>=3,g+' flackernd: nur '+ok+' von 5 angenommen, '+app.toasts.at(-1));
    const dunkel=await handy(g,0.9,16);assert.strictEqual(dunkel.ev('feinSperre()'),false,g+' ruhig');
    dunkel.kalibrieren(5);assert.strictEqual(dunkel.kalibKeys().length,g==='A17'?1:0,g+' '+dunkel.toasts.at(-1));
  }
});

console.log('\n'+pass+' passed, '+fail+' failed');
process.exit(fail?1:0);
})();
