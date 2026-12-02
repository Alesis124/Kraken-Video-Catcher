const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const test=require('node:test'),assert=require('node:assert/strict');
const source=fs.readFileSync(path.join(__dirname,'../kraken-catcher/popup.js'),'utf8');
function element(){return {textContent:'',innerHTML:'',style:{},classList:{add(){},remove(){},toggle(){}},children:[],appendChild(v){this.children.push(v)},querySelector(){return null}};}
function sandbox(){
 const c=vm.createContext({chrome:{runtime:{onMessage:{addListener(){}}},tabs:{query(){}}},document:{createElement:()=>element()},KrakenPresentation:{formatTime:s=>String(s)},Date,Math,Number,console});
 vm.runInContext(source,c);return c;
}
test('all built-in popup icons use local SVGs, no emoji glyphs',()=>{
 assert.doesNotMatch(source,/\p{Extended_Pictographic}/u);
 const c=sandbox();for(const n of ['download','cancel','copy','terminal','check','error','loading','film']) assert.match(vm.runInContext(`iconMarkup('${n}')`,c),/^<svg .*aria-hidden="true"/);
});
test('native HLS progress shows real percentage, stage and ETA in popup',()=>{
 const c=sandbox(),els={}; c.card={querySelector:n=>els[n]??=element()};
 vm.runInContext("dlElements.test=card;updateProgress({dlId:'test',loaded:30,total:100,unit:'media_seconds',statusText:'HLS estándar: segmento 3/10',etaSeconds:14,mediaSpeed:5})",c);
 assert.equal(els['.progress-right'].textContent,'30%');assert.equal(els['.progress-bar-fill'].style.width,'30%');assert.match(els['.progress-status'].textContent,/segmento 3\/10.*14.*5\.00x/);
 assert.match(els['.btn-dl'].innerHTML,/svg/);
});
test('processing stage stays at actual 98 percent until saved',()=>{
 const c=sandbox(),els={}; c.card={querySelector:n=>els[n]??=element()};
 vm.runInContext("dlElements.test=card;updateProgress({dlId:'test',loaded:98,total:100,unit:'percent',statusText:'Generando MP4'})",c);
 assert.equal(els['.progress-right'].textContent,'98%');assert.equal(els['.progress-left'].textContent,'Procesando archivo');
 vm.runInContext("updateProgress({dlId:'test',loaded:99,total:100,unit:'percent',statusText:'Elige dónde guardar'})",c);
 assert.equal(els['.progress-right'].textContent,'99%');
 vm.runInContext("updateProgress({dlId:'test',done:true,localPath:'test.mp4'})",c);assert.equal(els['.progress-right'].textContent,'100%');
});
