#!/usr/bin/env node
import {readFileSync,readdirSync,writeFileSync,existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve,join,dirname,isAbsolute} from 'node:path';
import {spawnSync} from 'node:child_process';
import {compileTemplate,validateTemplate,validateGraph,exportJSONLD,exportDOT} from '../lib/engine.mjs';
import {validateMentionAnchors} from '../lib/mention-anchors.mjs';
import {createMentionView} from '../lib/mentions.mjs';
import {validateEvidence} from '../lib/evidence.mjs';
import {planTopology} from '../lib/topology.mjs';
import {recommendTopology} from '../lib/recommend.mjs';
import {initializeTopology,conductInterview} from '../lib/initialize.mjs';
const ROOT=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const load=path=>JSON.parse(readFileSync(path,'utf8'));
function registry(){
  const r={core:load(join(ROOT,'core/ontology.json'))};
  for(const name of readdirSync(join(ROOT,'templates'))){
    const path=join(ROOT,'templates',name,'ontology.json');
    if(existsSync(path))r[name]=load(path);
  }
  return r;
}
function usage(){
  console.log(`oes templates
 oes init-topology <needs.json> <inventory.json> [--answers <file> | --agent <absolute-program>] [--source-root <path>] [-o <new-file>] [--json]
 oes recommend-topology <needs.json> <inventory.json> [--json]
 oes plan-topology <brief.json> [--json]
 oes mention-view <graph.json> <query.json> --source-root <path> [--json]
 oes check-all [--warnings-as-errors] [--require-hash] [--json]
 oes check-template <id> [--json]
 oes compile-template <id> -o <path>
 oes check-graph <graph.json> [--template <id>] [--with-evidence] [--source-root <path>]
 oes check-evidence <graph.json> [--source-root <path>] [--require-hash]
 oes export-jsonld <graph.json> -o <path> [--with-evidence] [--source-root <path>]
 oes export-dot <graph.json> -o <path> [--with-evidence] [--source-root <path>]
Validation commands accept --warnings-as-errors and --json. Evidence checks never fetch remote sources.`);
}
const VALUE_FLAGS=new Set(['-o','--output','--template','--source-root','--answers','--agent']);
const BOOL_FLAGS=new Set(['--warnings-as-errors','--json','--with-evidence','--require-hash']);
function parse(args){
  const options={},positionals=[];
  for(let i=0;i<args.length;i++){
    const arg=args[i];
    if(VALUE_FLAGS.has(arg)){
      if(!args[i+1]||args[i+1].startsWith('-'))throw Error(`Missing value for ${arg}`);
      options[arg]=args[++i];
    }else if(BOOL_FLAGS.has(arg))options[arg]=true;
    else if(arg.startsWith('-'))throw Error(`Unknown option ${arg}`);
    else positionals.push(arg);
  }
  return {options,positionals};
}
function printPlan({decision,views,revisitWhen}){
  console.log(decision);
  for(const view of views){
    console.log(`\n${view.id} (${view.owner}) · ${view.question}`);
    if(view.status==='deferred'){
      console.log(`  Deferred — ${view.gap}`);
      continue;
    }
    console.log(`  ${view.topology} · ${view.domains.join(' / ')} · ${view.template}@${view.templateVersion}`);
    console.log(`  ${view.root}`+view.steps.map(s=>` —${s.relation}→ ${s.to}`).join(''));
    const many=view.steps.filter(s=>s.fanOut).map(s=>s.relation);
    if(many.length)console.log('  Check for repeated rows after '+many.join(', '));
    console.log(`  ${view.grain}. ${view.rule}`);
  }
  console.log('\n'+revisitWhen);
}
function printRecommendation({decision,profiles,references,views}){
  if(decision)console.log(decision);
  for(const view of views){
    console.log(`\n${view.id} · ${view.status} · ${view.question}`);
    if(view.topology){
      console.log(`  ${view.topology} · ${view.domains.join(' / ')} · ${view.sources.join(', ')}`);
      for(const route of view.routes){
        console.log(`  ${route.term} (${route.use}) from ${route.source}.${route.column}`);
        for(const step of route.steps){
          const [child,parent]=step.direction==='children'?[step.to,step.from]:[step.from,step.to];
          const ref=references[step.reference];
          console.log(`    ${step.from} → ${step.to} via ${child}(${step.columns.join(', ')}) · ${ref.matched} rows match ${ref.matchedParents}/${profiles[parent].rowCount} parent keys`);
        }
      }
      for(const rule of view.safeguards)console.log('  '+rule);
    }
    for(const option of view.alternatives??[])console.log(`  ${option.sources.join(', ')} · ${option.reason??'Compare sources'}`);
    for(const issue of view.rejected??[])console.log(`  ${issue.term??issue.step?.to??issue.root} · ${issue.reason}`);
    for(const lead of view.leads??[])console.log(`  Review only · ${lead.from} and ${lead.to} share ${lead.matchedParents} keys`);
    for(const question of view.questions??[])console.log('  '+question);
  }
}
function printInitialization({status,interview,recommendation,resilience}){
  console.log(`Deep initialization · ${status} · ${interview.checkedCitations} citations checked`);
  for(const q of interview.questions){
    const answer=interview.answers.find(a=>a.id===q.id);
    console.log(`  ${q.id} · ${answer?.status??'pending'} · ${q.question}`);
    if(answer)console.log('    '+(answer.reason??JSON.stringify(answer.value)));
  }
  printRecommendation(recommendation);
  for(const {unavailable,views} of resilience.scenarios){
    for(const view of views)console.log(`Without ${unavailable} · ${view.id} · ${view.sources?.join(', ')??view.status}`);
  }
  if(resilience.skipped.length)console.log('Outage scenarios skipped for '+resilience.skipped.join(', '));
}
function runAgent(program,sourceRoot,request){
  // Only an explicit CLI argument can select a program. No shell, document
  // commands, sample records or raw stderr are forwarded to the report.
  const child=spawnSync(program,[],{cwd:sourceRoot,input:JSON.stringify(request),encoding:'utf8',
    timeout:60000,killSignal:'SIGKILL',maxBuffer:1024*1024,shell:false});
  if(child.error||child.status!==0)throw Error('Respondent failed, exceeded the output limit or timed out');
  try{return JSON.parse(child.stdout);}
  catch{throw Error('Respondent returned invalid JSON');}
}
function checkedGraph(graph,schema){
  const diagnostics=validateGraph(graph,schema);
  if(schema.constraints.some(c=>c.id==='mentions:anchor')&&!diagnostics.some(d=>d.severity==='error')){
    diagnostics.push(...validateMentionAnchors(graph));
  }
  return diagnostics;
}
function mentionView(graph,query,schema,sourceRoot){
  const diagnostics=checkedGraph(graph,schema);
  const {checked,skipped,diagnostics:citations}=validateEvidence(graph,{sourceRoot,requireHash:true});
  diagnostics.push(...citations);
  const evidence={checked,skipped};
  if(diagnostics.length)return {diagnostics,evidence};
  return {...createMentionView()(graph,query),evidence};
}
function emit(command,diagnostics,options,{evidence,plan,recommendation,initialization,view}={}){
  const passed=!diagnostics.some(d=>d.severity==='error'||(options['--warnings-as-errors']&&d.severity==='warning'));
  const report={command,passed,diagnostics,evidence,plan,recommendation,initialization,view};
  if(options['--json'])console.log(JSON.stringify(report,null,2));
  else{
    for(const d of diagnostics)console.log(`${d.severity.toUpperCase()} ${d.code} ${d.path}: ${d.message}`);
    if(evidence)console.log(`Evidence: ${evidence.checked} checked, ${evidence.skipped} skipped`);
    if(view){
      for(const {target,occurrences} of view.backlinks)console.log(target+' ← '+occurrences.map(m=>m.evidenceId+'['+m.begin+','+m.end+')').join(', '));
      for(const link of view.neighborhood)console.log('Hop '+link.hop+' · '+link.from+' → '+link.type+' → '+link.to);
      console.log('Pending: '+view.pending.length+' · reviewed: '+view.decisions.length+' · unlinked spans: '+view.suggestions.length+' (use --json for alternatives and citations)');
    }
    if(plan)printPlan(plan);
    if(recommendation)printRecommendation(recommendation);
    if(initialization)printInitialization(initialization);
    console.log(passed?'OK':'FAILED');
  }
  return passed?0:1;
}
function run(){
  const args=process.argv.slice(2);
  if(!args.length||['help','-h','--help'].includes(args[0])){usage();return 0;}
  const cmd=args.shift(),{options:o,positionals:p}=parse(args),r=registry();
  const output=o['-o']||o['--output'];
  if(cmd!=='init-topology'&&(o['--agent']||o['--answers']))throw Error('Interview options require init-topology');
  if(cmd==='init-topology'){
    if(p.length!==2||o['--template']||o['--with-evidence']||o['--require-hash'])throw Error('Expected a needs file, an inventory file and initialization options');
    const agent=o['--agent'],file=o['--answers'];
    if(agent&&file)throw Error('Choose an agent or a saved response');
    if(agent&&!isAbsolute(agent))throw Error('Specify an absolute path to a trusted respondent program');
    if((agent||file)&&!o['--source-root'])throw Error('Provide --source-root for respondent evidence');
    if(output&&existsSync(output))throw Error('Choose a new output path to preserve the existing baseline');
    const needs=load(p[0]),inventory=load(p[1]),sourceRoot=resolve(o['--source-root']||process.cwd());
    const {diagnostics,initialization}=agent
      ?conductInterview(needs,inventory,request=>runAgent(agent,sourceRoot,request),sourceRoot)
      :initializeTopology(needs,inventory,{answers:file?load(file):undefined,sourceRoot});
    if(initialization&&output)writeFileSync(output,JSON.stringify(initialization,null,2)+'\n',{flag:'wx',mode:0o600});
    return emit(cmd,diagnostics,o,{initialization});
  }
  if(cmd==='templates'){console.log(Object.keys(r).filter(x=>x!=='core').sort().join('\n'));return 0;}
  if(cmd==='plan-topology'||cmd==='recommend-topology'){
    if(Object.keys(o).some(flag=>!['--json','--warnings-as-errors'].includes(flag)))throw Error(cmd+' accepts only --json and --warnings-as-errors');
    if(cmd==='recommend-topology'){
      if(p.length!==2)throw Error('Expected a needs file and an inventory file');
      const {diagnostics,recommendation}=recommendTopology(load(p[0]),load(p[1]));
      return emit(cmd,diagnostics,o,{recommendation});
    }
    if(p.length!==1)throw Error('Expected one topology brief path');
    const {diagnostics,plan}=planTopology(load(p[0]),r);
    return emit(cmd,diagnostics,o,{plan});
  }
  if(cmd==='mention-view'){
    if(p.length!==2||!o['--source-root']||Object.keys(o).some(k=>!['--source-root','--json','--require-hash','--warnings-as-errors'].includes(k))){
      throw Error('Expected a graph, a query and --source-root for mention-view');
    }
    const graph=load(p[0]);
    const schema=compileTemplate(graph.template,r);
    if(!schema.constraints.some(c=>c.id==='mentions:anchor'))throw Error('Expected a mentions graph');
    const result=mentionView(graph,load(p[1]),schema,resolve(o['--source-root']));
    return emit(cmd,result.diagnostics,{...o,'--warnings-as-errors':true},result);
  }
  if(cmd==='check-all'){
    if(p.length)throw Error('check-all takes no positional arguments');
    const diagnostics=[],evidence={checked:0,skipped:0};
    for(const id of Object.keys(r))diagnostics.push(...validateTemplate(compileTemplate(id,r)));
    const files=readdirSync(join(ROOT,'examples'));
    for(const file of files.filter(x=>x.endsWith('.start.json'))){
      const example=ext=>load(join(ROOT,'examples',file.replace(/\.start\.json$/,ext)));
      const result=initializeTopology(example('.start.json'),example('.inventory.json'),{answers:example('.answers.json'),sourceRoot:ROOT});
      for(const d of result.diagnostics)diagnostics.push({...d,path:`${file}:${d.path}`});
    }
    for(const file of files.filter(x=>x.endsWith('.needs.json'))){
      const inventory=file.replace(/\.needs\.json$/,'.inventory.json');
      const result=recommendTopology(load(join(ROOT,'examples',file)),load(join(ROOT,'examples',inventory)));
      for(const d of result.diagnostics)diagnostics.push({...d,path:`${file} / ${inventory}:${d.path}`});
    }
    for(const file of files.filter(x=>x.endsWith('.topology.json'))){
      const result=planTopology(load(join(ROOT,'examples',file)),r);
      for(const d of result.diagnostics)diagnostics.push({...d,path:`${file}:${d.path}`});
    }
    for(const file of files.filter(x=>x.endsWith('.graph.json'))){
      const graph=load(join(ROOT,'examples',file)),schema=compileTemplate(graph.template,r);
      if(graph.template==='mentions'){
        const result=mentionView(graph,load(join(ROOT,'examples',file.replace(/\.graph\.json$/,'.query.json'))),schema,ROOT);
        for(const d of result.diagnostics)diagnostics.push({...d,path:`${file}:${d.path}`});
        evidence.checked+=result.evidence.checked;evidence.skipped+=result.evidence.skipped;
        continue;
      }
      const report=validateEvidence(graph,{sourceRoot:ROOT,requireHash:!!o['--require-hash']});
      for(const d of [...checkedGraph(graph,schema),...report.diagnostics])diagnostics.push({...d,path:`${file}:${d.path}`});
      evidence.checked+=report.checked;evidence.skipped+=report.skipped;
    }
    return emit(cmd,diagnostics,o,{evidence});
  }
  if(['check-template','compile-template'].includes(cmd)){
    if(p.length!==1)throw Error('Expected one template ID');
    const schema=compileTemplate(p[0],r),issues=validateTemplate(schema);
    if(cmd==='compile-template'&&!output)throw Error('Missing -o <path>');
    const code=emit(cmd,issues,o);
    if(!code&&cmd==='compile-template')writeFileSync(output,JSON.stringify(schema,null,2)+'\n');
    return code;
  }
  if(!['check-graph','check-evidence','export-jsonld','export-dot'].includes(cmd))throw Error(`Unknown command ${cmd}`);
  if(p.length!==1)throw Error('Expected one graph path');
  const withEvidence=cmd==='check-evidence'||!!o['--with-evidence'];
  if(!withEvidence&&(o['--require-hash']||o['--source-root']))throw Error('Use --with-evidence to enable source checking');
  if(cmd.startsWith('export-')&&!output)throw Error('Missing -o <path>');
  const graph=load(p[0]),schema=compileTemplate(o['--template']||graph.template,r);
  const diagnostics=checkedGraph(graph,schema);let evidence;
  if(withEvidence){
    const result=validateEvidence(graph,{sourceRoot:resolve(o['--source-root']||process.cwd()),requireHash:!!o['--require-hash']});
    diagnostics.push(...result.diagnostics);evidence={checked:result.checked,skipped:result.skipped};
  }
  const code=emit(cmd,diagnostics,o,{evidence});
  if(!code&&cmd.startsWith('export-')){
    const data=cmd==='export-dot'?exportDOT(graph):JSON.stringify(exportJSONLD(graph),null,2)+'\n';
    writeFileSync(output,data);
  }
  return code;
}
try{process.exitCode=run();}
catch(error){
  const message=error.message||'Unknown command error';
  if(process.argv.includes('--json'))console.log(JSON.stringify({command:process.argv[2]||'',passed:false,diagnostics:[{severity:'error',code:'command-error',path:'$',message}]},null,2));
  else console.error('ERROR:',message);
  process.exitCode=2;
}
