import {SizeClass} from '../filter/sizeClass.js';
import type {SweepJob} from './project/projectSweep.js';
import type {BoxType, Engine, SweepSolveResult} from '../engine/index.js';
import {OpenISDProject} from './project/openISDProject.js';
import {OpenISDDriver} from './driver/openISDDriver.js';
import type {OpenISDPassiveRadiatorStandalone as Radiator} from './passiveRadiator/openISDPassiveRadiatorStandalone.js';
import {ProjectBuilder} from './openisdTransforms.js';

export type Objective = 'balanced' | 'bass' | 'compact' | 'output';
export interface DesignBrief {
  objective: Objective;
  target: number;
  types: BoxType[];
  maxVolume: number | null;
  minLoad: number | null;
  watts: number;
  count: number;
  grid: {fmin:number; fmax:number};
}
export function defaultBrief(): DesignBrief {
  return {objective:'balanced',target:40,types:['sealed','vented','box-passive-radiator','bandpass4','bandpass6','abc'],
    maxVolume:null,minLoad:null,watts:1,count:1,grid:{fmin:10,fmax:1000}};
}
export type SearchSource = {project:string} | {driver:string; suspect:boolean};
export interface DesignAssessment {unknown:string[]; warnings:string[]}
export interface DesignCandidate {
  type:BoxType; driver:string; volume:number; front:number; f3:number; upper:number|null;
  output:number; usable:number; cone:number; speed:number; impedance:number;
  ports:{name:string; diameter:number; length:number; tuning:number|null}[];
  radiator?:{model:string; count:number; mass:number; tuning:number; travel:number};
  assessment:DesignAssessment; project:string; frequencies:number[]; levels:number[];
}
function evaluate(p:OpenISDProject, b:DesignBrief, suspect:boolean, response:SweepSolveResult): DesignCandidate | null {
  const box = p.box, type = box.boxType.value;
  const front = box.frontVolumeOf(type)?.value ?? 0;
  const volume = (box.volumeOf(type).value ?? 0) + front;
  if (!(volume > front) || (b.maxVolume != null && volume > b.maxVolume + 1e-10)) return null;
  const ports = box.ventPortsOf(type).map(({vent,name,tuning_goal_hz})=>({
    name, diameter:vent.diameter_m.value ?? 0, length:vent.length_m.value ?? 0, tuning:tuning_goal_hz?.value ?? null,
  }));
  if (ports.some(port=>!(port.length>0 && port.diameter>0))) return null;

  const sw = response.values;
  if (!sw || !sw.spl.every(Number.isFinite)) return null;
  const f3 = p.rolloffFreq(sw,3);
  if (!f3 || !Number.isFinite(f3)) return null;
  const impedance = Math.min(...sw.zmag);
  if (!Number.isFinite(impedance) || (b.minLoad != null && impedance < b.minLoad)) return null;
  const spec = p.driver.specs;
  const cone = Math.max(...sw.exc);
  const speed = ports.length ? Math.max(0,...sw.pv,...(sw.pvRear ?? []),...(sw.pvIntra ?? [])) : 0;
  const i = sw.fs.findIndex(f=>f>=b.target);
  if (i<1 || !Number.isFinite(cone+speed)) return null;
  const output = sw.spl[i-1]+(sw.spl[i]-sw.spl[i-1])*(b.target-sw.fs[i-1])/(sw.fs[i]-sw.fs[i-1]);
  const warnings:string[] = [], unknown:string[] = [];
  if (ports.some(port=>port.length>Math.cbrt(volume))) warnings.push('Port longer than an equal-volume cube side. Check fit.');
  let ratio = 1;
  function limit(name:string, used:number, max:number|null) {
    if (!max || max<=0) unknown.push(name);
    else if (used>max) {
      warnings.push(name+' exceeded');
      ratio = Math.min(ratio,max/used);
    }
  }
  const xmax = spec.excursionLimit('Xmax').value;
  limit('Xmax',cone,xmax===null?null:xmax*1000);
  const pe = spec.Pe_W.value;
  limit('Rated power',Math.sqrt(b.watts),pe===null?null:Math.sqrt(pe*p.nDrivers.value));
  if (ports.length) limit('Port speed',speed,p.portVelocityLimit_m_per_s.value);
  if (suspect) unknown.push('Check driver data');
  if (response.issues.some(issue=>issue.kind==='approximate-charts')) unknown.push('Approximate curve');
  let radiator:DesignCandidate['radiator'];
  if (type==='box-passive-radiator') {
    const pr = box.passiveRadiator;
    const mass = pr.addedMass_kg.value, tuning = pr.systemTuning_hz.value;
    if (mass==null || mass<0 || !tuning || !Number.isFinite(mass+tuning)) return null;
    const travel = Math.max(...sw.excPR);
    if (!Number.isFinite(travel)) return null;
    const max = p.passiveRadiatorOneWayXmax_m;
    limit('Radiator travel',travel,max===null?null:max*1000);
    radiator = {model:pr.radiator.model.value,count:pr.count.value,mass,tuning,travel};
  }
  const edge = p.passbandRef(sw.spl)-3;
  let last = sw.fs.length-1;
  while (last>0 && sw.spl[last]<edge) last--;
  const upper = front && last<sw.fs.length-1 ? sw.fs[last] : null;
  if (front && (!upper || upper<=f3)) return null;
  if (upper && upper < f3*2) warnings.push('Narrow passband under one octave');
  if (b.target<f3 || (upper && b.target>upper)) warnings.push('Target outside −3 dB band');
  const driver = [p.driver.brand.value,p.driver.model.value].filter(Boolean).join(' ');
  const title={sealed:'Sealed',vented:'Ported','box-passive-radiator':'Passive radiator',bandpass4:'4th order',bandpass6:'6th order',abc:'Series tuned'};
  p.name.set(driver+' · '+title[type]+' · '+Number((volume*1000).toFixed(1))+' L');
  p.save();
  return {driver, type, volume, front, f3, upper, output, usable:output+20*Math.log10(ratio),cone,speed,impedance,
    ports,radiator,assessment:{warnings,unknown},project:p.toOwprText(),frequencies:sw.fs,levels:sw.spl};
}

