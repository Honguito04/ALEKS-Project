import { beforeEach,expect,it,vi } from 'vitest';
import { clickNativePalette,typeNativeAnswer,type NativeKeyboardDependencies } from '../../extension/src/native-keyboard';

let attach:ReturnType<typeof vi.fn>,detach:ReturnType<typeof vi.fn>,command:ReturnType<typeof vi.fn>;
let onDetach:((source:chrome.debugger.Debuggee)=>void)|undefined;
let controller:AbortController,deps:NativeKeyboardDependencies;
beforeEach(()=>{
  controller=new AbortController();deps={check:vi.fn(async()=>{}),guard:vi.fn(async()=>{}),signal:controller.signal};
  attach=vi.fn(async()=>{});detach=vi.fn(async()=>{});command=vi.fn(async()=>{});onDetach=undefined;
  vi.stubGlobal('chrome',{debugger:{attach,detach,sendCommand:command,onDetach:{
    addListener:vi.fn(fn=>{onDetach=fn;}),removeListener:vi.fn(fn=>{if(onDetach===fn)onDetach=undefined;})}}});
});
it('pulsa un botón de la barra con eventos nativos y comprueba su posición en cada fase',async()=>{
  const locate=vi.fn(async(_afterPress:boolean):Promise<[number,number]>=>[20,30]);
  await clickNativePalette(7,locate,deps);
  expect(locate.mock.calls).toEqual([[false],[false],[true]]);
  expect(command.mock.calls.map(([target,method,params])=>[target,method,params.type,params.x,params.y])).toEqual(
    ['mouseMoved','mousePressed','mouseReleased'].map(type=>[{tabId:7},'Input.dispatchMouseEvent',type,20,30])
  );
  expect(detach).toHaveBeenCalledExactlyOnceWith({tabId:7});
});
it('interrumpe un clic si el botón cambia de posición tras la pulsación',async()=>{
  const locate=async(afterPress:boolean):Promise<[number,number]>=>afterPress?[21,30]:[20,30];
  await expect(clickNativePalette(7,locate,deps)).rejects.toThrow('Cambió la posición');
  expect(command.mock.calls.map(([, ,params])=>params.type)).toEqual(['mouseMoved','mousePressed']);
  expect(detach).toHaveBeenCalledExactlyOnceWith({tabId:7});
});
it.each(['12','1/5','0/1','999999999999/2','169,56','169.56','-1','-169,56','−1/5','-999999999999/999999999998'])('teclea %s como entrada numérica y suelta cada tecla',async value=>{
  await typeNativeAnswer(7,value,deps);
  expect(attach).toHaveBeenCalledExactlyOnceWith({tabId:7},'1.3');
  expect(detach).toHaveBeenCalledExactlyOnceWith({tabId:7});
  expect(command).toHaveBeenCalledTimes(value.length*2);expect(deps.guard).toHaveBeenCalledTimes(value.length);
  for(let index=0;index<value.length;index++) {
    const character=value[index]==='−'?'-':value[index],key={key:character,code:character==='/'?'Slash':character===','?'Comma':character==='.'?'Period':character==='-'?'Minus':`Digit${character}`,windowsVirtualKeyCode:character==='/'?191:character===','?188:character==='.'?190:character==='-'?189:character.charCodeAt(0)};
    expect(command.mock.calls[index*2]).toEqual([{tabId:7},'Input.dispatchKeyEvent',{type:'keyDown',...key,text:character,unmodifiedText:character}]);
    expect(command.mock.calls[index*2+1]).toEqual([{tabId:7},'Input.dispatchKeyEvent',{type:'keyUp',...key}]);
  }
  expect(onDetach).toBeUndefined();
});
it.each(['','alert(1)','1\n2','--1','1-2','1/-2','-2/4','1/0','2/4','1.5.0','9999999999999','1/9999999999999'])('rechaza texto no admitido: %s',async value=>{
  await expect(typeNativeAnswer(7,value,deps)).rejects.toThrow('no admitida');expect(attach).not.toHaveBeenCalled();
});
it('escribe el exponente y vuelve a la base antes de los términos restantes',async()=>{
  await typeNativeAnswer(7,'x^2+7x+10',deps,'quadratic');
  const keys=[
    {key:'x',code:'KeyX',windowsVirtualKeyCode:88},
    {key:'^',code:'Digit6',windowsVirtualKeyCode:54,modifiers:8},
    {key:'2',code:'Digit2',windowsVirtualKeyCode:50},
    {key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39},
    {key:'+',code:'Equal',windowsVirtualKeyCode:187,modifiers:8},
    {key:'7',code:'Digit7',windowsVirtualKeyCode:55},
    {key:'x',code:'KeyX',windowsVirtualKeyCode:88},
    {key:'+',code:'Equal',windowsVirtualKeyCode:187,modifiers:8},
    {key:'1',code:'Digit1',windowsVirtualKeyCode:49},
    {key:'0',code:'Digit0',windowsVirtualKeyCode:48},
  ];
  expect(command.mock.calls.map(([,method,params])=>[method,params])).toEqual(keys.flatMap(key=>[
    ['Input.dispatchKeyEvent',{type:'keyDown',...key,...(key.key==='ArrowRight'?{}:{text:key.key,unmodifiedText:key.key})}],
    ['Input.dispatchKeyEvent',{type:'keyUp',...key}]
  ]));
  expect(deps.guard).toHaveBeenCalledTimes(keys.length);
  expect(detach).toHaveBeenCalledExactlyOnceWith({tabId:7});
});
it('desvincula el teclado si se cancela dentro del exponente',async()=>{
  command.mockImplementation(async(_target,_method,params)=>{
    if(params.type==='keyUp' && params.key==='2')controller.abort();
  });
  await expect(typeNativeAnswer(7,'x^2+7x+10',deps,'quadratic')).rejects.toThrow('cancelada');
  expect(command.mock.calls.filter(([, ,params])=>params.type==='keyDown').map(([, ,params])=>params.key)).toEqual(['x','^','2']);
  expect(detach).toHaveBeenCalledExactlyOnceWith({tabId:7});
});
it('exige autorización para el formato cuadrático',async()=>{
  await expect(typeNativeAnswer(7,'x^2+7x+10',deps)).rejects.toThrow('no admitida');
  expect(attach).not.toHaveBeenCalled();
});
it.each(['12','x^3+7x+10','x^2\n+7x+10','2x^2','x^2/2','x^2;alert(1)'])('rechaza una cuadrática fuera del formato admitido: %s',async value=>{
  await expect(typeNativeAnswer(7,value,deps,'quadratic')).rejects.toThrow('no admitida');
  expect(attach).not.toHaveBeenCalled();
});
it.each([-1,1.5,NaN])('rechaza una pestaña inválida %s',async tabId=>{
  await expect(typeNativeAnswer(tabId,'12',deps)).rejects.toThrow('no admitida');expect(attach).not.toHaveBeenCalled();
});
it('cancelación previa no conecta ni escribe',async()=>{
  controller.abort();await expect(typeNativeAnswer(7,'12',deps)).rejects.toThrow('cancelada');
  expect(attach).not.toHaveBeenCalled();expect(command).not.toHaveBeenCalled();
});
it('cancelación durante attach desconecta la sesión propia sin teclear',async()=>{
  attach.mockImplementation(async()=>{controller.abort();});
  await expect(typeNativeAnswer(7,'12',deps)).rejects.toThrow('cancelada');
  expect(command).not.toHaveBeenCalled();expect(detach).toHaveBeenCalledTimes(1);
});
it('cancelación entre caracteres evita la siguiente tecla',async()=>{
  command.mockImplementation(async(_target, _method,params)=>{if(params.type==='keyUp')controller.abort();});
  await expect(typeNativeAnswer(7,'12',deps)).rejects.toThrow('cancelada');
  expect(command).toHaveBeenCalledTimes(2);expect(detach).toHaveBeenCalledTimes(1);
});
it('un guard del editor que falla detiene el texto antes de emitir teclas',async()=>{
  deps.guard=vi.fn(async()=>{throw Error('El foco cambió.');});
  await expect(typeNativeAnswer(7,'12',deps)).rejects.toThrow('El foco cambió');
  expect(command).not.toHaveBeenCalled();expect(detach).toHaveBeenCalledTimes(1);
});
it('revalida permisos/pestaña antes de emitir keyUp y ante una pérdida desconecta',async()=>{
  command.mockImplementation(async()=>{deps.check=vi.fn(async()=>{throw Error('Permiso revocado');});});
  await expect(typeNativeAnswer(7,'12',deps)).rejects.toThrow('Permiso revocado');
  expect(command).toHaveBeenCalledTimes(1);expect(detach).toHaveBeenCalledTimes(1);
});
it('attach rechazado no desconecta otro depurador ni filtra su mensaje',async()=>{
  attach.mockRejectedValue(Error('PRIVATE_DEBUGGER_DATA'));
  await expect(typeNativeAnswer(7,'12',deps)).rejects.toThrow('Chrome no pudo conectar');
  expect(detach).not.toHaveBeenCalled();expect(command).not.toHaveBeenCalled();expect(onDetach).toBeUndefined();
});
it('fallo al emitir tecla limpia la sesión propia y no reintenta',async()=>{
  command.mockRejectedValue(Error('PRIVATE_PROTOCOL_DATA'));
  await expect(typeNativeAnswer(7,'12',deps)).rejects.toThrow('Chrome no pudo escribir');
  expect(command).toHaveBeenCalledTimes(1);expect(detach).toHaveBeenCalledTimes(1);
});
it('desconexión del usuario impide continuar y no vuelve a conectar',async()=>{
  command.mockImplementation(async()=>{onDetach?.({tabId:7});});
  await expect(typeNativeAnswer(7,'12',deps)).rejects.toThrow('Chrome desconectó');
  expect(command).toHaveBeenCalledTimes(1);expect(attach).toHaveBeenCalledTimes(1);expect(detach).not.toHaveBeenCalled();
});
it('ignora la desconexión de otra pestaña',async()=>{
  command.mockImplementation(async()=>{onDetach?.({tabId:8});});
  await typeNativeAnswer(7,'12',deps);expect(command).toHaveBeenCalledTimes(4);expect(detach).toHaveBeenCalledTimes(1);
});
it('no permite dos escrituras concurrentes en una pestaña',async()=>{
  let finish!:()=>void;let entered!:()=>void;const pending=new Promise<void>(resolve=>{entered=resolve;});
  attach.mockImplementation(()=>new Promise<void>(resolve=>{finish=resolve;entered();}));
  const first=typeNativeAnswer(7,'12',deps);await pending;
  await expect(typeNativeAnswer(7,'12',deps)).rejects.toThrow('Ya hay una escritura');
  finish();await first;expect(attach).toHaveBeenCalledTimes(1);
});
