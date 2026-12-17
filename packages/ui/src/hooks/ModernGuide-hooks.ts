import {SizeClass} from '@openisd/design/filter';
import {computed, onUnmounted, ref, shallowRef} from 'vue';
import {defaultBrief, DesignSearch, shortlist, rankDesigns, type DesignCandidate, type OpenISDPassiveRadiatorStandalone, type SearchSource} from '@openisd/design';
import {NumberField as N, formatFixed} from '@openisd/design/fields';
import {TAB_META} from '@openisd/design/chart';
import {useApp} from '../logic/app.js';
import {searchSweeps} from '../logic/designSearchWorker.js';
import type {ModernSeries, ModernPriority} from './ModernCharts-hooks.js';

const applications = [
  {name:'Home cinema', target:25, objective:'bass'},
  {name:'Music subwoofer', target:35, objective:'balanced'},
  {name:'Car subwoofer', target:40, objective:'output'},
  {name:'Bookshelf speaker', target:60, objective:'compact'},
  {name:'Floor-standing speaker', target:45, objective:'balanced'},
  {name:'Other / custom', target:40, objective:'balanced'},
] as const;
const objectives = {balanced:'Balanced',bass:'Deep bass',output:'Maximum output',compact:'Compact box'};
const labels = {sealed:'Sealed',vented:'Ported','box-passive-radiator':'Passive radiator',bandpass4:'4th-order bandpass',bandpass6:'6th-order bandpass',abc:'Series-tuned bandpass'};
const reasons = {balanced:'Weighs low bass and output against size. Halving volume or reducing F3 by 29% is worth about 3 dB of output.',
  bass:'Lowest F3 first. Check the upper edge for bandpass designs.',output:'Loudest at the target frequency after allowing for the listed limits.',compact:'Smallest total net air volume first.'};

