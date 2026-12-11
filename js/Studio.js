(function (scope)
{
    "use strict";

    const {WaveformView,parsePreamble,decodeWaveform,statistics,waveformCSV} = scope;
    const {USBTMC} = scope;
    const {SCPI} = scope;
    const {RigolDS1000Z,LiveRefresh} = scope;

    function initStudio(){
      const $=id=>document.getElementById(id);
      const transport=new USBTMC();
      let log=[],busy=false,imageURL=null,profile=null;
      let droppedLogEntries=0,liveFrames=0;
      const logElement=$("log");
      const LOG_LIMIT=1500;
      const record=(direction,message)=>{
        const line={time:new Date().toISOString(),direction,message:String(message)};
        log.push(line);
        // A live display can generate thousands of USB diagnostics.
        if(log.length>LOG_LIMIT)
        {
            const removed=log.splice(0,250);
            droppedLogEntries+=removed.length;
            logElement.textContent=log.map(entry=>entry.time.slice(11,23)+" "+entry.direction+"  "+entry.message+"\n").join("");
        }
        else
        {
            logElement.textContent+=line.time.slice(11,23)+" "+direction+"  "+line.message+"\n";
        }
        logElement.scrollTop=logElement.scrollHeight;
      };
      const scpi=new SCPI(transport,record),rigol=new RigolDS1000Z(scpi);
      const live=new LiveRefresh(
      {
          capture:()=>act(()=>updateScreen("PNG",true)),
          canCapture:()=>transport.connected&&!busy,
          onChange:(running,reason)=>
          {
              $("liveToggle").textContent=running?"Pause live refresh":"Start live refresh";
              $("liveToggle").setAttribute("aria-pressed",String(running));
              $("liveStatus").textContent=running?"Live refresh on — waiting for frame":(reason||"Paused")+" — "+liveFrames+" live frames";
              record("INFO",running?"Live refresh started":"Live refresh "+(reason||"paused"));
              refresh();
          }
      });
      function refresh(){
        $("connect").disabled=busy||transport.connected;
        $("disconnect").disabled=busy||!transport.connected;
        for(const el of document.querySelectorAll("[data-connected]"))el.disabled=busy||!transport.connected;
        $("load").disabled=busy;
        $("waveDemo").disabled=busy;
        // Pause must remain available while a screenshot is being received.
        $("liveToggle").disabled=!live.running&&(busy||!transport.connected);
        $("status").textContent=busy?"Working…":transport.connected?"Connected":"Disconnected";
        $("status").dataset.connected=String(transport.connected);
      }
      async function act(fn){
        if(busy)return false;
        busy=true;
        refresh();
        try
        {
            await fn();
            return true;
        }
        catch(error)
        {
            record("ERR",error.message||error);
            if(!transport.connected)
            {
                $("identity").textContent="No instrument";
                live.stop("Disconnected");
            }
            return false;
        }
        finally
        {
            busy=false;
            refresh();
        }
      }
      function download(name,blob){const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);}
      $("connect").onclick=()=>act(async()=>{
        const info=await transport.connect([{vendorId:0x1ab1,productId:0x0517},{vendorId:0x1ab1}]);
        record("USB",JSON.stringify(info));
        $("identity").textContent=info.product||"RIGOL";
        // Identification is explicit: a failed read must not silently imply success.
      });
      $("disconnect").onclick=()=>act(async()=>{live.stop("Disconnected");await transport.disconnect();$("identity").textContent="No instrument";record("USB","Disconnected");});
      $("execute").onclick=()=>act(async()=>{const result=await scpi.execute($("command").value);if(result instanceof Uint8Array)download("response.bin",new Blob([result]));if($("command").value.trim().toUpperCase()==="*IDN?"&&typeof result==="string")$("identity").textContent=result;});
      $("command").onkeydown=e=>{if(e.key==="Enter"&&!$("execute").disabled){e.preventDefault();$("execute").click();}};
      for(const button of document.querySelectorAll("[data-command]"))button.onclick=()=>{$("command").value=button.dataset.command;$("execute").click();};
      $("runScript").onclick=()=>act(async()=>{
        const lines=$("script").value.split(/\r?\n/);
        if(!confirm("Execute the displayed SCPI script? It may change instrument settings."))return;
        await scpi.script(lines);record("INFO","Script complete (check instrument errors separately)");
      });
      $("load").onclick=()=>$("file").click();
      $("file").onchange=()=>act(async()=>{
        const file=$("file").files[0];if(!file)return;
        try{
          const data=await file.text();
          if(file.name.toLowerCase().endsWith(".json")){
            const p=JSON.parse(data);
            if(!Array.isArray(p.commands)||!p.commands.every(x=>typeof x==="string")||(p.measurements!==undefined&&(!Array.isArray(p.measurements)||!p.measurements.every(x=>typeof x==="string"))))throw new Error("Profile requires commands and optional measurements string arrays");
            const lines=[...p.commands,...(p.measurements||[])];
            if(lines.some(x=>/[\r\n]/.test(x)))throw new Error("Profile entries must be single-line SCPI messages");
            profile={name:String(p.name||file.name),description:String(p.description||"")};
            $("profile").textContent=profile.name+" — "+profile.description;
            $("script").value=lines.join("\n");
            if(p.capture?.screenshot||p.capture?.waveform)record("INFO","Capture flags not executed automatically; use Capture PNG manually. Use Acquire waveform manually.");
          }else{$("script").value=data;profile=null;$("profile").textContent=file.name;}
          record("INFO","Loaded "+file.name+"; review before execution");
        }finally{$("file").value="";}
      });
      async function updateScreen(format,isLive=false)
      {
          const started=performance.now();
          $("saveRaw").hidden=true;
          $("screenStatus").textContent="Capturing "+format+"…";
          let candidate;
          try
          {
              const blob=await rigol.screenshot(format);
              candidate=URL.createObjectURL(blob);
              const image=new Image();
              image.src=candidate;
              await image.decode();

              // Commit only a fully decoded frame. Keep the previous frame on failure.
              const previous=imageURL;
              imageURL=candidate;
              $("screen").src=imageURL;
              $("screen").hidden=false;
              $("screenPlaceholder").hidden=true;
              $("savePNG").href=imageURL;
              $("savePNG").download=format==="PNG"?"rigol-screen.png":"rigol-screen.bmp";
              $("savePNG").textContent=format==="PNG"?"Download PNG":"Download BMP";
              $("savePNG").hidden=false;
              if(previous)URL.revokeObjectURL(previous);

              const elapsed=Math.round(performance.now()-started);
              $("screenStatus").textContent=format+" — "+image.naturalWidth+" × "+
                  image.naturalHeight+" | "+elapsed+" ms | "+new Date().toLocaleTimeString();
              if(isLive)
              {
                  liveFrames++;
                  if(live.running)$("liveStatus").textContent="Live refresh on — "+liveFrames+" frames | last capture "+elapsed+" ms";
                  else $("liveStatus").textContent="Paused — "+liveFrames+" live frames";
              }
          }
          catch(error)
          {
              if(candidate&&candidate!==imageURL)URL.revokeObjectURL(candidate);
              $("screenStatus").textContent=error.message+(imageURL?" — last valid frame retained":"");
              throw error;
          }
          finally
          {
              if(rigol.lastScreenshotBytes)
              {
                  const raw=rigol.lastScreenshotBytes;
                  $("saveRaw").hidden=false;
                  $("saveRaw").onclick=()=>download("rigol-raw-"+format.toLowerCase()+".bin",new Blob([raw]));
              }
          }
      }

      function captureScreen(format)
      {
          return act(()=>updateScreen(format));
      }

      function acquisitionCommand(command)
      {
          return act(async()=>
          {
              await scpi.execute(command);
              // A single acquisition may still be waiting for its trigger.
              if(!live.running)await updateScreen("PNG");
          });
      }

      $("capture").onclick=()=>captureScreen("PNG");
      $("captureBMP").onclick=()=>captureScreen("BMP24");
      $("scopeRun").onclick=()=>acquisitionCommand(":RUN");
      $("scopeStop").onclick=()=>acquisitionCommand(":STOP");
      $("scopeSingle").onclick=()=>acquisitionCommand(":SING");
      $("liveToggle").onclick=()=>
      {
          if(live.running)live.stop();
          else if(transport.connected&&!busy)
          {
              liveFrames=0;
              live.start();
          }
      };
      $("liveInterval").onchange=()=>live.setInterval(Number($("liveInterval").value));

      const view=new WaveformView($("waveCanvas"),$("waveCursor"));
      let currentWave=null, simulated=false;
      function showWave(w,demo=false){
        currentWave=w;simulated=demo;
        $("waveZoom").value=1;$("wavePan").value=.5;
        $("waveMeta").textContent=(demo?"SIMULATED — ":"Instrument capture — ")+"CH"+w.channel+" | "+w.time.length+" samples | "+(w.preamble.dx*1e6).toPrecision(5)+" µs/sample | "+w.capturedAt;
        const s=statistics(w);
        $("waveStats").textContent=Object.entries(s).map(([k,v])=>k.toUpperCase()+" "+v.toPrecision(5)+" V").join("  |  ");
        $("waveCSV").disabled=false;view.setWave(w);
      }
      $("waveCapture").onclick=()=>act(async()=>{showWave(await rigol.waveform(Number($("waveChannel").value)));record("INFO","Waveform captured");});
      $("waveDemo").onclick=()=>act(async()=>{
        const p=parsePreamble("0,0,1200,1,0.00001,-0.006,0,0.02,0,128");
        const raw=Uint8Array.from({length:1200},(_,i)=>Math.round(128+75*Math.sin(2*Math.PI*750*i*p.dx)));
        showWave(decodeWaveform(raw,p,Number($("waveChannel").value)),true);
      });
      for(const id of ["waveZoom","wavePan"])$(id).oninput=()=>view.setView(Number($("waveZoom").value),Number($("wavePan").value));
      $("waveCSV").onclick=()=>{if(currentWave)download((simulated?"demo-":"")+"CH"+currentWave.channel+"-waveform.csv",new Blob([waveformCSV(currentWave)],{type:"text/csv"}));};

      $("clear").onclick=()=>{log=[];droppedLogEntries=0;logElement.textContent="";};
      $("export").onclick=()=>download("oscilloscope-log.json",new Blob([JSON.stringify({profile,identity:$("identity").textContent,droppedLogEntries,entries:log},null,2)],{type:"application/json"}));
      navigator.usb?.addEventListener("disconnect",event=>{if(event.device===transport.device){transport.device=null;live.stop("Instrument unplugged");record("USB","Instrument unplugged");$("identity").textContent="No instrument";refresh();}});
      if(!navigator.usb||!globalThis.isSecureContext)record("INFO","WebUSB unavailable. Open in Chrome or Edge; if local-file WebUSB is unavailable, use localhost or HTTPS.");
      refresh();
    }

    initStudio();
})(globalThis.OSCILLOSCOPE);
