import DOMPurify from "dompurify";
import { renderPlantUml } from "@wiki-client/endpoints";

let serial: Promise<unknown> = Promise.resolve();
let id = 0;

export function renderDiagram(engine: "Mermaid"|"PlantUML", source: string, dark: boolean) {
  const render = async () => {
    if (!source.trim() || source.length > 20000) throw new Error("Invalid diagram source");
    let svg: string;
    if (engine === "PlantUML") {
      const result = await renderPlantUml<{svg:string}>({body:{source}});
      svg=result.svg;
    } else {
      if (/^\s*---|%%\s*\{|\bclick\s|!include/i.test(source)) throw new Error("Diagram directives are disabled");
      const {default:mermaid}=await import("mermaid");
      mermaid.initialize({startOnLoad:false,securityLevel:"strict",htmlLabels:false,
        theme:dark?"dark":"default",layout:"dagre",maxTextSize:20000,maxEdges:200,suppressErrorRendering:true});
      const result=await mermaid.render("txwiki-diagram-"+(++id),source);
      svg=result.svg;
    }
    const safe=DOMPurify.sanitize(svg,{USE_PROFILES:{svg:true},FORBID_TAGS:["foreignObject","a","style","script","image"],FORBID_ATTR:["href","xlink:href"]});
    if(!safe.startsWith("<svg"))throw new Error("Invalid diagram output");
    return safe;
  };
  const result=serial.then(render);
  serial=result.catch(()=>{});
  return result;
}
