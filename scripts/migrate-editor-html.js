'use strict';
const fs=require('node:fs'),path=require('node:path');
const {cleanContent}=require('./editor-content');
function migratePages(pages){
  if(!Array.isArray(pages)||pages.length>10000)throw Error('Use a JSON array of up to 10,000 exported pages.');
  const report={pages:pages.length,changed:0,legacySkipped:0};
  const result=pages.map(page=>{if(!page||typeof page!=='object'||!page.content||typeof page.content!=='object')throw Error('Every page must have a content language map.');const content={...page.content};let changed=false;for(const [language,html]of Object.entries(content)){if(typeof html!=='string')throw Error('Page content must be HTML text.');if(/\[(?:code|hint|spoiler|external-link)(?:\s|\])/i.test(html)){report.legacySkipped++;continue;}const clean=cleanContent(html,{internalNotes:true});if(clean!==html){content[language]=clean;changed=true;}}if(changed)report.changed++;return{...page,content};});return{pages:result,report};
}
function main(args){const input=args[0],outputIndex=args.indexOf('--output'),write=args.includes('--write');if(!input)throw Error('Usage: node scripts/migrate-editor-html.js pages.json [--write --output migrated.json]');const absolute=path.resolve(input);if(fs.statSync(absolute).size>25*1024*1024)throw Error('The export must be no larger than 25 MB.');const result=migratePages(JSON.parse(fs.readFileSync(absolute,'utf8')));if(write){if(outputIndex<0||!args[outputIndex+1])throw Error('--write requires a new --output file.');const output=path.resolve(args[outputIndex+1]);if(output===absolute)throw Error('The original export cannot be overwritten.');fs.writeFileSync(output,JSON.stringify(result.pages,null,2)+'\n',{flag:'wx',mode:0o600});}return{...result.report,mode:write?'new-file':'dry-run'};}
if(require.main===module){try{console.log(JSON.stringify(main(process.argv.slice(2))));}catch(error){console.error(error.message);process.exitCode=1;}}
module.exports={migratePages,main};
