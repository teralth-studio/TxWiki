import {openPagePreview} from './editor-tools';
import{test as base,expect}from'@playwright/test';
import{startWikiEditorServer}from'./wiki-editor-server';
export const test=base.extend<{wiki:any}>({wiki:async({page},use)=>{const server=await startWikiEditorServer();await page.addInitScript(()=>{document.cookie='teralth_cookie_consent=accepted; path=/';localStorage.setItem('wiki-theme','dark');});const edit=async()=>{await page.goto(server.origin+'/admin/pages/edit/1?space=main');await expect(page.locator('#savePage')).toBeEnabled({timeout:15000});};const set=async(html:string)=>page.evaluate(html=>{const editor=(window as any).tinymce.get('editContent');editor.setContent(html);editor.dispatch('change');},html);const preview=()=>openPagePreview(page);await use({...server,edit,set,preview});await server.close();}});
export{expect};
