import { beforeEach,expect,it,vi } from 'vitest';
import { captureAleksImage } from '../../extension/src/aleks-visual-capture';

const jpeg='/9j//9k=';
let attach:ReturnType<typeof vi.fn>,detach:ReturnType<typeof vi.fn>,capture:ReturnType<typeof vi.fn>;
let permission:ReturnType<typeof vi.fn>,guard:ReturnType<typeof vi.fn>;
let detached:((source:chrome.debugger.Debuggee)=>void)|undefined;

beforeEach(()=>{
  detached=undefined;
  guard=vi.fn(async()=>{});
  permission=vi.fn(async()=>true);
  attach=vi.fn(async()=>{});
  detach=vi.fn(async()=>{});
  capture=vi.fn(async()=>({data:jpeg}));
  vi.stubGlobal('chrome',{
    permissions:{contains:permission},
    debugger:{attach,detach,sendCommand:capture,onDetach:{
      addListener:(callback:typeof detached)=>{detached=callback;},
      removeListener:(callback:typeof detached)=>{if(detached===callback)detached=undefined;},
    }},
  });
});

it('captura una sola vez la zona visible de la pestaña autorizada y cierra la sesión',async()=>{
  expect(await captureAleksImage(7,guard)).toBe('data:image/jpeg;base64,'+jpeg);
  expect(permission).toHaveBeenCalledExactlyOnceWith({permissions:['debugger']});
  expect(attach).toHaveBeenCalledExactlyOnceWith({tabId:7},'1.3');
  expect(capture).toHaveBeenCalledExactlyOnceWith({tabId:7},'Page.captureScreenshot',{
    format:'jpeg',quality:65,fromSurface:true,captureBeyondViewport:false,
  });
  expect(detach).toHaveBeenCalledExactlyOnceWith({tabId:7});
  expect(guard).toHaveBeenCalledTimes(5);
  expect(detached).toBeUndefined();
});

it('exige el vínculo vigente y el permiso antes de conectarse a Chrome',async()=>{
  guard.mockRejectedValueOnce(Error('Vínculo interrumpido.'));
  await expect(captureAleksImage(7,guard)).rejects.toThrow('Vínculo interrumpido');
  expect(permission).not.toHaveBeenCalled();
  permission.mockResolvedValueOnce(false);
  await expect(captureAleksImage(7,guard)).rejects.toThrow('permiso de depuración');
  expect(attach).not.toHaveBeenCalled();
  expect(capture).not.toHaveBeenCalled();
});

it('cancela entre la conexión y la foto sin emitir el comando de captura',async()=>{
  attach.mockImplementationOnce(async()=>{guard.mockRejectedValueOnce(Error('Cambio de vínculo.'));});
  await expect(captureAleksImage(7,guard)).rejects.toThrow('Cambio de vínculo');
  expect(capture).not.toHaveBeenCalled();
  expect(detach).toHaveBeenCalledExactlyOnceWith({tabId:7});
  expect(detached).toBeUndefined();
});

it('descarta la imagen si la pestaña pierde el foco durante la captura',async()=>{
  capture.mockImplementationOnce(async()=>{
    guard.mockRejectedValueOnce(Error('ALEKS perdió el foco.'));
    return {data:jpeg};
  });
  await expect(captureAleksImage(7,guard)).rejects.toThrow('perdió el foco');
  expect(detach).toHaveBeenCalledExactlyOnceWith({tabId:7});
});

it('descarta una respuesta tardía de Chrome tras desconectar el depurador',async()=>{
  capture.mockImplementationOnce(async()=>{detached?.({tabId:7});return {data:jpeg};});
  await expect(captureAleksImage(7,guard)).rejects.toThrow('Chrome desconectó');
  expect(detach).not.toHaveBeenCalled();
  expect(detached).toBeUndefined();
});

it('si DevTools impide conectarse, no intenta cerrar esa sesión',async()=>{
  attach.mockRejectedValueOnce(Error('Already attached'));
  await expect(captureAleksImage(7,guard)).rejects.toThrow('Cierra DevTools');
  expect(capture).not.toHaveBeenCalled();
  expect(detach).not.toHaveBeenCalled();
  expect(detached).toBeUndefined();
});

it('vuelve a comprobar el vínculo después de cerrar la sesión',async()=>{
  detach.mockImplementationOnce(async()=>{guard.mockRejectedValueOnce(Error('Operación detenida.'));});
  await expect(captureAleksImage(7,guard)).rejects.toThrow('Operación detenida');
});

it.each([undefined,{}, {data:11}, {data:'AA==='}, {data:'AAAA'}])('rechaza una respuesta que no es JPEG (%j)',async value=>{
  capture.mockResolvedValueOnce(value);
  await expect(captureAleksImage(7,guard)).rejects.toThrow('captura JPEG');
  expect(detach).toHaveBeenCalledExactlyOnceWith({tabId:7});
});

it('aplica el tamaño máximo incluso si el base64 tiene la longitud límite',async()=>{
  const data=btoa('\xff\xd8\xff'+'x'.repeat(999_996)+'\xff\xd9');
  capture.mockResolvedValueOnce({data});
  await expect(captureAleksImage(7,guard)).rejects.toThrow('tamaño admitido');
  expect(detach).toHaveBeenCalledExactlyOnceWith({tabId:7});
});