// Each trial owns its project. Only the selected record ever reaches the app's project list.
export class DesignSearch {
  constructor(private readonly engine:Engine, private readonly sweep:(job:SweepJob)=>Promise<SweepSolveResult>) {}

  private read(source:SearchSource) {
    if ('project' in source) {
      const p = OpenISDProject.fromOwprText(source.project,this.engine);
      if (Array.isArray(p)) throw Error(p.join());
      return p;
    }
    const driver = OpenISDDriver.fromOwdrText(source.driver,this.engine);
    if (Array.isArray(driver)) throw Error(driver.join());
    return new ProjectBuilder(driver,this.engine).sealed().build();
  }

  async reference(text:string,b:DesignBrief) {
    const p=this.read({project:text});
    p.powerDrive_W.set(b.watts);
    const plan=p.sweepPlan(b.grid);
    if (plan.kind==='blocked') return null;
    const sw=(await this.sweep(plan.job)).values;
    return sw ? {name:'Current box at test power',frequency:sw.fs,values:sw.spl,color:'#4d5963'} : null;
  }

  async search(b:DesignBrief,source:SearchSource,radiators:Radiator[]):Promise<DesignCandidate[]> {
    const base = this.read(source);
    const known = 'project' in source;
    if (!known) base.nDrivers.set(b.count);
    const spec = base.driver.specs;
    const fs = spec.Fs_hz.value, vas = spec.Vas_m3.value, area = spec.Sd_m2.value;
    if (!fs || !vas || !area || !(b.watts>0)) return [];
    const count = base.nDrivers.value;
    const sd = area*count;
    const suspect = ('suspect' in source && source.suspect) || base.problems().some(issue=>
      issue.severity!=='note' && issue.destinations.some(d=>d.area==='driver'));
    const capacity = vas*(base.loading.value==='isobaric'?count/2:count);
    const nominal = spec.Znom_ohm.value;
    if (b.minLoad && nominal && (base.driverWiring.value==='series'?nominal*count:nominal/count)<b.minLoad) return [];
    base.powerDrive_W.set(b.watts);
    if (base.powerDrive_W.value!==b.watts) return [];
    const trials:DesignCandidate[] = [];
    const closest = radiators.filter(r=>r.spec.Sd_m2.value).sort((a,c)=>
      Math.abs(Math.log((a.spec.Sd_m2.value ?? 0)/sd))-Math.abs(Math.log((c.spec.Sd_m2.value ?? 0)/sd))).slice(0,3);
    const volumes = [0.65,1,1.5];
    for (const type of b.types) {
      const pr = type==='box-passive-radiator';
      const attempts = pr ? closest.length*3 : volumes.length;
      for (let index=0;index<attempts;index++) {
        const k=index%3;
        const p=base.comparisonSnapshot();
        const box=p.box;
        box.boxType.set(type);
        if (type==='sealed') box.sealed.q_tc.set([.85,.707,.6][k]);
        if (type==='vented') box.resetVentedAlignment(k===0?'bb4':k===1?'qb3':'ebs3');
        const preset = type==='sealed' || type==='vented';
        const start = preset ? box.volumeOf(type).value : null;
        const proposed = start && start>0 && isFinite(start) ? start : capacity*volumes[k];
        const volume = Math.min(proposed,b.maxVolume??Infinity);
        const split = box.frontVolumeOf(type);
        const front = split ? volume*[.32,.4,.48][k] : 0;
        box.volumeOf(type).set(volume-front);
        split?.set(front);
        if (pr) {
          const rad=box.passiveRadiator;
          rad.configurePR(closest[Math.floor(index/3)]);
          rad.count.set(k===0?1:2);
          rad.tuning_goal_hz.set(fs*[1.05,.9,.75][k]);
        }
        const ports = box.ventPortsOf(type);
        for (const {name,vent,tuning_goal_hz} of ports) {
          vent.shape.set('round');
          vent.count.set(1);
          vent.diameter_m.set(Math.sqrt(sd*[.12,.2,.3][k]*4/Math.PI));
          if (type==='vented') {
            const goal=box.vented.tuning_goal_hz;
            if (!goal.value || !Number.isFinite(goal.value)) goal.set(fs);
          } else if (tuning_goal_hz) {
            tuning_goal_hz.set(fs*(name==='Rear'?[.8,.95,1][k]:[1.35,1.6,1.9][k]));
          }
        }
        const plan=p.sweepPlan(b.grid);
        if (plan.kind==='blocked') continue;
        const response=await this.sweep(plan.job);
        const row=evaluate(p,b,suspect,response);
        if (!row || !response.values) continue;
        // Area scales approximately with flow at fixed speed. Use this only to propose
        // a diameter, then recompute the acoustics, including coupled chambers.
        const sw=response.values;
        const limit=p.portVelocityLimit_m_per_s.value;
        let resized=false;
        for (const {name,vent,tuning_goal_hz} of ports) {
          const diameter=vent.diameter_m.value, length=vent.length_m.value;
          if (!diameter || !length || !tuning_goal_hz?.value || !(limit>0)) continue;
          const peak=Math.max(...(name==='Rear'?sw.pvRear ?? []:sw.pv));
          if (!(peak>0)) continue;
          const long=length>Math.cbrt(volume);
          if (peak<=limit && (!long || peak>=limit*.85)) continue;
          const proposedDiameter=Math.max(.015,diameter*Math.sqrt(peak/(limit*.9)));
          if (proposedDiameter>Math.sqrt(sd*4/Math.PI) || (long && proposedDiameter>=diameter)) continue;
          const tuning=tuning_goal_hz.value;
          vent.diameter_m.set(proposedDiameter);
          tuning_goal_hz.set(tuning);
          resized=true;
        }
        if (resized) {
          const next=p.sweepPlan(b.grid);
          if (next.kind==='ready') {
            const revised=evaluate(p,b,suspect,await this.sweep(next.job));
            if (revised && revised.speed<=limit && revised.assessment.unknown.length<=row.assessment.unknown.length
              && revised.assessment.warnings.length<=row.assessment.warnings.length) {
              trials.push(revised);
              continue;
            }
          }
        }
        trials.push(row);
      }
    }
    return trials;
  }
}

