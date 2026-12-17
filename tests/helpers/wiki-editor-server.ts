import express from 'express';
import path from 'node:path';
import { publicScripts, publicStaticOnly, sendPublicHtml } from '../../scripts/public-scripts.js';
import { sanitizePagePreview } from './page-policy.js';
export const fixturePage={id:1,slug:'home',titles:{en:'Home'},content:{en:'<h1>Home</h1><p>Documentation.</p>'}};
export async function startWikiEditorServer({ persist = false } = {}){
  const app=express();app.use(express.json({limit:'3mb'}));
  let current=fixturePage;
  function contentFor(content: Record<string,string>, internalNotes: boolean) {
    const {cleanContent}=require('../../scripts/editor-content');
    return Object.fromEntries(Object.entries(content).map(([locale,html])=>[locale,cleanContent(html,{internalNotes})]));
  }
  const publicPage=()=>persist?{...current,content:contentFor(current.content,false)}:current;
  app.use((_req,res,next)=>{res.set('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self' data:; frame-src 'self' https://www.youtube-nocookie.com; object-src 'none'; base-uri 'self'");next();});
  app.get('/api/config',(_req,res)=>res.json({site:{name:'Wiki',timeZone:'UTC'},spaces:[{slug:'main',name:'Docs'}],languages:['en'],captcha:{enabled:false}}));
  app.get('/api/auth/me',(_req,res)=>res.json({user:{id:1,username:'Author',role:'administrator'},csrfToken:'test'}));
  app.get('/api/pages',(_req,res)=>res.json({pages:[publicPage()],categories:[],homePageSlug:'home',page:publicPage()}));
  app.get('/api/pages/home',(_req,res)=>res.json({page:publicPage()}));
  app.get('/api/page-embed/1',(_req,res)=>res.json({page:{title:'Linked documentation',slug:'home',excerpt:'A local page.'}}));
  app.get('/api/admin/pages',(_req,res)=>res.json({pages:[current],categories:[],homePageSlug:'home'}));
  app.get('/api/admin/pages/home',(_req,res)=>res.json({page:current}));
  app.get('/api/admin/editor/capabilities',(_req,res)=>res.json({capabilities:{sourceCode:true,internalNotes:true,iframe:true},iframe:require('../../scripts/editor-contract/frame-policy').iframe,endpoints:require('../../scripts/editor-contract/frame-policy').endpoints}));
  app.post('/api/admin/editor/source',(req,res)=>{const html=require('../../scripts/editor-content').cleanContent(req.body.html,{internalNotes:true});res.json({html,changed:html!==req.body.html});});
  app.put('/api/admin/pages/home',(req,res)=>{
    const page={...current,...req.body};
    if(persist)current={...page,content:contentFor(page.content,true)};
    res.json({ok:true,slug:'home',space:'main',page:persist?current:page});
  });
  app.post('/api/admin/pages/preview',(req,res)=>res.json({html:sanitizePagePreview(req.body.html)}));
  app.post('/api/client-log',(_req,res)=>res.sendStatus(204));
  app.post('/api/auth/logout',(_req,res)=>res.json({ok:true}));
  app.post('/api/admin/editor/markdown/import',(req,res,next)=>{try{res.json(require('../../scripts/editor-markdown').importRichMarkdown(req.body.markdown));}catch(error){next(error);}});
  app.post('/api/admin/editor/import/openapi',(req,res,next)=>{try{res.json({endpoints:require('../../scripts/editor-openapi').parseOpenApi(req.body.source)});}catch(error){next(error);}});
  app.post('/api/admin/editor/markdown/export',(req,res,next)=>{try{res.json(require('../../scripts/editor-markdown').exportMarkdown(req.body.html));}catch(error){next(error);}});
  app.get('/test-image.svg',(_req,res)=>res.type('image/svg+xml').send('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="240"><rect width="400" height="240" fill="#71717a"/></svg>'));
  app.use('/languages',express.static(path.join(process.cwd(),'languages')));app.use(publicScripts,publicStaticOnly);app.get(/.*/,sendPublicHtml('index.html'));
  const server:any=await new Promise(resolve=>{const listener=app.listen(0,'127.0.0.1',()=>resolve(listener));});
  return{origin:'http://127.0.0.1:'+server.address().port,close:()=>new Promise<void>((resolve,reject)=>{server.close((error?:Error)=>error?reject(error):resolve());server.closeAllConnections();})};
}
