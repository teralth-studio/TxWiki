import {describe,it,expect} from 'vitest';
import {validSlug,canSaveSmtp,mayDelete,FIXTURES} from '@/data/admin/fixtures';
import {ADMIN_ITEMS} from '@/data/admin/navigation';
import {BLOCK_SPECS,type EditorBlock} from '@/data/admin/blocks';
describe('Admin prototype rules',()=>{
 it('rejects a duplicated space slug',()=>expect(validSlug('main',['main','api'])).toBe(false));
 it('rejects an invalid slug',()=>expect(validSlug('My Space!',[])).toBe(false));
 it('accepts the existing slug during editing',()=>expect(validSlug('main',['main'],'main')).toBe(true));
 it('protects the main space from deletion',()=>{const row=FIXTURES['spaces']?.find(r=>r.id==='main');expect(row&&mayDelete(row)).toBe(false);});
 it('protects the primary administrator',()=>{const row=FIXTURES['users']?.find(r=>r.id==='1');expect(row&&mayDelete(row)).toBe(false);});
 it('blocks active SMTP configuration before a successful test',()=>expect(canSaveSmtp(true,'pending')).toBe(false));
 it('blocks SMTP configuration after a failed test',()=>expect(canSaveSmtp(true,'error')).toBe(false));
 it('allows active SMTP configuration after a successful test',()=>expect(canSaveSmtp(true,'success')).toBe(true));
 it('allows saving disabled SMTP without a test',()=>expect(canSaveSmtp(false,'pending')).toBe(true));
 it('provides all navigation destinations',()=>expect(ADMIN_ITEMS).toHaveLength(25));
 it('keeps Markdown import limited to a local file',()=>expect(BLOCK_SPECS.find(s=>s.name==='Importar Markdown')?.fields).toEqual(['Archivo .md']));
});

import {hasBlockIcon,blockIcon} from '@/components/admin/block-icons';
describe('iconos del menú Añadir elemento',()=>{
  it('cada elemento tiene un icono propio definido',()=>{expect(BLOCK_SPECS.filter(s=>!hasBlockIcon(s.name)).map(s=>s.name)).toEqual([]);});
  it('los títulos H1 a H6 usan iconos distintos',()=>{expect(new Set([1,2,3,4,5,6].map(n=>blockIcon(`Título H${n}`))).size).toBe(6);});
});

import {EDITOR_BLOCK_NAMES} from '@/components/blocks/editor-blocks';
import {encodeEditorBlock,splitEditorial} from '@/components/blocks/article-content';
import {acceptsChild,duplicateBlock,findBlock,updateBlock} from '@/data/admin/nested-blocks';
import {listAsParagraphs,listContent} from '@/components/blocks/list-block';
describe('componentes iguales en el panel y en la wiki pública',()=>{
  it('los elementos insertables del editor son exactamente los del registro compartido',()=>{
    const insertable=BLOCK_SPECS.filter(s=>!['Formato y herramientas','Importación y exportación'].includes(s.family)).map(s=>s.name).sort();
    expect([...EDITOR_BLOCK_NAMES].sort()).toEqual(insertable);
  });
  it('conserva las cuatro variantes antiguas del aviso',()=>{
    for(const name of ["Callout info","Callout success","Callout warning","Callout error"]){
      const block={id:"legacy-1",name,values:{Contenido:"Aviso existente"}};
      expect(splitEditorial(encodeEditorBlock(block,"<p>Aviso existente</p>"))[0]?.block).toEqual(block);
    }
  });
  it('conserva las flechas y los saltos de línea de Mermaid con datos nuevos y antiguos',()=>{
    const block={id:"legacy-2",name:"Diagrama Mermaid",values:{"Fuente Mermaid":"flowchart LR\n A --> B"}};
    expect(splitEditorial(encodeEditorBlock(block,""))[0]?.block).toEqual(block);
    const old=document.createElement("div");
    old.setAttribute("data-tx-id",block.id);
    old.setAttribute("data-tx-block",JSON.stringify([block.name,block.values]));
    expect(splitEditorial(old.outerHTML)[0]?.block).toEqual(block);
  });
  it('convierte viñetas anidadas a párrafos en el orden de lectura y sin duplicarlas',()=>{
    expect(listAsParagraphs("bullets",{[listContent]:"<ul><li><em>Parent</em><ul><li>Child</li></ul></li><li>Sibling</li></ul><p>After</p>"}))
      .toBe("<p><em>Parent</em></p><p>Child</p><p>Sibling</p><p>After</p>");
  });
  it("mantiene los descendientes y sus regiones al guardar y editar",()=>{
    const paragraph:EditorBlock={id:"legacy-2",name:"Párrafo",values:{Contenido:"npm & pnpm"}};
    const columns:EditorBlock={id:"legacy-1",name:"Columnas",values:{},slots:{"1":[paragraph]}};
    const tabs:EditorBlock={id:"legacy-0",name:"Tabs",values:{},slots:{"2":[columns]}};
    expect(splitEditorial(encodeEditorBlock(tabs,""))[0]?.block).toEqual(tabs);
    const changed=updateBlock([tabs],paragraph.id,child=>({...child,values:{Contenido:"Bun"}}));
    expect(findBlock(changed,paragraph.id)?.values["Contenido"]).toBe("Bun");
    expect(findBlock([tabs],paragraph.id)?.values["Contenido"]).toBe("npm & pnpm");
    const copy=duplicateBlock(tabs);
    expect(copy.slots?.["2"]?.[0]?.slots?.["1"]?.[0]?.values).toEqual(paragraph.values);
    expect(findBlock([copy],paragraph.id)).toBeUndefined();
  });
  it("restringe el catálogo de componentes por tipo de región",()=>{
    expect(acceptsChild("Tabs","0","Columnas")).toBe(true);
    expect(acceptsChild("Columnas","1","Bloque de código")).toBe(true);
    expect(acceptsChild("Bloque de código","body","Párrafo")).toBe(true);
    expect(acceptsChild("Bloque de código","body","Tabla")).toBe(true);
    expect(acceptsChild("Tabla","0:1","Importar Markdown")).toBe(false);
    expect(acceptsChild("Tabla","0:8","Párrafo")).toBe(false);
    expect(acceptsChild("Tabs","1","Nota interna de bloque")).toBe(false);
  });
});
