import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { wikiConfigQuery, type PublicCaptcha } from "@/data/live-wiki";
import { useT } from "@/lib/prefs";

type Widget = {
  render: (target: HTMLElement, options: Record<string, unknown>) => string | number;
  reset: (id: string | number) => void;
  remove?: (id: string | number) => void;
  execute: (key: string | number, options?: { action: string }) => unknown;
  ready?: (callback: () => void) => void;
};
const scripts = new Map<string, Promise<Widget>>();
let turnstileLoadCount = 0;
function load(config: PublicCaptcha) {
  const name = config.provider === "recaptcha" ? "grecaptcha" : config.provider;
  const turnstile = config.provider === "turnstile";
  const url = turnstile ? "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
    : config.provider === "hcaptcha" ? "https://js.hcaptcha.com/1/api.js?render=explicit"
    : "https://www.google.com/recaptcha/api.js?" + new URLSearchParams({ render: config.variant === "v3" ? config.siteKey : "explicit" });
  let pending = scripts.get(url);
  if (!pending) {
    pending = new Promise<Widget>((resolve,reject)=>{
      const script = document.createElement("script");
      const globals = window as unknown as Record<string, unknown>;
      const callback = turnstile ? `txWikiTurnstileLoaded${++turnstileLoadCount}` : undefined;
      const cleanup = () => {
        clearTimeout(timer);
        if (callback) delete globals[callback];
      };
      const fail = () => {
        cleanup();
        script.remove();
        reject(new Error("No se pudo cargar CAPTCHA."));
      };
      const timer = window.setTimeout(fail, 10000);
      function loaded() {
        const widget = globals[name] as Widget | undefined;
        if (!widget) { fail(); return; }
        const ready = () => { cleanup(); resolve(widget); };
        if (!turnstile && widget.ready) widget.ready(ready);
        else ready();
      }
      if (callback) globals[callback] = loaded;
      else script.onload = loaded;
      script.src = callback ? url + "&onload=" + callback : url;
      script.async = true;
      script.onerror = fail;
      document.head.append(script);
    }).catch(error=>{scripts.delete(url);throw error;});
    scripts.set(url,pending);
  }
  return pending;
}

export function useLiveCaptcha() {
  const {data, isPending, isError}=useQuery(wikiConfigQuery);
  const config=data?.captcha;
  const t=useT();
  const [mounted,setMounted]=useState<HTMLDivElement|null>(null);
  const bind=useCallback((node:HTMLDivElement|null)=>setMounted(node),[]);
  const [invalid,setInvalid]=useState(false);
  const widget=useRef<Widget|null>(null);
  const id=useRef<string|number|undefined>(undefined);
  const token=useRef("");
  const pending=useRef<((value:string)=>void)|null>(null);
  const invisible=config?.variant==="invisible" || config?.variant==="v2_invisible";
  useEffect(()=>{
    if(!config?.enabled||!mounted||config.variant==="v3")return;
    let cancelled=false;
    const container=document.createElement("div");
    mounted.appendChild(container);
    void load(config).then(instance=>{
      if(cancelled)return;
      widget.current=instance;
      id.current=instance.render(container,{
        sitekey:config.siteKey,
        ...(invisible?{size:"invisible"}:{}),
        callback:(value:string)=>{token.current=value;pending.current?.(value);pending.current=null;},
        "expired-callback":()=>{token.current="";},
        "error-callback":()=>{pending.current?.("");pending.current=null;},
      });
    }).catch(()=>{if(!cancelled)setInvalid(true);});
    return()=>{
      cancelled=true;
      if(id.current!==undefined){if(widget.current?.remove)widget.current.remove(id.current);else widget.current?.reset(id.current);}
      container.remove();widget.current=null;id.current=undefined;token.current="";
    };
  },[config,mounted,invisible]);
  async function get(action:string) {
    if(isPending || isError)throw new Error(t("No se pudo cargar CAPTCHA."));
    if(!config?.enabled)return "";
    let value=token.current;
    if(config.variant==="v3"){
      const instance=await load(config);
      value=String(await instance.execute(config.siteKey,{action})||"");
    }else if(!value&&invisible&&widget.current&&id.current!==undefined){
      const instance=widget.current, key=id.current;
      value=await new Promise<string>(resolve=>{
        const timer=window.setTimeout(()=>{pending.current=null;resolve("");},20000);
        pending.current=result=>{clearTimeout(timer);resolve(result);};
        instance.execute(key);
      });
    }
    if(!value)throw new Error(t("Completa la verificación."));
    token.current="";
    if(id.current!==undefined)widget.current?.reset(id.current);
    return value;
  }
  return {get, view: config?.enabled && config.variant!=="v3" ? <div ref={bind} className="flex justify-center">{invalid&&<p role="alert" className="text-danger">{t("No se pudo cargar CAPTCHA.")}</p>}</div> : null};
}
