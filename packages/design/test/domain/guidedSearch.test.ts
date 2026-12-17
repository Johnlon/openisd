import {expect, it} from 'vitest';
import {createEngine} from '@openisd/design/engine';
import {runSweepJob, OpenISDPassiveRadiatorStandalone, OpenISDProject, ProjectBuilder} from '@openisd/design';
import {DesignSearch, defaultBrief, rankDesigns, shortlist} from '../../domain/guidedSearch.js';
import {whatIfSpec, prSpecSection, driverFrom, driverJson} from '../fixtures/domainBuilders.js';

const engine = createEngine();
const searcher = new DesignSearch(engine,async job=>runSweepJob(engine.simulation,job));
function source() {
  const p = new ProjectBuilder(driverFrom({brand:'Test', model:'Bass', section:'woofer',
    spec:whatIfSpec({Fs_hz:37,Vas_m3:0.03,Qes:0.4,Qms:7,Re_ohm:5.6})}),engine).sealed().volume_m3(.03).build();
  const s = p.driver.specs;
  s.Sd_m2.set(.0133);
  s.Xmax_m.set(.005);
  s.Pe_W.set(60);
  s.Znom_ohm.set(8);
  return p;
}
it('compares all enclosures without changing the source and opens the predicted curves', async () => {
  const p = source();
  const text = p.toOwprText();
  const pr = OpenISDPassiveRadiatorStandalone.fromConformingRecord(driverJson({brand:'Test',model:'PR',section:'passive-radiator',
    spec:prSpecSection({Fs_hz:1/(2*Math.PI*Math.sqrt(.09*.0009)), Sd_m2:.025, Cms_m_per_N:.0009,Mmd_kg:.09,Rms_Ns_per_m:1.5,Xmax_m:.015})}));
  if (Array.isArray(pr)) throw Error(pr.join());
  const brief = {...defaultBrief(),maxVolume:.04};
  const rows = await searcher.search(brief,{project:text},[pr]);
  expect(new Set(rows.map(r=>r.type))).toEqual(new Set(brief.types));
  expect(p.toOwprText()).toBe(text);
  for (const row of rows) {
    expect(row.volume).toBeLessThanOrEqual(.040000001);
    const copy = OpenISDProject.fromOwprText(row.project,engine);
    if (Array.isArray(copy)) throw Error(copy.join());
    const sweep = copy.sweep(brief.grid).values!;
    expect(copy.rolloffFreq(sweep,3)).toBeCloseTo(row.f3,5);
    expect(sweep.spl).toEqual(row.levels);
  }
  expect(rankDesigns(rows,'compact').length).toBe(rows.length);
});
it('rejects incompatible loads and flags missing travel limits',async()=>{
  const p = source();
  p.driver.specs.Xmax_m.clear();
  const input = {project:p.toOwprText()};
  expect(await searcher.search({...defaultBrief(),minLoad:16},input,[])).toEqual([]);
  const rows = await searcher.search(defaultBrief(),input,[]);
  expect(rows.length).toBeGreaterThan(0);
  expect(rows.every(r=>r.assessment.unknown.includes('Xmax'))).toBe(true);
});

it('matches an independently configured sealed box and keeps the same test power',async()=>{
  const p=source();
  const b=defaultBrief();
  b.types=['sealed'];
  b.watts=7;
  const rows=await searcher.search(b,{project:p.toOwprText()},[]);
  expect(rows.length).toBeGreaterThan(0);
  const manual=source();
  manual.powerDrive_W.set(7);
  manual.box.sealed.volume_m3.set(rows[0].volume);
  const sw=manual.sweep(b.grid).values!;
  expect(rows[0].levels).toEqual(sw.spl);
  expect(rows[0].cone).toBeCloseTo(Math.max(...sw.exc),6);
  expect(rows[0].impedance).toBeCloseTo(Math.min(...sw.zmag),6);
  expect(rows[0].f3).toBeCloseTo(manual.rolloffFreq(sw,3)!,6);
});

it('ranks a compact option and respects an enclosure restriction',async()=>{
  const b=defaultBrief();
  b.types=['sealed'];
  const rows=await searcher.search(b,{project:source().toOwprText()},[]);
  const comparable=rows.map(r=>({...r,assessment:{unknown:[],warnings:[]}}));
  expect(comparable.every(r=>r.type==='sealed')).toBe(true);
  expect(rankDesigns(comparable,'compact')[0].volume).toBe(Math.min(...rows.map(r=>r.volume)));
  expect(rankDesigns(comparable,'bass')[0].f3).toBe(Math.min(...rows.map(r=>r.f3)));
  expect(rankDesigns(comparable,'output')[0].usable).toBe(Math.max(...rows.map(r=>r.usable)));
});

it('uses spare air-speed margin to shorten long round ports and checks the resized curve',async()=>{
  const p=source();
  const b=defaultBrief();
  b.types=['vented'];
  b.maxVolume=.009;
  const rows=await searcher.search(b,{project:p.toOwprText()},[]);
  expect(rows.length).toBeGreaterThan(0);
  const smallestSeed=Math.sqrt(.0133*.12*4/Math.PI);
  expect(rows.some(row=>row.ports[0].diameter<smallestSeed && row.speed<=p.portVelocityLimit_m_per_s.value)).toBe(true);
  for (const row of rows) {
    const saved=OpenISDProject.fromOwprText(row.project,engine);
    if(Array.isArray(saved))throw Error(saved.join());
    expect(Math.max(...saved.sweep(b.grid).values!.pv)).toBeCloseTo(row.speed,5);
  }
});

it('filters by the catalogue size class, including rounded and estimated diameters',()=>{
  const base={dq:false,discontinued:false,Fs_hz:40,Sd_m2:.02,Xmax_m:.005,Znom_ohm:8,sizeFromSd_in:null};
  const index=[
    {...base,name:'rounded',nominalSize_cm:16.5},
    {...base,name:'exact',nominalSize_cm:16.51},
    {...base,name:'estimated',sizeFromSd_in:6.5},
    {...base,name:'larger',nominalSize_cm:20,sizeFromSd_in:6.5},
    {...base,name:'unknown'},
  ];
  const names=(min:number,max:number)=>shortlist(index,defaultBrief(),'',min,max).map(r=>r.name).sort();
  expect(names(16.51,16.51)).toEqual(['estimated','exact','rounded']);
  expect(names(20.32,25.4)).toEqual(['larger']);
  expect(names(0,0)).toHaveLength(5);
});

it('matches the finer guide sizes on both sides of eight inches',()=>{
  const sizes=[4.5,5.5,6,7,7.5,8,9,10,11,13,21];
  const index=sizes.map(size=>({
    dq:false,discontinued:false,Fs_hz:40,Sd_m2:.02,Xmax_m:.005,Znom_ohm:8,
    sizeFromSd_in:null,name:String(size),nominalSize_cm:Math.round(size*25.4)/10,
  }));
  for(const size of sizes){
    const cm=size*2.54;
    expect(shortlist(index,defaultBrief(),'',cm,cm).map(row=>row.name)).toEqual([String(size)]);
  }
});
