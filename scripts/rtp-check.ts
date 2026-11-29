import { slotsRtp, crashPoint, minesMult, spinRoulette, ROULETTE_PICKS, minePositions } from "../lib/games";
import { rng, newSeed } from "../lib/fair";
console.log("slots RTP", slotsRtp().toFixed(4));
// crash RTP по симуляции: игрок с автовыводом x2
let N=400000, pay=0; const s=newSeed();
for(let i=0;i<N;i++){const r=rng(s,"c",i); const cp=crashPoint(r.next()); if(cp>2) pay+=2;}
console.log("crash auto x2 RTP", (pay/N).toFixed(4));
pay=0; for(let i=0;i<N;i++){const r=rng(s,"c",i); const cp=crashPoint(r.next()); if(cp>5) pay+=5;} console.log("crash auto x5 RTP",(pay/N).toFixed(4));
// mines: открыть 3 клетки при 3 минах
let w=0; for(let i=0;i<N;i++){const r=rng(s,"m",i); const m=new Set(minePositions(r,3)); let ok=true; for(const c of [0,1,2]) if(m.has(c)) ok=false; if(ok) w+=minesMult(3,3);} console.log("mines k=3 n=3 RTP",(w/N).toFixed(4), "mult",minesMult(3,3));
// roulette
let rw=0; for(let i=0;i<N;i++){const n=spinRoulette(rng(s,"r",i)); if(ROULETTE_PICKS.red.hit(n)) rw+=2;} console.log("roulette red RTP",(rw/N).toFixed(4));
// determinism
console.log(rng("a","b",1).next()===rng("a","b",1).next());
