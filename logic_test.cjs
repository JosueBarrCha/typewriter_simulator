// No browser or packages needed: tests application logic with explicit DOM/audio mocks.
// This does not replace the Playwright visual/audio integration checks.
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");

const ids = new Map();
const style = () => ({ setProperty(k,v) { this[k] = v; } });
function element() {
  const classes = new Set();
  return {
    value: "", style: style(), dataset: {}, checked: false, textContent: "", scrollTop: 0, scrollLeft: 0,
    selectionStart: 0, selectionEnd: 0, selectionDirection: "none", clientHeight: 500, clientWidth: 800,
    offsetLeft: 240, offsetTop: 375,
    classList: { add(c){classes.add(c);}, remove(c){classes.delete(c);}, toggle(c,on) { if(on) classes.add(c); else classes.delete(c); }, contains(c) { return classes.has(c); } },
    setAttribute() {}, addEventListener() {}, append() {}, replaceChildren() {},
    setSelectionRange(a,b) { this.selectionStart=a; this.selectionEnd=b; },
    getBoundingClientRect() { return { left: 0, top: 0 }; },
    focus() {}, animate() { return { cancel() {} }; }
  };
}
const document = {
  documentElement: element(), body: element(), getElementById(id) {
    if (!ids.has(id)) ids.set(id,element());
    return ids.get(id);
  },
  createElement: element, createTextNode: () => ({nodeValue:""}),
  querySelectorAll: () => [], querySelector: () => null, addEventListener() {}
};
const hits=[]; let resumeCalls=0; const blobs=[]; let fallbackPlays=0;
function node() {
  return { frequency:{value:0}, Q:{value:0}, threshold:{value:0},ratio:{value:0},
    gain:{setValueAtTime(){},exponentialRampToValueAtTime(){}},
    connect(target){return target;}, start(t){hits.push(t);},stop(){}
  };
}
class MockContext {
  constructor(){this.state="suspended";this.currentTime=1;this.sampleRate=22050;this.destination=node();}
  resume(){resumeCalls++;this.state="running";return Promise.resolve();}
  createDynamicsCompressor(){return node();}
  createBuffer(_,length){return {getChannelData:()=>new Float32Array(length)};}
  createBufferSource(){return node();}
  createBiquadFilter(){return node();}
  createGain(){return node();}
  createOscillator(){return node();}
}
const saved = new Map();
const context=vm.createContext({
  document, window:{AudioContext:MockContext,matchMedia:()=>({matches:false}),addEventListener(){}},
  localStorage:{getItem:k=>saved.get(k)||null,setItem:(k,v)=>saved.set(k,v)}, ResizeObserver:class{observe(){}},
  requestAnimationFrame:()=>1, getComputedStyle:()=>({lineHeight:"32",paddingTop:"365",fontSize:"19px"}),
  Blob, URL:{createObjectURL(blob){blobs.push(blob);return "blob:mock";}},
  Audio:class{play(){fallbackPlays++;return Promise.resolve();}}, setTimeout,clearTimeout,console
});
const run=script=>vm.runInContext(script,context);
run(fs.readFileSync(path.join(__dirname,"app.js"),"utf8"));
(async()=>{
  // Cursor/light geometry including document scroll offset.
  const editor=ids.get("editor");
  editor.scrollTop=125; editor.scrollLeft=3;
  run("positionSpotlight({left:240,top:425,lineHeight:20})");
  assert.equal(ids.get("spotlight").style.left,"237px");
  assert.equal(ids.get("spotlight").style.top,"327px");
  run("positionSpotlight({left:300,top:425,lineHeight:20})");
  assert.equal(ids.get("spotlight").style.left,"297px");
  assert.equal(run("writingLineTop(500,32)"),445);
  run("resizePaper()");
  assert.ok(parseFloat(editor.style.paddingTop)+parseFloat(editor.style.paddingBottom)<editor.clientHeight);
  editor.clientHeight=220;
  run("resizePaper()");
  assert.ok(parseFloat(editor.style.paddingTop)+parseFloat(editor.style.paddingBottom)<editor.clientHeight);
  editor.clientHeight=500;
  // Simulate an actual wrap: the next caret line rises to the same rail and
  // its horizontal position returns to the left margin.
  editor.scrollLeft=0;
  run("marker.offsetTop=605; marker.offsetLeft=510; alignCaret()");
  assert.equal(editor.scrollTop,160);
  assert.equal(ids.get("spotlight").style.top,"484px");
  assert.equal(ids.get("spotlight").style.left,"510px");
  run("marker.offsetTop=637; marker.offsetLeft=240; returnCarriage(); alignCaret()");
  assert.equal(editor.scrollTop,192,"A line break must advance the paper by one line");
  assert.equal(ids.get("spotlight").style.top,"484px","The lamp stays on the fixed rail");
  assert.equal(ids.get("spotlight").style.left,"240px","The lamp returns to the left margin");
  assert.ok(ids.get("paper").classList.contains("returning"));
  assert.equal(run("wordCount('Hola mundo')"),2);
  assert.equal(run("characterCount('a🙂')"),2);
  assert.equal(await run("initAudio()"),true);
  assert.equal(resumeCalls,1);
  run("playSound('key'); playSound('space'); playSound('return')");
  assert.ok(hits.length>=10, "The running audio context received key, space and return events");
  for(const kind of ["key","space","delete","return"]){
    run("makeSample("+JSON.stringify(kind)+")");
    const blob=blobs.at(-1);
    assert.equal(blob.type,"audio/wav");
    const bytes=Buffer.from(await blob.arrayBuffer());
    assert.equal(bytes.toString("ascii",0,4),"RIFF");
    assert.equal(bytes.toString("ascii",8,12),"WAVE");
    assert.equal(bytes.readUInt32LE(40),bytes.length-44);
    let peak=0;
    for(let i=44;i<bytes.length;i+=2) peak=Math.max(peak, Math.abs(bytes.readInt16LE(i)));
    assert.ok(peak>1000, "The synthesized WAV must contain a non-silent signal");
  }
  run("audioFallback=true; playSound('key')");
  await new Promise(r=>setImmediate(r));
  assert.equal(fallbackPlays,1);
  assert.equal(run("audioUnlocked"),true);
  run("state.settings.sound=false; playSound('key')");
  assert.equal(fallbackPlays,1, "Muted sound must not play");
  console.log("PASS: app startup, spotlight tracking, fixed rail and line return, text counts, audio unlock, mechanical events, non-silent PCM WAV fallback, mute.");
})().catch(e=>{console.error(e);process.exitCode=1;});
