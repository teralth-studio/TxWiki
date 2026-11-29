// Supplemental editor-only endpoints for the isolated legacy browser fixtures.
// Authorization and database behavior are exercised by editor-routes.test.js.
import express from 'express';
export function registerEditorRuntime(app) {
  app.get('/api/admin/editor/capabilities',(_req,res)=>res.json({capabilities:{sourceCode:true,internalNotes:true,iframe:true},iframe:{mode:'allowlist',allowedDomains:['www.youtube-nocookie.com','www.youtube.com','player.vimeo.com']},endpoints:{mentions:'/api/admin/editor/mentions',linkCheck:'/api/admin/editor/check-links'}}));
  app.post('/api/admin/editor/source',express.json({limit:'3mb'}),(req,res)=>{const html=require('../../scripts/editor-content').cleanContent(req.body.html,{internalNotes:true});res.json({html,changed:html!==req.body.html});});
  app.post('/api/admin/editor/check-links',(_req,res)=>res.json({results:[]}));
}
