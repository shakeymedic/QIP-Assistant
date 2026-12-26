import {visit,start,finish,clean} from './local.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {lastToast,visibleView,appState,serverCopy} from '../e2e/harness.mjs';
import {setTimeout as delay} from 'node:timers/promises';

const views='dashboard full checklist charter team stakeholders tools surveys data pdsa results gantt action-plan green supervisor publish intro learn aireview'.split(' ');
const handler = fn => '[onclick^="window.'+fn+'("]';
const view = (p,id)=>p.locator('#view-'+id).waitFor({state:'visible'});
async function dismiss(p) {
  for(const button of await p.locator('#toast-container .toast-close').all().then(a=>a.reverse())) {
    await button.click({timeout:650}).catch(()=>{});
  }
  await p.locator('#toast-container > div').first().waitFor({state:'hidden',timeout:12000});
}
const centre = (p,s)=>p.locator(s).first().evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));
async function download(p,fn) {
  const [d]=await Promise.all([p.waitForEvent('download',{timeout:30000}),p.locator(handler(fn)).first().click()]);
  const bytes=await readFile(await d.path());
  await d.delete();
  return bytes;
}
async function tour({p,click,visible,nav,menu,step,shot,demo}) {
  await demo();
  step('worked example');
  for (const id of views) {
    await nav(id);
    const report=await p.locator('#view-'+id).evaluate(v=>({
      populated:v.innerText.trim().length>20,
      overflow:document.querySelector('#content-area').scrollWidth-document.querySelector('#content-area').clientWidth
    }));
    step(id,report);
    if(report.overflow>5) await shot('wide-'+id);
    if(id==='tools') {
      for(const tool of ['fishbone','process','fivewhys','driver']) {
        await click('#view-tools [data-mode="'+tool+'"]');
        await visible('#diagram-canvas');
        step('diagram '+tool);
      }
    }
    if(id==='publish') {
      for(const mode of ['report','abstract']) {
        await click('#btn-mode-'+mode);
        step('publication '+mode,(await p.innerText('#publish-content')).length>20);
      }
    }
  }
  await nav('team');
  await p.goBack();
  await view(p,'aireview');
  step('Back to AI review');
  await menu();
  await click('#app-sidebar [aria-label="Settings"]');
  await visible('#global-settings-modal');
  await p.goBack();
  await p.locator('#global-settings-modal').waitFor({state:'hidden'});
  step('Back from Settings',await visibleView(p));
  await menu();
  await click('[aria-label="Version history"]');
  await visible('#snapshots-modal');
  await click('#snapshots-modal [aria-label="Close"]');
  step('history');
  await menu();
  if(!await p.isVisible(handler('showEMQIATModal'))) await click('[data-group="review"] .nav-group-header');
  await click(handler('showEMQIATModal'));
  await visible('#emqiat-modal');
  await click('#emqiat-modal [aria-label="Close"]');
  step('EM QIAT');
  await nav('data');
  for (const mode of ['spc','histogram','pareto','beforeafter','run']) {
    await click('#btn-chart-'+mode);
    step('chart '+mode);
  }
  const png=await download(p,'downloadChartPNG');
  step('chart PNG',[png.readUInt32BE(16),png.readUInt32BE(20)]);
  await dismiss(p);
  await click('[aria-label="Open Export Centre"]');
  const csv=(await download(p,'exportAllDataCSV')).toString();
  assert(csv.includes('Measure,Unit,Date,Value,Phase/Grade,Note'));
  step('CSV lines',csv.split('\n').length);
  await click('[aria-label="Open Export Centre"]');
  const [poster]=await Promise.all([p.waitForEvent('popup'),click(handler('exportToA3'))]);
  await poster.locator('#sheet .chart').waitFor({timeout:30000});
  await poster.waitForFunction(()=>[...document.images].every(i=>i.complete));
  await poster.waitForFunction(()=>document.querySelector('.cols')?.clientHeight>0);
  await poster.emulateMedia({media:'print'});
  const pdf=await poster.pdf({preferCSSPageSize:true,printBackground:true});
  step('A3 print pages',(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)||[]).length);
  await poster.close();
  await click('[aria-label="Open Export Centre"]');
  const slides=await download(p,'exportPPTX');
  step('presentation',[slides.subarray(0,2).toString(),slides.length]);
}

