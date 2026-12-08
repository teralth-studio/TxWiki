export async function clickEditorTool(page:any,name:string){
  const control=page.getByRole('button',{name,exact:true});
  if(!(await control.isVisible().catch(()=>false))){
    const more=page.getByRole('button',{name:'Reveal or hide additional toolbar items',exact:true});
    if(await more.isVisible())await more.click();
    if(await control.isVisible().catch(()=>false)){
      try {
        await control.click({ timeout: 1800 });
        return;
      } catch {
        if (await page.locator('.tox-dialog:visible, dialog.tx-dialog[open]').count()) return;
        if (await more.isVisible() && await more.getAttribute('aria-expanded') !== 'true') await more.click();
      }
    }
    const overflowItem=page.getByRole('menuitem',{name,exact:true});
    if(await overflowItem.isVisible().catch(()=>false)){
      await overflowItem.click();
      return;
    }
  }
  await control.click();
}
export async function closeEditorToolbarOverflow(page:any){
  const more=page.getByRole('button',{name:'Reveal or hide additional toolbar items',exact:true});
  if(await more.isVisible().catch(()=>false)&&await more.getAttribute('aria-expanded')==='true')await more.click();
}
