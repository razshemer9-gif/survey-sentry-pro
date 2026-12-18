// Print audit: every text field the editor offers must reach the printed report.
//
// For each report type it creates a fresh report, walks every editor step,
// ticks every finding, opens everything, types a unique marker into every
// empty text field, opens the preview and lists the markers that did not
// print. Born of a field typed in the editor that never reached the PDF
// (owner, 18.12.2026).
//
// Runs against a local dev server with a stubbed backend — nothing reaches
// a real database:
//   VITE_SUPABASE_URL=https://fakeproj0000000000000.supabase.co \
//   VITE_SUPABASE_ANON_KEY=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiJ9.x \
//   npx vite --port 5179 --host 127.0.0.1 &
//   node scripts/print-field-audit.cjs [type,type,...]
//
// Known, expected misses: the "הוסף אישור נוסף..." boxes (they count only
// once their add button is pressed) and the welfare form's שם המסגרת (the
// ministry's form has no line for it; it names the report in the app).
const { chromium } = require('playwright');
const REF='fakeproj0000000000000';
const UID='11111111-1111-1111-1111-111111111111';
const b64=(o)=>Buffer.from(JSON.stringify(o)).toString('base64url');
const exp=Math.floor(Date.now()/1000)+86400;
const jwt=`${b64({alg:'HS256',typ:'JWT'})}.${b64({sub:UID,role:'authenticated',exp,email:'t@example.com',aud:'authenticated'})}.sig`;
const user={id:UID,aud:'authenticated',role:'authenticated',email:'t@example.com',app_metadata:{},user_metadata:{},created_at:'2026-01-01T00:00:00Z'};
const session={access_token:jwt,refresh_token:'r',expires_at:exp,expires_in:86400,token_type:'bearer',user};
const ALL='accessibility,education_safety,general_safety,welfare_inspection,element_stability,construction_ronit_farm,risk_survey,accessibility_form_8,accessibility_form_8_event,accessibility_form_8b,bus_stop_accessibility,safety_controller,playground_1498';
const TYPES=(process.argv[2]||ALL).split(',');
(async()=>{
  const br=await chromium.launch();
  const pg=await br.newPage({viewport:{width:430,height:900}});
  await pg.route(`https://${REF}.supabase.co/**`, async (route)=>{
    const req=route.request(); const u=new URL(req.url());
    if(u.pathname.startsWith('/auth/v1/user')) return route.fulfill({json:user});
    if(u.pathname.startsWith('/auth/')) return route.fulfill({json:session});
    if(req.method()!=='GET'&&req.method()!=='HEAD') return route.fulfill({status:201,json:[]});
    if(u.pathname.includes('/profiles')) return route.fulfill({json:[{id:UID,role:'owner',full_name:'T'}]});
    if(u.pathname.includes('/rpc/')) return route.fulfill({json:null});
    return route.fulfill({json:[]});
  });
  await pg.goto('http://127.0.0.1:5179/');
  await pg.evaluate(([k,v])=>localStorage.setItem(k,v),[`sb-${REF}-auth-token`,JSON.stringify(session)]);
  for (const type of TYPES) {
    await pg.goto('http://127.0.0.1:5179/#/');
    await pg.waitForTimeout(2500);
    const id = await pg.evaluate(async (t)=>{ const s=await import('/src/lib/storage.ts'); const r=s.newReport(t); await s.saveReport(r); return r.id; }, type);
    await pg.goto(`http://127.0.0.1:5179/#/report/${id}`);
    await pg.waitForTimeout(3000);
    const filled=[]; let n=0;
    // walk the step tabs
    const tabs = await pg.locator('.editor-steps button, [role=tablist] button').allInnerTexts().catch(()=>[]);
    const stepNames = ['פרטים','ממצאים','סיכום','טופס','חלק','בדיקה'];
    const tabLoc = pg.locator('button').filter({hasText:/^\s*(פרטים|ממצאים|אלמנטים|מפגעים|סיכום|אישורים וסיכום|תוצאה|אישורים|תחנות|בדיקה|חתימות|חוות הדעת|הבדיקה)\s*\d*\s*$/});
    const tcount = Math.max(1, await tabLoc.count());
    for (let t=0;t<tcount;t++){
      if (await tabLoc.count()) { await tabLoc.nth(t).click(); await pg.waitForTimeout(700); }
      for (const cb of await pg.locator('input[type=checkbox][aria-label^="כלול בדוח"]').all()) { try{ if(!(await cb.isChecked())) await cb.check({timeout:500}); }catch{} }
      await pg.waitForTimeout(300);
      for (const b of await pg.getByRole('button',{name:/^פתח ממצא$|פתח/}).all()) { try{ await b.click({timeout:300}); }catch{} }
      // open folded sections
      for (const b of await pg.getByRole('button',{name:/פתח את כל|הצג/}).all()) { try{ await b.click({timeout:500}); }catch{} }
      const fields = pg.locator('main input[type=text]:visible, main input:not([type]):visible, main textarea:visible, input[type=text]:visible, input:not([type]):visible, textarea:visible');
      const c = await fields.count();
      for (let i=0;i<c;i++){
        const f=fields.nth(i);
        try{
          if (await f.isDisabled() || !(await f.isEditable())) continue;
          const v = await f.inputValue(); if (v) continue;
          const type = await f.getAttribute('type'); if (type==='search') continue;
          const ph = (await f.getAttribute('placeholder'))||'';
          if (/חיפוש/.test(ph)) continue;
          const label = await f.evaluate(el=>{ let p=el; for(let k=0;k<5&&p;k++){ p=p.parentElement; const l=p&&p.querySelector('label,.ds-label,[class*=label]'); if(l&&l.textContent.trim()) return l.textContent.trim().slice(0,50);} return ''; });
          const m=`QZ${++n}X`;
          await f.fill(m); filled.push({m,label,ph:ph.slice(0,30)});
        }catch(e){}
      }
    }
    await pg.waitForTimeout(800);
    await pg.getByRole('button',{name:'תצוגה'}).first().click();
    await pg.waitForTimeout(5000);
    const txt = await pg.evaluate(()=>{ const d=document.querySelector('[role=dialog]'); return d? d.innerText: document.body.innerText; });
    const missing = filled.filter(f=>!txt.includes(f.m));
    console.log(`\n== ${type}: filled ${filled.length}, missing in preview ${missing.length}`);
    for (const f of missing) console.log('   MISSING', JSON.stringify(f));
    await pg.keyboard.press('Escape');
  }
  await br.close();
})();