async function roles({p,click,step,visible,demo,nav,menu,shot}) {
  await demo();
  for(const [kind,fn] of [['supervisor','viewSupervisedProjectReadOnly'],['lead','viewLeadProject']]) {
    await menu();
    await click('#sidebar-'+kind+'-home');
    await visible('[data-overview="'+kind+'"]');
    step(kind+' projects',await p.locator(handler(fn)).count());
    await click(handler(fn));
    await visible('#readonly-indicator');
    await nav('checklist');
    step(kind+' aim editable',await p.locator('#check-aim').isEditable());
    await nav('surveys');
    const add=p.locator(handler('addSurvey')).first();
    if(await add.isVisible() && await add.isEnabled()) {
      await dismiss(p);
      const count=()=>p.locator('[aria-label="Survey title"]').count();
      const before=await count();
      await add.click();
      await p.waitForFunction(()=>document.querySelector('#toast-container').childElementCount>0);
      step(kind+' survey action',[before,await count(),clean(await p.innerText('#toast-container'))]);
      await shot(kind);
      await dismiss(p);
    }
    await click('#readonly-indicator-exit');
    step(kind+' return',await visibleView(p));
  }
}

async function numbers({p,click,step,fill,visible,nav,demo,shot}) {
  await demo();
  await nav('data');
  step('initial unit',clean(await p.innerText('#chart-value-unit')));
  for(const raw of ['','1,05','7/10','1e309']) {
    await fill('#chart-value',raw);
    await click(handler('addDataPoint'));
    step('value '+raw,clean(await lastToast(p)));
    if(await p.isVisible('#confirm-modal')) await p.keyboard.press('Escape');
  }
  await dismiss(p);
  await click('#entry-tab-paste');
  for(const [id,rows] of [
    ['invalid','Date,Value\n31/02/2026,17\n01/04/2026,good'],
    ['mixed','Date,Value\n01/04/2026,12\n31/02/2026,N/A\n03/04/2026,13'],
    ['phase','Date,Value,Sample size\n02/04/2026,45,250'],
    ['time','Time (minutes),Date\n45,02/04/2026'],
    ['same','Date,Value\n02/04/2026,46\n02/04/2026,46'],
    ['negative','Date,Value\n02/04/2026,-4']
  ]) {
    await fill('#paste-data',rows);
    await visible('#paste-preview');
    step('preview '+id,(await p.innerText('#paste-preview')).slice(0,480));
    await centre(p,'#paste-preview');
    if(['mixed','phase','time'].includes(id)) await shot(id);
  }
  await fill('#paste-data','Date,Value,Phase,Note\n02/04/2026,45,Baseline,"A, B"');
  await click('#paste-submit');
  step('valid import',clean(await lastToast(p)));
  await fill('#paste-data','Date,Value,Phase,Note\n02/04/2026,45,Baseline,"A, B"');
  step('duplicate import disabled',await p.isDisabled('#paste-submit'));
}

async function odd({p,step,click,fill,nav,shot,demo}) {
  await demo();
  await nav('data');
  await p.getByRole('button',{name:/^Triage to antibiotics/}).first().click();
  await dismiss(p);
  step('non-percentage unit',await p.innerText('#chart-value-unit'));
  await fill('#chart-date','2026-06-10');
  await fill('#chart-note','Overflow check');
  await fill('#chart-value','1e309');
  await click(handler('addDataPoint'));
  step('overflow result',clean(await lastToast(p)));
  await centre(p,'#chart-value');
  await shot('overflow');
  await dismiss(p);
  await click('[aria-label="Open Export Centre"]');
  const csv=(await download(p,'exportAllDataCSV')).toString();
  step('non-finite CSV',csv.includes(',Infinity,'));
  await dismiss(p);
  await click('[aria-label="Open Export Centre"]');
  const backup=JSON.parse(await download(p,'exportProjectToFile'));
  step('same point in JSON',String(backup.chartData.find(x=>x.note==='Overflow check')?.value));
  await dismiss(p);
  await click('#entry-tab-paste');
  await fill('#paste-data','Date,Value\n05/05/2026,1e309');
  step('overflow preview',await p.innerText('#paste-preview'));
  await centre(p,'#paste-preview');
  await shot('preview');
}

