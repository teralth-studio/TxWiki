import { test, expect } from "@playwright/test";
import express from "express";
import { createRequire } from "node:module";
import { once } from "node:events";
import path from "node:path";

const require=createRequire(path.join(process.cwd(),"playwright.config.js"));
const {publicScripts,publicStaticOnly,sendPublicHtml}=require("./scripts/public-scripts");
const originFixture=test.extend({
  scenario:async ({},use)=>{
    const state={available:true,assetAvailable:true,version:"1.4.0",validatedVersion:"1.4.0",configured:true,progress:30,failAt:"",validations:0,installs:0,requestedPages:[]};
    const app=express();
    app.use(express.json());
    app.get("/api/auth/me",(_req,res)=>res.json({user:{id:1,username:"owner",role:"administrator"},csrfToken:"test-csrf"}));
    app.get("/api/config",(_req,res)=>res.json({site:{name:"Wiki"},languages:["en"],spaces:[{slug:"main",name:"Docs"}]}));
    app.get("/api/admin/updates",(req,res)=>{
      const page=Number(req.query.page)||1;
      state.requestedPages.push(page);
      res.json({currentVersion:"1.2.0",configured:state.configured,page,totalPages:2,updates:[{update_id:"history-"+page,release_version:page===1?"1.2.0":"1.1.0",applied_at:"2026-11-26T10:00:00Z"}]});
    });
    app.get("/api/admin/updates/latest",(_req,res)=>res.json({available:state.available,assetAvailable:state.assetAvailable,latestVersion:state.version}));
    app.get("/api/updates/progress",(_req,res)=>res.json({active:true,progress:state.progress,stage:"preflight"}));
    app.post("/api/admin/updates/automatic/validate",async(req,res)=>{
      state.validations++;
      if(req.get("X-CSRF-Token")!=="test-csrf")return res.sendStatus(403);
      if(state.waitForValidation)await state.waitForValidation;
      if(state.failAt==="validation")return res.status(400).json({error:"The official package could not be validated."});
      res.json({ok:true,token:"validated-token",version:state.validatedVersion});
    });
    app.post("/api/admin/updates/install",async(req,res)=>{
      state.installs++;
      if(req.get("X-CSRF-Token")!=="test-csrf"||req.body.token!=="validated-token")return res.sendStatus(403);
      if(state.failAt==="install")return res.status(500).json({error:"The update could not be applied."});
      res.status(202).json({ok:true,version:state.validatedVersion});
    });
    app.use(publicScripts,publicStaticOnly);
    app.get(/^\/admin(?:\/.*)?$/,sendPublicHtml("index.html"));
    const listener=app.listen(0,"127.0.0.1");
    await once(listener,"listening");
    try{await use({state,origin:"http://127.0.0.1:"+listener.address().port});}
    finally{listener.closeAllConnections();await new Promise(resolve=>listener.close(resolve));}
  },
});

async function show(page,origin){
  await page.addInitScript(()=>{localStorage.setItem("txwiki.admin.lang","en");localStorage.setItem("txwiki.lang","en");});
  await page.goto(origin+"/admin/updates");
  await expect(page.getByRole("heading",{name:"Updates",exact:true})).toBeVisible();
  const check=page.getByRole("button",{name:"Check for updates",exact:true});
  await check.click();
  return page.getByRole("button",{name:"Install update",exact:true});
}
async function confirm(page,install){
  await install.click();
  await page.getByRole("alertdialog").getByRole("button",{name:"Install update",exact:true}).click();
}

originFixture("shows two sections and checks availability before allowing installation",async({page,scenario})=>{
  const {state,origin}=scenario;
  const install=await show(page,origin);
  await expect(page.getByText("Updates are available. Latest version: 1.4.0")).toBeVisible();
  await expect(page.locator("main .admin-section")).toHaveCount(2);
  await expect(page.getByRole("heading",{name:"Update history"})).toBeVisible();
  await expect(page.locator("input[type=file]")).toHaveCount(0);
  await install.click();
  await page.getByRole("alertdialog").getByRole("button",{name:"Cancel"}).click();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  expect(state.validations).toBe(0);
  expect(state.installs).toBe(0);
  await page.getByRole("button",{name:"Next",exact:true}).click();
  await expect(page.getByRole("cell",{name:"1.1.0"})).toBeVisible();
  expect(state.requestedPages).toContain(2);
});

originFixture("blocks installation for a current system or an unavailable official asset",async({page,scenario})=>{
  scenario.state.available=false;
  const install=await show(page,scenario.origin);
  await expect(page.getByText("Your system is up to date.")).toBeVisible();
  await expect(install).toBeDisabled();
  scenario.state.available=true;
  scenario.state.assetAvailable=false;
  await page.getByRole("button",{name:"Check for updates",exact:true}).click();
  await expect(install).toBeDisabled();
  expect(scenario.state.validations).toBe(0);
});

originFixture("replaces content with radial progress, retains the URL and reloads on request",async({page,scenario})=>{
  let release;
  scenario.state.waitForValidation=new Promise(resolve=>{release=resolve;});
  const install=await show(page,scenario.origin);
  try{
    await confirm(page,install);
    await expect(page.getByRole("progressbar")).toHaveAttribute("aria-valuenow","30");
    await expect(page.getByRole("heading",{name:"Update history"})).toHaveCount(0);
    await expect(page).toHaveURL(scenario.origin+"/admin/updates");
  }finally{release();}
  await expect(page.getByRole("heading",{name:"Update complete"})).toBeVisible();
  await expect(page.getByRole("progressbar")).toHaveAttribute("aria-valuenow","100");
  expect(scenario.state.installs).toBe(1);
  await page.getByRole("button",{name:"Reload",exact:true}).click();
  await expect(page.getByRole("heading",{name:"Update history"})).toBeVisible();
});

for(const failure of ["validation","install","changed release"]){
  originFixture("handles "+failure+" with a recoverable error",async({page,scenario})=>{
    scenario.state.failAt=failure;
    if(failure==="changed release")scenario.state.validatedVersion="1.4.1";
    const install=await show(page,scenario.origin);
    await confirm(page,install);
    await expect(page.getByRole("heading",{name:"Update failed"})).toBeVisible();
    await expect(page.getByRole("progressbar")).toHaveAttribute("aria-valuenow","30");
    await expect(page.getByRole("button",{name:"Reload",exact:true})).toBeEnabled();
    expect(scenario.state.installs).toBe(failure==="install"?1:0);
  });
}

originFixture("keeps update cards and progress readable at each supported width and theme",async({page,scenario})=>{
  await show(page,scenario.origin);
  for(const width of [320,390,768,1280]){
    await page.setViewportSize({width,height:780});
    for(const dark of [false,true]){
      await page.evaluate(value=>document.documentElement.classList.toggle("dark",value),dark);
      await expect(page.getByRole("heading",{name:"Update history"})).toBeVisible();
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
  }
  let unblock;
  scenario.state.waitForValidation=new Promise(resolve=>{unblock=resolve;});
  try{
    await page.setViewportSize({width:320,height:720});
    await confirm(page,page.getByRole("button",{name:"Install update",exact:true}));
    await expect(page.getByRole("progressbar")).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  }finally{unblock();}
  await expect(page.getByRole("heading",{name:"Update complete"})).toBeVisible();
});
