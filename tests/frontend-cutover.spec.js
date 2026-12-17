const path=require('node:path');
const fs=require('node:fs/promises');
const os=require('node:os');
const net=require('node:net');
const {spawn}=require('node:child_process');
const {randomBytes}=require('node:crypto');
const assert=require('node:assert/strict');
const root=process.cwd();
const {test}=require('@playwright/test');
const {collectInstallationFiles}=require(path.join(root,'scripts/create-release-package'));
test('replacement templates serve the public wiki and persist admin edits from a clean install', async ({browser})=>{
  test.setTimeout(90000);
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'txwiki-migration-smoke-'));
  let child,context,logs='';
  try {
    const files=await collectInstallationFiles(root);
    for(const relative of files){
      const target=path.join(directory,relative);
      await fs.mkdir(path.dirname(target),{recursive:true});
      await fs.copyFile(path.join(root,relative),target);
    }
    const port = await new Promise(resolve=>{const socket=net.createServer().listen(0,'127.0.0.1',()=>{const port=socket.address().port;socket.close(()=>resolve(port));});});
    const origin='http://127.0.0.1:'+port;
    const password='Local-'+randomBytes(12).toString('hex')+'!9a';
    const env={...process.env};
    for(const key of Object.keys(env))if(/^(DB_|SMTP_|ADMIN_|SESSION_|SITE_|BASE_URL$|DATA_DIR$|P_SERVER_UUID$)/.test(key))delete env[key];
    Object.assign(env,{NODE_PATH:path.join(root,'node_modules'),NODE_ENV:'development',DB_TYPE:'sqlite',DB_SQLITE_PATH:'./data/migration.sqlite',DATA_DIR:'./data',BASE_URL:origin,HOST:'127.0.0.1',PORT:String(port),SESSION_SECRET:randomBytes(32).toString('hex'),ADMIN_USERNAME:'migration-admin',ADMIN_EMAIL:'migration@example.test',ADMIN_INITIAL_PASSWORD:password});
    child=spawn(process.execPath,['server.js'],{cwd:directory,env,stdio:['ignore','pipe','pipe']});
    child.stdout.on('data',buffer=>{logs=(logs+buffer).slice(-6000);});
    child.stderr.on('data',buffer=>{logs=(logs+buffer).slice(-6000);});
    let ready=false;
    for(let attempt=0;attempt<120;attempt++){
      if(child.exitCode!==null)break;
      ready=await fetch(origin+'/api/config').then(response=>response.ok).catch(()=>false);
      if(ready)break;
      await new Promise(resolve=>setTimeout(resolve,250));
    }
    assert.equal(ready,true,'Express startup');
    context=await browser.newContext();
    await context.addInitScript(()=>{localStorage.setItem('txwiki.lang','en');localStorage.setItem('txwiki.admin.lang','en');});
    const page=await context.newPage();
    page.setDefaultTimeout(9000);
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    for(const width of [320,390,768,1280]){
      for(const theme of ['light','dark']){
        await page.setViewportSize({width,height:850});
        await page.emulateMedia({colorScheme:theme});
        assert.equal((await page.goto(origin+'/')).status(),200);
        await page.getByRole('article').getByRole('heading',{name:'Welcome to your wiki',exact:true}).waitFor();
        assert.equal(await page.locator('html').evaluate(el=>el.classList.contains('dark')),theme==='dark');
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
      }
    }
    const login=await context.request.get(origin+'/api/auth/me');
    const {csrfToken}=await login.json();
    const auth=await context.request.post(origin+'/api/auth/login',{headers:{'X-CSRF-Token':csrfToken,Origin:origin},data:{identifier:'migration-admin',username:'migration-admin',email:'migration@example.test',password}});
    assert.ok(auth.ok(), 'login '+auth.status()+' '+await auth.text());
    for(const route of ['/admin','/admin/pages?space=main','/admin/categories?space=main','/admin/spaces','/admin/users','/admin/roles','/admin/languages','/admin/layout','/admin/header-links','/admin/support-card','/admin/personalization','/admin/themes','/admin/statistics','/admin/jobs','/admin/logs','/admin/backups','/settings','/settings/security']){
      const response=await page.goto(origin+route);
      assert.equal(response.status(),200,route);
      const heading=page.locator('h1').first();
      await heading.waitFor();
      assert.doesNotMatch(await heading.textContent(),/Something went wrong|This page didn't load|404|500|403/);
      }
    const currentSession=await context.request.get(origin+"/api/auth/me");
    const authenticatedCsrf=(await currentSession.json()).csrfToken;
    const invalidInstall=await context.request.post(origin+"/api/admin/updates/install",{headers:{"X-CSRF-Token":authenticatedCsrf,Origin:origin},data:{token:"expired"}});
    assert.equal(invalidInstall.status(),400);
    assert.equal((await context.request.get(origin+"/api/config")).status(),200);
    const capabilities=await context.request.get(origin+"/api/admin/editor/capabilities");
    assert.equal(capabilities.status(),200,await capabilities.text());
    await page.goto(origin+"/admin/pages/edit/1?space=main");
    const editable=page.locator("[data-tinymce-mount][contenteditable=true]");
    await editable.waitFor({timeout:15000});
    await editable.fill("Migration smoke editor content");
    await editable.press("End");
    await editable.press("Enter");
    await page.keyboard.insertText("Text after the inserted blocks");
    await editable.getByText("Migration smoke editor content",{exact:true}).click();
    await require('./helpers/classic-editor.ts').chooseComponent(page,"Callouts and helpers","Hint");
    let fields=editable.locator('[data-editor-block="Aviso"]');
    await fields.getByRole("textbox",{name:"Title",exact:true}).fill("Saved callout title");
    await fields.getByRole("textbox",{name:"Content",exact:true}).fill("Saved callout body");
    await require('./helpers/classic-editor.ts').chooseComponent(page,"Code and data","Table");
    fields=editable.locator('[data-editor-block="Tabla"]');
    await fields.getByRole("textbox",{name:"Header 1",exact:true}).fill("Platform");
    await fields.getByRole("textbox",{name:"Header 2",exact:true}).fill("Release");
    await fields.getByRole("textbox",{name:"Row 1, column 1",exact:true}).fill("Desktop");
    await fields.getByRole("textbox",{name:"Row 1, column 2",exact:true}).fill("Stable");
    await page.getByRole("button",{name:"Publish",exact:true}).first().click();
    await page.getByRole("alertdialog").getByRole("button",{name:"Publish",exact:true}).click();
    const updated=page.getByText("Changes saved",{exact:true});
    await updated.waitFor({timeout:10000});
    await page.goto(origin+"/");
    const published = page.getByRole('article');
    await published.getByText('Migration smoke editor content', {exact:true})
      .and(published.locator(':not(details *)')).waitFor({timeout:10000});
    await page.getByText("Saved callout body",{exact:true}).waitFor({timeout:10000});
    assert.match(await page.getByRole("article").textContent(),/Migration smoke editor content[\s\S]*Saved callout body[\s\S]*Text after the inserted blocks/);
    const table=page.getByRole("article").getByRole("table");
    await table.getByRole("columnheader",{name:"Platform",exact:true}).waitFor();
    await table.getByRole("cell",{name:"Stable",exact:true}).waitFor();
    const savedHint=async()=>{
      const response=await context.request.get(origin+"/api/pages");
      assert.ok(response.ok());
      const html=Object.values((await response.json()).page.content).join("");
      return page.evaluate(html=>{
        const elements=new DOMParser().parseFromString(html,"text/html").querySelectorAll("[data-tx-block]");
        for(const element of elements){
          const [name,values]=JSON.parse(element.getAttribute("data-tx-block"));
          if(name==="Aviso")return {id:element.getAttribute("data-tx-id"),values};
        }
        return null;
      },html);
    };
    const original=await savedHint();
    assert.match(original?.id??"",/^[a-f0-9-]{36}$/);
    await page.goto(origin+"/admin/pages/edit/1?space=main");
    await page.getByRole("button",{name:"Edit component: Hint",exact:true}).click();
    fields=page.getByRole("dialog");
    await fields.getByRole("combobox",{name:"Variant",exact:true}).selectOption("error");
    await fields.getByRole("button",{name:"Save",exact:true}).click();
    await page.getByRole("button",{name:"Publish",exact:true}).first().click();
    await page.getByRole("alertdialog").getByRole("button",{name:"Publish",exact:true}).click();
    await updated.waitFor({timeout:10000});
    const revised=await savedHint();
    assert.equal(revised?.id,original.id,"Changing the variant preserves the identifier");
    assert.equal(revised?.values.Variante,"error");
    await page.goto(origin+"/");
    assert.match(await page.getByRole("article").textContent(),/Migration smoke editor content[\s\S]*Saved callout body[\s\S]*Text after the inserted blocks/);
    await page.goto(origin+"/admin/categories?space=main");
    await page.getByRole("button",{name:"Add category",exact:true}).click();
    await page.getByLabel("Name",{exact:true}).fill("Migration category");
    await page.getByRole("button",{name:"Save changes",exact:true}).click();
    await page.getByRole("row",{name:/Migration category/}).waitFor();
    const languages=await context.request.get(origin+"/api/config");
    assert.ok((await languages.json()).languages.includes("en"));
    assert.equal(errors.length,0, errors.join('\n'));
    assert.equal((await context.request.get(origin+'/styles.css')).status(),404);
    assert.equal((await context.request.get(origin+'/admin-updates.js')).status(),404);
    assert.equal((await context.request.get(origin+'/wiki-editor-settings.js')).status(),404);
    assert.equal((await context.request.get(origin+'/legacy-app.js')).status(),404);
  }catch(error){console.error(logs);throw error;}
  finally{
    if(context)await context.close().catch(()=>{});
    if(child?.exitCode===null){const exited=new Promise(resolve=>child.once('exit',resolve));child.kill();await exited;}
    await fs.rm(directory,{recursive:true,force:true,maxRetries:5,retryDelay:200});
  }
});