async function forms({p,step,click,fill,nav,visible,demo,shot}) {
  await demo();
  await nav('team');
  await click('[onclick="window.openMemberModal()"]');
  await click(handler('saveMember'));
  step('missing name',clean(await lastToast(p)));
  await fill('#member-name',"Test O'Example");
  await fill('#member-role','Reviewer & coordinator');
  await click(handler('saveMember'));
  await visible('#view-team');
  step('team member',(await p.innerText('#view-team')).includes("Test O'Example"));
  await dismiss(p);
  await nav('gantt');
  await click('[onclick="window.openGanttModal()"]');
  await fill('#task-name','Sample task');
  await fill('#task-start','2026-04-12');
  await fill('#task-end','2026-04-10');
  await click(handler('saveGanttTask'));
  step('reversed dates',clean(await lastToast(p)));
  await fill('#task-end','2026-04-15');
  await click(handler('saveGanttTask'));
  step('task added',(await p.innerText('#view-gantt')).includes('Sample task'));
  await dismiss(p);
  await nav('pdsa');
  await click(handler('addChangeIdea'));
  step('empty idea',clean(await lastToast(p)));
  await dismiss(p);
  await fill('#ci-new-title','Trial of checklist');
  await click(handler('addChangeIdea'));
  const index=await appState(p,s=>s.projectData.changeIdeas.findIndex(i=>i.title==='Trial of checklist'));
  step('new idea index',index);
  const button=fn=>'[onclick="window.'+fn+'('+index+')"]';
  if(!await p.isVisible(button('toggleAddCycleForm'))) await click(button('toggleIdeaBody'));
  await click(button('toggleAddCycleForm'));
  await fill('#ci-cycle-title-'+index,'Small test');
  await fill('#ci-cycle-start-'+index,'2026-04-14');
  await click(button('addCycleToIdea'));
  step('new cycle',clean(await lastToast(p)));
  await dismiss(p);
}

async function survey({p,step,begin,login,nav,click,visible,fill,shot}) {
  await begin();
  const uid=await login();
  await click('[aria-label="Create New Project"]');
  await fill('#new-project-title','Survey trial');
  await click('#new-project-submit');
  await visible('#onboarding-modal');
  await p.keyboard.press('Escape');
  await nav('surveys');
  const pid=await appState(p,s=>s.currentProjectId);
  const responses=async expected=>{
    // Wait for this survey write, not the completion of an earlier wizard save.
    const path='users/'+uid+'/projects/'+pid;
    const deadline=Date.now()+15000;
    do {
      const rows=(await serverCopy(p,path))?.surveys?.[0]?.responses;
      if(rows?.length===expected) return rows;
      await delay(250);
    } while(Date.now()<deadline);
    throw new Error('Survey row count did not reach '+expected);
  };
  await click(handler('addSurvey'));
  await responses(0);
  const upload=async text=>p.locator('#view-surveys input[type=file]').first().setInputFiles({
    name:'sample.csv',mimeType:'text/csv',buffer:Buffer.from(text)});
  await upload('Question,Comment\nYes,"Example, one"\nNo,Example');
  await p.getByText('Imported 2 responses',{exact:true}).waitFor();
  step('valid survey in emulator',await responses(2));
  await dismiss(p);
  await centre(p,'#view-surveys [aria-label="Survey title"]');
  await shot('before');
  await upload('Question,Comment\n,\n,\n,');
  await p.getByText(/Imported \d+ responses|CSV must contain/).first().waitFor();
  const outcome=clean(await lastToast(p));
  step('blank upload',[outcome,await responses(outcome.includes('Imported 3') ? 3 : 2)]);
  await centre(p,'#view-surveys [aria-label="Survey title"]');
  await shot('survey');
  await p.reload();
  await view(p,'surveys');
  step('survey after reload',await appState(p,s=>s.projectData.surveys[0].responses));
}