export function useModernGuide() {
  const {appState:state,presentation,bundledDrivers,bundledPassiveRadiators,engine} = useApp();
  const modal = ref<HTMLDialogElement>();
  const brief = ref(defaultBrief());
  const selected = ref('Other / custom');
  const phase = ref<'app'|'space'|'limits'|'search'|'results'>('app');
  const choosingCount=ref(false);
  const sizeInCentimetres=ref(false);
  const sizes=computed(()=>SizeClass.GUIDE_SIZES.map(size=>({
    cm:size.centimetres,
    label:sizeInCentimetres.value ? size.centimetreLabel : size.label,
  })));
  const fixed = ref(''), brand = ref(''), minSize = ref(0), maxSize = ref(0);
  const original=shallowRef<ModernSeries|null>(null);
  const family=ref<DesignCandidate['type']|''>('');
  const rows = shallowRef<DesignCandidate[]>([]);
  const picks = shallowRef<DesignCandidate[]>([]);
  const total = ref(0), done = ref(0), eligible = ref(0), failures = ref(0), show = ref(3);
  const error = ref(''), status = ref('');
  const target = computed(()=>brief.value.target+' '+N.PLOT_FMAX_HZ.unitLabel());
  const reason = computed(()=>reasons[brief.value.objective]);
  let generation = 0;
  let worker:ReturnType<typeof searchSweeps>|undefined;
  let timeout:ReturnType<typeof setTimeout>|undefined;
  let fixedId = '';
  let reference = '';
  function stop() {
    generation++;
    worker?.terminate();
    worker = undefined;
    clearTimeout(timeout);
  }
  onUnmounted(stop);
  function go(next:typeof phase.value) {
    stop();
    phase.value=next;
    error.value='';
    modal.value?.scrollTo(0,0);
  }
  // Dimensions in metres and volumes in cubic metres, as in the search brief.
  const exampleSpace=()=>({basis:'outside',width:.4,height:.3,depth:.3,wall:.02,reserve:.002,planned:.025});
  const space=ref(exampleSpace());
  const checking=ref(false), usingSpace=ref(false);
  let nextStep:'app'|'limits'='app';
  const inside=computed(()=>{
    const {basis,width,height,depth,wall}=space.value;
    return [width,height,depth].map(v=>v-(basis==='outside'?2*wall:0));
  });
  const capacity=computed(()=>inside.value.every(v=>v>0) ? inside.value.reduce((a,b)=>a*b,1) : 0);
  const available=computed(()=>capacity.value-space.value.reserve);
  const margin=computed(()=>available.value-space.value.planned);
  function startSpace(check:boolean) {
    begin();
    checking.value=check;
    nextStep='app';
    go('space');
  }
  function editSpace() {
    nextStep='limits';
    go('space');
  }
  function useSpace() {
    if (!(available.value>0 && available.value<=10)) return;
    usingSpace.value=true;
    brief.value.maxVolume=available.value;
    go(nextStep);
  }
  function removeSpace() {
    usingSpace.value=false;
    brief.value.maxVolume=null;
  }
  function begin(id='',name='') {
    prepare(id,name,'balanced',false);
  }
  function explore(priority:ModernPriority) {
    prepare('','',priority,true);
  }
  function prepare(id:string,name:string,priority:ModernPriority,compareCurrent:boolean) {
    space.value=exampleSpace();
    checking.value=false;
    if(usingSpace.value) removeSpace();
    choosingCount.value=!!id;
    fixedId=id;
    const current = compareCurrent ? state.focusedProject() : null;
    reference = current?.comparisonSnapshot().toOwprText() ?? '';
    fixed.value=current?.title() ?? name;
    if (!reference) {
      brief.value=defaultBrief();
      brand.value='';
      minSize.value=maxSize.value=0;
      selected.value='Other / custom';
    } else if (current) {
      brief.value.watts=current.powerDrive_W.value ?? 1;
      brief.value.count=current.nDrivers.value;
    }
    brief.value.objective=priority==='amp'||priority==='shape'?'balanced':priority;
    rows.value=[];
    picks.value=[];
    go(fixed.value?'limits':'app');
    modal.value?.showModal();
  }
  function application(option:typeof applications[number]) {
    selected.value=option.name;
    brief.value.target=option.target;
    brief.value.objective=option.objective;
    go('limits');
  }
  function rank() {
    const sorted=rankDesigns(rows.value,brief.value.objective);
    const unique=sorted.filter((row,i)=>sorted.findIndex(r=>r.type===row.type && r.driver===row.driver && r.volume===row.volume && r.f3===row.f3 && r.output===row.output)===i);
    const filtered=family.value ? unique.filter(row=>row.type===family.value) : unique;
    if (!fixed.value) {
      // Show the best enclosure for each driver before repeating that model.
      // Keep warnings and incomplete records behind better-qualified matches.
      const seen=new Set<string>();
      const first=new Set(filtered.filter(row=>{
        if (seen.has(row.driver)) return false;
        seen.add(row.driver);
        return true;
      }));
      return filtered.sort((a,b)=>Number(!!a.assessment.unknown.length)-Number(!!b.assessment.unknown.length)
        || Number(!!a.assessment.warnings.length)-Number(!!b.assessment.warnings.length)
        || Number(first.has(b))-Number(first.has(a)));
    }
    if (family.value) return filtered;
    // Offer different constructions without elevating flagged rows above clean options.
    const featured:DesignCandidate[]=[];
    for(const row of unique) {
      if (featured.length===3) break;
      if (row.assessment.unknown.length || row.assessment.warnings.length) break;
      if (!featured.some(r=>r.type===row.type)) featured.push(row);
    }
    return [...featured,...unique.filter(row=>!featured.includes(row))];
  }
  const ordered=computed(rank);
  const candidates=computed(()=>ordered.value.slice(0,show.value));
  function resetComparison() {
    show.value=3;
    picks.value=candidates.value;
  }
  function toggle(row:DesignCandidate) {
    picks.value=picks.value.includes(row)?picks.value.filter(r=>r!==row):[...picks.value.slice(-2),row];
  }
  const series=computed(()=>[...(original.value?[original.value]:[]),...picks.value.map((r,i)=>({
    name:r.driver+' · '+labels[r.type]+' · '+litres(r.volume),
    color:['#08796e','#b44913','#6351bd'][i], frequency:r.frequencies,values:r.levels,
  }))]);
  function finish() {
    go('results');
    resetComparison();
  }
  function fail(message:string) {go('limits');error.value=message;}
  async function search() {
    go('search');
    const key=generation;
    const b=structuredClone({...brief.value,types:[...brief.value.types],grid:{fmin:10,fmax:1000}});
    if (!b.types.length) return fail('Choose at least one enclosure type.');
    if (!fixed.value && maxSize.value && minSize.value>maxSize.value) return fail('Minimum diameter exceeds maximum diameter.');
    if (b.target<=10 || b.target>=1000 || !(b.watts>0)) return fail('Choose a frequency between 10 and 1000 Hz and a positive power.');
    total.value=done.value=failures.value=eligible.value=0;
    rows.value=[]; picks.value=[]; family.value=''; original.value=null;
    status.value='Reading driver data…';
    timeout=setTimeout(()=>{if(key===generation) fail('Search timed out. Try a specific driver or fewer enclosure types.');},120000);
    try {
      const sources:SearchSource[]=[];
      if (reference) sources.push({project:reference});
      else {
        const index=await bundledDrivers.index();
        if(key!==generation)return;
        const matching=fixedId?index.filter(r=>r.uuid===fixedId):shortlist(index,b,brand.value,minSize.value,maxSize.value);
        eligible.value=matching.length;
        const pool=matching.slice(0,10);
        for (let i=0;i<pool.length;i+=4) {
          if (key!==generation)return;
          const loaded=await Promise.allSettled(pool.slice(i,i+4).map(async r=>({
            driver:(await bundledDrivers.load(r.uuid)).toOwdrText(),suspect:r.dq,
          })));
          if (key!==generation)return;
          for (const item of loaded) {
            if(item.status==='fulfilled')sources.push(item.value);
            else failures.value++;
          }
        }
      }
      if (!sources.length) return fail(failures.value?'Driver data could not be loaded. Check your connection and try again.':'No matching drivers. Try a wider diameter range, a different load or remove the brand filter.');
      const radiators:OpenISDPassiveRadiatorStandalone[]=[];
      if (b.types.includes('box-passive-radiator')) {
        status.value='Checking passive radiators…';
        const parts=await bundledPassiveRadiators.index();
        if(key!==generation)return;
        const loaded=await Promise.allSettled(parts.filter(r=>!r.discontinued && r.Sd_m2).map(r=>bundledPassiveRadiators.load(r.uuid)));
        if(key!==generation)return;
        for (const r of loaded) {
          if (r.status==='fulfilled') radiators.push(r.value);
          else failures.value++;
        }
      }
      total.value=sources.length;
      status.value='Simulating enclosures…';
      worker=searchSweeps();
      const searcher=new DesignSearch(engine,worker.run);
      if(reference) {
        const curve=await searcher.reference(reference,b);
        if(key!==generation)return;
        original.value=curve;
      }
      for (const source of sources) {
        const trials=await searcher.search(b,source,radiators);
        if(key!==generation)return;
        done.value++;
        rows.value=[...rows.value,...trials];
      }
      finish();
    } catch(e) {if(key===generation)fail(e instanceof Error?e.message:String(e));}
  }
  function open(row:DesignCandidate) {
    const problem=state.openDesignCandidate(row.project);
    if(problem){error.value=problem;return false;}
    presentation.sweepRange={min:10,max:1000};
    modal.value?.close();
    return true;
  }
  const number=(v:number)=>String(Number(formatFixed(v,1)));
  const litres=(v:number)=>number(N.BOX_VB_L.toDisplay(v))+' '+N.BOX_VB_L.unitLabel();
  const volumeText=(v:number)=>formatFixed(N.BOX_VB_L.toDisplay(Math.abs(v)),2)+' '+N.BOX_VB_L.unitLabel();
  return {sizeInCentimetres,sizes,choosingCount,space,inside,checking,usingSpace,capacity,available,margin,volumeText,startSpace,editSpace,useSpace,removeSpace,
    family,original,finish,modal,applications,objectives,labels,brief,selected,phase,fixed,brand,minSize,maxSize,rows,picks,total,done,eligible,failures,show,
    error,status,target,reason,stop,go,begin,explore,application,resetComparison,toggle,series,ordered,candidates,search,open,number,litres,f3Text:(v:number)=>formatFixed(v,1),
    hz:N.PLOT_FMAX_HZ.unitLabel(),level:TAB_META.SPL.unit,mm:TAB_META.Excursion.unit,speed:TAB_META.FrontPort.unit,
    ohm:N.ZNOM_OHM.unitLabel(),watts:N.SIGNAL_PIN_W.unitLabel(),length:N.VENT_L_CM,mass:N.PR_MADD_G};
}
