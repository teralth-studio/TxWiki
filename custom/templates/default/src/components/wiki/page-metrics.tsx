import { useEffect, useSyncExternalStore } from "react";
import { useLocation } from "@tanstack/react-router";

const changeEvent = "txwiki-cookie-choice";
const preferenceKey = "txwiki.cookies";
let activeMeasurement = "";
let activePage = "";

function subscribe(update:()=>void) {
  window.addEventListener(changeEvent,update);
  window.addEventListener("storage",update);
  return ()=>{
    window.removeEventListener(changeEvent,update);
    window.removeEventListener("storage",update);
  };
}
const consent=()=>localStorage.getItem(preferenceKey)==="all";
export function chooseCookies(choice:string) {
  localStorage.setItem(preferenceKey,choice);
  window.dispatchEvent(new Event(changeEvent));
}

function send(..._data:unknown[]) {
  const context=window as Window&{dataLayer?:IArguments[]};
  (context.dataLayer??=[]).push(arguments);
}

export function WikiPageMetrics({measurement}:{measurement:string|undefined}) {
  const path=useLocation({select:location=>location.pathname});
  const allowed=useSyncExternalStore(subscribe,consent,()=>false);
  useEffect(()=>{
    if(!measurement||!/^G-[A-Z0-9]{4,20}$/.test(measurement))return;
    Reflect.set(window,"ga-disable-"+measurement,!allowed);
    if(!allowed)return;
    if(activeMeasurement!==measurement) {
      if(activeMeasurement)Reflect.set(window,"ga-disable-"+activeMeasurement,true);
      send("js",new Date());
      send("config",measurement,{send_page_view:false,allow_google_signals:false,allow_ad_personalization_signals:false});
      const script=document.createElement("script");
      script.src="https://www.googletagmanager.com/gtag/js?id="+encodeURIComponent(measurement);
      script.async=true;
      script.referrerPolicy="no-referrer";
      document.head.append(script);
      activeMeasurement=measurement;
      activePage="";
    }
    if(path!==activePage){
      send("event","page_view",{send_to:measurement,page_location:location.origin+path,page_referrer:""});
      activePage=path;
    }
  },[measurement,path,allowed]);
  return null;
}