async function account({p,ctx,step,click,fill,visible,begin,login,nav,menu,shot}) {
  await begin();
  await click('#btn-signin');
  assert(await p.locator('#email:invalid').count());
  await fill('#email','not-an-address');
  await click('#btn-signin');
  assert(await p.locator('#email:invalid').count());
  step('empty and malformed login rejected');
  const uid=await login();
  step('first login');
  await click('#project-list-inner '+handler('createNewProject'));
  await fill('#new-project-title','   ');
  await click('#new-project-submit');
  await visible('#new-project-title-error');
  step('spaces rejected');
  await fill('#new-project-title','Project A & B: 50% "test"');
  await ctx.setOffline(true);
  await click('#new-project-submit');
  await p.getByText(/a new project cannot be created/).first().waitFor();
  step('offline creation kept title',await p.inputValue('#new-project-title'));
  await ctx.setOffline(false);
  await click('#new-project-submit');
  await visible('#onboarding-modal');
  step('wizard');
  while(!await p.isVisible('#onboarding-problem')) {
    await click('#btn-onboarding-next');
    await visible('#onboarding-problem');
  }
  await fill('#onboarding-problem','Synthetic sample for project A');
  await click('#btn-onboarding-next');
  await p.keyboard.press('Escape');
  await view(p,'dashboard');
  const pid=await appState(p,s=>s.currentProjectId);
  const copy=()=>serverCopy(p,'users/'+uid+'/projects/'+pid);
  await nav('checklist');
  await fill('#check-aim','Aim A: 80% by June');
  await p.keyboard.press('Control+s');
  await p.waitForFunction(()=>document.querySelector('#toast-container').innerText.includes('Project Saved'));
  step('saved aim',(await copy()).checklist.aim);
  step('saved wizard problem',(await copy()).checklist.problem_desc==='Synthetic sample for project A');
  await p.reload();
  await view(p,'checklist');
  step('reload aim',await p.inputValue('#check-aim'));
  await nav('dashboard');
  await ctx.setOffline(true);
  await fill('#quick-add-value','42');
  await click(handler('quickAddDataPoint'));
  await p.waitForFunction(()=>/offline/i.test(document.querySelector('#save-status').getAttribute('aria-label')));
  step('offline add',clean(await lastToast(p)));
  await ctx.setOffline(false);
  await p.waitForFunction(()=>window._saveStatusKind==='saved',null,{timeout:20000});
  step('reconnected points',(await copy()).chartData.map(x=>x.value));
  await fill('#quick-add-value','42');
  await click(handler('quickAddDataPoint'));
  await visible('#confirm-modal');
  await p.keyboard.press('Escape');
  step('cancel repeat');
  await dismiss(p);
  await nav('data');
  await fill('#chart-value','57');
  await fill('#chart-note','Project A only');
  await fill('#chart-grade','A phase');
  await menu();
  await click('#btn-switch-project');
  await click('#project-list-inner '+handler('createNewProject'));
  await fill('#new-project-title','Project B');
  await click('#new-project-submit');
  await visible('#onboarding-modal');
  await p.keyboard.press('Escape');
  await nav('data');
  step('B draft',await Promise.all(['#chart-value','#chart-grade','#chart-note'].map(s=>p.inputValue(s))));
  await dismiss(p);
  await centre(p,'#chart-grade');
  await shot('draft');
  await click(handler('addDataPoint'));
  step('submitted on B',clean(await lastToast(p)));
  await dismiss(p);
  await centre(p,'#data-history');
  await shot('submitted');
  await click('[aria-label="Open Export Centre"]');
  const csv=(await download(p,'exportAllDataCSV')).toString();
  step('A note in B CSV',csv.includes('Project A only'));
  await p.waitForFunction(()=>window._saveStatusKind==='saved');
  const second=await appState(p,s=>s.currentProjectId);
  assert.notEqual(second,pid);
  const saved=await serverCopy(p,'users/'+uid+'/projects/'+second);
  step('B in emulator',[saved.meta.title,saved.chartData.map(pt=>[pt.value,pt.grade,pt.note])]);
  step('A still separate',(await copy()).chartData.map(pt=>pt.value));
  step('wizard problem retained',(await copy()).checklist.problem_desc==='Synthetic sample for project A');
  await dismiss(p);
  await click('[aria-label="Open Export Centre"]');
  const backup=JSON.parse(await download(p,'exportProjectToFile'));
  step('backup matches B',backup.meta.title===saved.meta.title && backup.chartData[0].value===57);
  await menu();
  const reloaded=p.waitForEvent('load',{timeout:12000});
  await click('#logout-btn');
  await reloaded;
  await visible('#auth-screen');
  step('sign out');
}

try {
  await start();
  for(let run=1;run<=Number(process.env.RUNS || 2);run++) {
    for (const journey of [survey,account,tour,forms,roles,odd,numbers]) {
      if(process.env.ONLY && !process.env.ONLY.split(',').includes(journey.name)) continue;
      await Promise.all([{width:390,height:844},{width:1280,height:800}].map(async viewport=>{
        const t=await visit(viewport,run,journey.name);
        try {await journey(t);t.step('complete')}
        catch(e) {
          t.step('stopped',[clean(e.message.split('\n')[0]),clean(e.message.split('\n').find(s=>s.includes('waiting for')||s.includes('intercepts pointer'))||''),e.stack.match(/journeys\.mjs:\d+/)?.[0],
            await visibleView(t.p).catch(()=>''), clean(await lastToast(t.p).catch(()=>''))]);
          await t.shot('stopped').catch(()=>{});
          process.exitCode=1;
        } finally {await t.ctx.close()}
      }));
    }
  }
} catch(e) {console.log(clean(e.message));process.exitCode=1}
finally {await finish()}