interface SearchEntry {
  name:string; dq:boolean; discontinued:boolean; nominalSize_cm?:number; sizeFromSd_in:number|null;
  Fs_hz:number|null; Sd_m2:number|null; Xmax_m:number|null; Znom_ohm:number|null;
}

// Index-only screening avoids loading the full catalogue on a phone.
export function shortlist<T extends SearchEntry>(index:readonly T[],b:DesignBrief,brand:string,minSize:number,maxSize:number) {
  const sizeOf=(r:T)=>r.nominalSize_cm ?? (r.sizeFromSd_in ?? 0)*2.54;
  const matching=index.filter(r=>{
    // Match the guide steps, retaining catalogue estimates for unmarked drivers. Manufacturers
    // often round their metric size, for example 16.5 cm for a 6.5 inch frame.
    const size = minSize || maxSize
      ? SizeClass.ofNominal(r.nominalSize_cm ?? null,SizeClass.GUIDE_SIZES)?.centimetres ?? sizeOf(r)
      : 0;
    return !r.discontinued && r.name.toLowerCase().includes(brand.trim().toLowerCase())
      && (!minSize || size>=minSize) && (!maxSize || (size>0 && size<=maxSize))
      && r.Fs_hz && r.Sd_m2;
  });
  function distance(r:T) {
    const hz=r.Fs_hz ?? Infinity;
    const ideal=b.objective==='compact'?13:b.objective==='output'?38:b.target>=50?16:25;
    return Math.abs(Math.log(hz/b.target))+Math.abs(Math.log((sizeOf(r)||ideal)/ideal))
      +(r.dq?2:0)+(r.Xmax_m?0:1)+(r.Znom_ohm?0:1)
      +(b.minLoad && r.Znom_ohm && r.Znom_ohm<b.minLoad*b.count?5:0);
  }
  return matching.sort((a,c)=>distance(a)-distance(c)||a.name.localeCompare(c.name));
}

export function rankDesigns(rows:DesignCandidate[],objective:Objective):DesignCandidate[] {
  function score(row:DesignCandidate) {
    switch(objective) {
      case 'compact': return row.volume;
      case 'bass': return row.f3;
      case 'output': return -row.usable;
      case 'balanced': return 10*Math.log10(row.volume)+20*Math.log10(row.f3)-row.usable;
    }
  }
  return [...rows].sort((a,b)=>Number(!!a.assessment.unknown.length)-Number(!!b.assessment.unknown.length)
    || Number(!!a.assessment.warnings.length)-Number(!!b.assessment.warnings.length)
    || score(a)-score(b) || b.usable-a.usable || a.driver.localeCompare(b.driver));
}
