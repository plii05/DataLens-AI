import {tr} from './locale.js';
const localServer=document.querySelector('meta[name=datalens-runtime]').content==='local';
export const storageLabel=localServer?'本机 SQLite':'浏览器本地';
let database=null;
function asPromise(request){return new Promise((ok,fail)=>{request.onsuccess=()=>ok(request.result);request.onerror=()=>fail(request.error);});}
export async function loadState(){
  if(localServer){const res=await fetch('./api/workspace');if(!res.ok)throw Error(tr("无法连接本机工作台"));return (await res.json()).workspace;}
  const open=indexedDB.open('datalens-workbench-v1',1);open.onupgradeneeded=()=>open.result.createObjectStore('workspace');
  database=await asPromise(open);return asPromise(database.transaction('workspace').objectStore('workspace').get('current'));
}
export async function saveState(state,expected){
  if(localServer){const res=await fetch('./api/workspace',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({expected,workspace:state})});
    if(!res.ok)throw Error(res.status===409?tr("另一窗口已保存更新，请刷新后重试"):tr("本机保存失败，请检查数据目录空间"));return;}
  return new Promise((ok,fail)=>{const tx=database.transaction('workspace','readwrite');const store=tx.objectStore('workspace');let failure;
    const read=store.get('current');read.onsuccess=()=>{if((read.result?.revision||0)!==expected){failure=tr("另一窗口已保存更新，请刷新后重试");tx.abort();}else store.put(state,'current');};
    tx.oncomplete=ok;tx.onabort=()=>fail(Error(failure||tr("本地存储失败，请检查可用空间")));tx.onerror=()=>fail(tx.error);});
}
