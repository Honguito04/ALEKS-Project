const jpegPrefix='data:image/jpeg;base64,';
const maxJpegBytes=1_000_000;

function jpegDataUrl(result:unknown):string {
  if(!result || typeof result!=='object' || !('data' in result) || typeof result.data!=='string') {
    throw Error('Chrome no devolvió una captura JPEG.');
  }
  const data=result.data;
  if(data.length>4*Math.ceil(maxJpegBytes/3))throw Error('La captura supera el tamaño admitido.');
  if(data.length%4!==0 || /^[A-Za-z0-9+/]+={0,2}$/u.exec(data)?.[0]!==data) {
    throw Error('Chrome devolvió una captura JPEG inválida.');
  }
  const bytes=atob(data);
  if(bytes.length>maxJpegBytes)throw Error('La captura supera el tamaño admitido.');
  if(!bytes.startsWith('\xff\xd8\xff') || !bytes.endsWith('\xff\xd9')) {
    throw Error('Chrome devolvió una captura JPEG inválida.');
  }
  return jpegPrefix+data;
}

/** La guardia del puente comprueba vínculo, origen, foco y cancelación.
 * CDP toma la imagen en esa pestaña aunque cambie la selección de Chrome.
 */
export async function captureAleksImage(tabId:number,guard:()=>Promise<void>):Promise<string> {
  if(!Number.isSafeInteger(tabId) || tabId<0)throw Error('Pestaña no admitida para capturas de ALEKS.');
  await guard();
  if(!await chrome.permissions.contains({permissions:['debugger']})) {
    throw Error('Falta el permiso de depuración de Chrome para las capturas de ALEKS.');
  }
  await guard();

  const target={tabId};
  let attached=false,detached=false;
  const onDetach=(source:chrome.debugger.Debuggee)=>{if(source.tabId===tabId)detached=true;};
  const checkSession=()=>{
    if(detached)throw Error('Chrome desconectó la captura de ALEKS.');
  };
  let image:string;
  chrome.debugger.onDetach.addListener(onDetach);
  try {
    try {await chrome.debugger.attach(target,'1.3');attached=true;}
    catch {throw Error('Chrome no pudo conectar la captura. Cierra DevTools en la pestaña ALEKS y vuelve a leer.');}
    await guard();
    checkSession();
    let result:unknown;
    try {
      result=await chrome.debugger.sendCommand(target,'Page.captureScreenshot',{
        format:'jpeg',quality:65,fromSurface:true,captureBeyondViewport:false,
      });
    } catch {throw Error('Chrome no pudo capturar la pestaña ALEKS vinculada. Vuelve a leer la actividad.');}
    await guard();
    checkSession();
    image=jpegDataUrl(result);
  } finally {
    chrome.debugger.onDetach.removeListener(onDetach);
    // Solo cierra una sesión que esta operación consiguió abrir.
    if(attached && !detached)await chrome.debugger.detach(target).catch(()=>{});
  }
  await guard();
  return image;
}
