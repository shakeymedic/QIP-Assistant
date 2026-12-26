import * as harness from '../e2e/harness.mjs';
import {promisify} from 'node:util';
import {execFile} from 'node:child_process';
import {readFile, mkdir, writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';

export const dir = fileURLToPath(new URL('./', import.meta.url));
export const assets = new Map();
export const log = [];
export const clean = s => String(s)
  .replace(/https?:\/\/[^\s"'<>]+/g, '[URL]')
  .replace(/\S+@\S+/g, '[address]').replace(/[a-zA-Z0-9_-]{32,}/g, '[long value]')
  .replace(/(key|token|password|bearer)\b.*/ig, '[redacted]').slice(0,180);

export async function start() {
  assert(!process.env.QIP_ROOT, 'Run with the default repository root');
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8080');
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST,'127.0.0.1:9099');
  await mkdir(dir+'evidence',{recursive:true});
  // Read only the versioned static JS/CSS distributions referenced by the
  // repository, without cookies or redirects. Do not fetch hosted app pages.
  const html = await readFile(dir+'../../index.html','utf8');
  const libs = await readFile(dir+'../../export-libs.js','utf8');
  const urls = [...(html+libs).matchAll(/https:\/\/(?:cdn\.jsdelivr\.net|unpkg\.com|cdnjs\.cloudflare\.com)\/[^'"\s]+?\.(?:js|css)(?=['"])/g)].map(m=>m[0]);
  for (const id of ['app','auth','firestore']) urls.push(harness.FS_SDK.replace('firestore.js',id+'.js'));
  await Promise.all(urls.map(async url=>{
    const {stdout} = await promisify(execFile)('curl',['-q','-fsS','--retry','2','--max-time','20',url],{encoding:'buffer',maxBuffer:5000000});
    assert(stdout.length>100,url.split('/').pop());
    assets.set(url,stdout);
  }));
  await harness.start();
}

export async function visit(viewport, run, journey) {
  const {ctx,page:p} = await harness.open({viewport,hasTouch:viewport.width===390,
    isMobile:viewport.width===390,locale:'en-GB',timezoneId:'Europe/London',reducedMotion:'reduce'});
  const name = [viewport.width,run,journey].join('-');
  const record = {name,steps:[],events:[]};
  log.push(record);
  const event = (type,detail) => record.events.push([record.steps.at(-1)?.[0] || 'start',type,clean(detail)]);
  function observe(page) {
    page.on('pageerror', e=>event('pageerror',e.message));
    page.on('console', m=>{if(m.type()==='error') event('console',m.text())});
  }
  ctx.on('page',observe);
  observe(p);
  const base = harness.BASE;
  await ctx.grantPermissions(['local-network-access'],{origin:base});
  const local = [base,'http://127.0.0.1:9099','http://127.0.0.1:8080'];
  const resource = req=>{
    const u=new URL(req.url());
    return (u.origin===base ? 'local site'+u.pathname : u.host+'/'+u.pathname.split('/').pop());
  };
  ctx.on('requestfailed',r=>event('failed',resource(r)+' '+r.failure()?.errorText));
  ctx.on('response',async r=>{
    const label=resource(r.request());
    if(r.status()>=400) event('HTTP '+r.status(),label);
    if(label==='127.0.0.1:8080/documents:commit') {
      const status=r.ok()?'OK':(await r.json().catch(()=>null))?.error?.status;
      event('emulator commit',/^[A-Z_]{2,30}$/.test(status)?status:'unclassified');
    }
  });
  await ctx.route('**/*',async route=>{
    const req=route.request(), u=new URL(req.url());
    // harness.open has a higher-priority per-page emulator config route.
    // Never serve the repository's production config, including to pop-ups.
    if (u.origin===base && u.pathname==='/index.html') {
      const html=await readFile(dir+'../../index.html','utf8');
      return route.fulfill({contentType:'text/html',body:html.replace(/<link [^>]*https:\/\/fonts\.[^>]*>/g,''),
        headers:{'Content-Security-Policy':(await readFile(dir+'../../netlify.toml','utf8')).match(/Content-Security-Policy = "([^"]+)"/)[1]}});
    }
    if(local.includes(u.origin) && !/config\.js$/i.test(u.pathname)) return route.continue();
    if(assets.has(req.url())) return route.fulfill({body:assets.get(req.url()),
      contentType:u.pathname.endsWith('.css')?'text/css':'text/javascript',
      headers:{'Access-Control-Allow-Origin':'*'}});
    event('blocked',resource(req));
    return route.abort('blockedbyclient');
  });
  await ctx.routeWebSocket('**/*', ws=>ws.close());
  p.setDefaultTimeout(5500);
  const step=(label,detail=true)=>{record.steps.push([label,detail]);console.log(name,label,detail)};
  const visible = s=>p.locator(s).first().waitFor({state:'visible'});
  const click = s=>p.locator(s).first().click({timeout:12000});
  const fill = (s,v)=>p.locator(s).fill(v);
  const shot = async (id,page=p)=>{
    // Hide address-bearing nodes, including synthetic demo contacts.
    const mask=[page.locator('input[type=email]'),page.getByText(/\S+@\S+\.\S+/)];
    await page.screenshot({path:dir+'evidence/'+name+'-'+id+'.png',mask,animations:'disabled'});
  };
  const menu=async()=>{
    if(await p.locator('#mobile-menu-btn').isVisible() && !(await p.locator('#app-sidebar').isVisible())) await click('#mobile-menu-btn');
  };
  const nav=async view=>{
    await menu();
    const target=p.locator('#nav-menu button[onclick="window.router(\''+view+'\')"]').first();
    if(!await target.isVisible() || await target.evaluate(b=>b.closest('.nav-group')?.querySelector('button')?.getAttribute('aria-expanded')==='false'))
      await target.locator('xpath=ancestor::div[@data-group]/button').click();
    await target.click();
    await visible('#view-'+view);
  };
  const begin=async()=>{
    await p.goto(base+'/index.html');
    await visible('#demo-auth-btn');
    await p.waitForFunction(()=>typeof document.querySelector('#demo-auth-btn').onclick==='function');
  };
  const demo=async()=>{
    await begin();
    await click('#demo-auth-btn');
    await click('[onclick="window.openDemoProject()"] button');
    await visible('#view-dashboard');
  };
  const login=async()=>{
    const address='explore-'+harness.stamp+'-'+name+'@example.invalid';
    const uid=await harness.mkUser(address,'Test Trainee');
    await fill('#email',address);
    await fill('#password',harness.PASSWORD);
    await click('#btn-signin');
    await p.getByText('Name your first project',{exact:true}).waitFor({timeout:18000});
    return uid;
  };
  return {p,ctx,record,step,visible,click,fill,shot,menu,nav,begin,demo,login};
}

export async function finish() {
  await harness.stop();
  // A targeted repeat replaces only the named journeys in the evidence log.
  if(process.env.ONLY) {
    const previous=JSON.parse(await readFile(dir+'evidence/results.json','utf8').catch(()=>'[]'));
    const replaced=new Set(log.map(r=>r.name));
    log.push(...previous.filter(r=>!replaced.has(r.name)));
  }
  log.sort((a,b)=>a.name.localeCompare(b.name));
  await writeFile(dir+'evidence/results.json',JSON.stringify(log,null,2)+'\n');
}
