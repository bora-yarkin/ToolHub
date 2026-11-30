(() => {
  function storage() {
    const store=Object.create(null);
    Object.defineProperties(store,{
      length:{get:()=>Object.keys(store).length},
      key:{value:index=>Object.keys(store)[index]??null},
      getItem:{value:key=>Object.hasOwn(store,key)?String(store[key]):null},
      setItem:{value:(key,value)=>Object.defineProperty(store,key,{value:String(value),enumerable:true,configurable:true,writable:true})},
      removeItem:{value:key=>delete store[key]},
      clear:{value:()=>Object.keys(store).forEach(key=>delete store[key])}
    });
    return store;
  }
  Object.defineProperties(window,{
    localStorage:{value:storage()},
    sessionStorage:{value:storage()}
  });
})();

(() => {
  const fonts=window.parent.toolhubOfficeFonts;
  if(!fonts?.length) return;
  const urls=new Map();
  const mixingKey=[160,102,214,32,20,150,71,250,149,105,184,80,176,65,73,72];

  function describe(buffer) {
    const view=new DataView(buffer);
    const tag=offset=>view.getUint32(offset);
    const face=tag(0)===0x74746366?tag(12):0;
    const count=view.getUint16(face+4);
    let names;
    let style=0;
    for(let index=0;index<count;index++) {
      const table=face+12+index*16;
      if(tag(table)===0x6e616d65) names=tag(table+8);
      if(tag(table)===0x4f532f32) style=view.getUint16(tag(table+8)+62);
    }
    if(names===undefined) return null;
    const offset=names+view.getUint16(names+4);
    const candidates=[];
    for(let index=0;index<view.getUint16(names+2);index++) {
      const record=names+6+index*12;
      const platform=view.getUint16(record);
      const language=view.getUint16(record+4);
      const nameID=view.getUint16(record+6);
      if((nameID!==1&&nameID!==16)||(platform!==0&&platform!==3)) continue;
      const family=new TextDecoder('utf-16be').decode(new Uint8Array(buffer,
        offset+view.getUint16(record+10),view.getUint16(record+8))).trim();
      if(family) candidates.push({family,rank:(nameID===16?2:0)+(language===0x409?1:0)});
    }
    const name=candidates.sort((a,b)=>b.rank-a.rank)[0]?.family;
    const bold=Boolean(style&32);
    const italic=Boolean(style&513);
    return name?{name,slot:bold?(italic?7:3):(italic?5:1)}:null;
  }

  window.toolhubInstallFonts=()=>{
    for(const buffer of fonts) {
      try {
        const font=describe(buffer);
        if(!font) continue;
        const files=window.__fonts_files;
        const list=window.__fonts_infos;
        const id='toolhub-local-font-'+files.length;
        const data=new Uint8Array(buffer.slice(0));
        for(let index=0;index<Math.min(32,data.length);index++) data[index]^=mixingKey[index%16];
        urls.set(id,URL.createObjectURL(new Blob([data])));
        let info=list.find(entry=>entry[0].toLowerCase()===font.name.toLowerCase());
        if(!info) {
          info=[font.name,-1,-1,-1,-1,-1,-1,-1,-1];
          list.push(info);
        }
        info[font.slot]=files.push(id)-1;
        info[font.slot+1]=0;
      } catch {}
    }
  };

  const open=XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open=function(method,url,...args) {
    const name=String(url).split('/').pop();
    return open.call(this,method,urls.get(name)||url,...args);
  };
  addEventListener('pagehide',()=>urls.forEach(url=>URL.revokeObjectURL(url)),{once:true});
})();
