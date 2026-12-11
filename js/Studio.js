"use strict";

function Studio()
{
    const elements = new Map();
    function $(id)
    {
        if (!elements.has(id))
        {
            elements.set(id,document.getElementById(id));
        }
        return elements.get(id);
    }
    const oUSBTMC = new USBTMC();
    let log = [],isBusy = false,imageURL = null,profile = null;
    let droppedLogEntries = 0,liveFrames = 0;
    const logElement = $("log");
    const LOG_LIMIT = 1500;
    const connectedControls = document.querySelectorAll("[data-connected]");
    const record = (direction,message) =>
    {
        const line = {time:new Date().toISOString(),direction,message:String(message)};
        log.push(line);
        // A live display can generate thousands of USB diagnostics.
        if (log.length>LOG_LIMIT)
        {
            const removed = log.splice(0,250);
            droppedLogEntries += removed.length;
            logElement.textContent = log.map(entry => entry.time.slice(11,23)+" "+entry.direction+"  "+entry.message+"\n").join("");
        }
        else
        {
            logElement.textContent += line.time.slice(11,23)+" "+direction+"  "+line.message+"\n";
        }
        logElement.scrollTop = logElement.scrollHeight;
    };
    const oSCPI = new SCPI(oUSBTMC,record);
    const oRigolDS1000Z = new RigolDS1000Z(oSCPI);
    const oLiveRefresh = new LiveRefresh(
    {
        capture:() => act(() => updateScreen("PNG",true)),
        canCapture:() => oUSBTMC.connected && !isBusy,
        onChange:(running,reason) =>
        {
            $("liveToggle").textContent = running ? "Pause live refresh":"Start live refresh";
            $("liveToggle").setAttribute("aria-pressed",String(running));
            $("liveStatus").textContent = running ? "Live refresh on — waiting for frame":(reason || "Paused")+" — "+liveFrames+" live frames";
            record("INFO",running ? "Live refresh started":"Live refresh "+(reason || "paused"));
            refresh();
        }
    });
    function refresh()
    {
        $("connect").disabled = isBusy || oUSBTMC.connected;
        $("disconnect").disabled = isBusy || !oUSBTMC.connected;
        for (const el of connectedControls)
        {
            el.disabled = isBusy || !oUSBTMC.connected;
        }
        $("load").disabled = isBusy;
        $("waveDemo").disabled = isBusy;
        // Pause must remain available while a screenshot is being received.
        $("liveToggle").disabled = !oLiveRefresh.running && (isBusy || !oUSBTMC.connected);
        $("status").textContent = isBusy ? "Working…":oUSBTMC.connected ? "Connected":"Disconnected";
        $("status").dataset.connected = String(oUSBTMC.connected);
    }
    async function act(fn)
    {
        if (isBusy)
        {
            return false;
        }
        isBusy = true;
        refresh();
        try
        {
            await fn();
            return true;
        }
        catch (error)
        {
            record("ERR",error.message || error);
            if (!oUSBTMC.connected)
            {
                $("identity").textContent = "No instrument";
                oLiveRefresh.stop("Disconnected");
            }
            return false;
        }
        finally
        {
            isBusy = false;
            refresh();
        }
    }
    function download(name,blob)
    {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url),2000);
    }
    $("connect").onclick = () => act(async() =>
    {
        const info = await oUSBTMC.connect([{vendorId:0x1ab1,productId:0x0517},{vendorId:0x1ab1}]);
        record("USB",JSON.stringify(info));
        $("identity").textContent = info.product || "RIGOL";
        // Identification is explicit: a failed read must not silently imply success.
    });
    $("disconnect").onclick = () => act(async() =>
    {
        oLiveRefresh.stop("Disconnected");
        await oUSBTMC.disconnect();
        $("identity").textContent = "No instrument";
        record("USB","Disconnected");
    });
    $("execute").onclick = () => act(async() =>
    {
        const result = await oSCPI.execute($("command").value);
        if (result instanceof Uint8Array)
        {
            download("response.bin",new Blob([result]));
        }
        if ($("command").value.trim().toUpperCase() === "*IDN?" && typeof result === "string")
        {
            $("identity").textContent = result;
        }
    });
    $("command").onkeydown = e =>
    {
        if (e.key === "Enter" && !$("execute").disabled)
        {
            e.preventDefault();
            $("execute").click();
        }
    };
    for (const button of document.querySelectorAll("[data-command]"))
    {
        button.onclick = () =>
        {
            $("command").value = button.dataset.command;
            $("execute").click();
        };
    }
    $("runScript").onclick = () => act(async() =>
    {
        const lines = $("script").value.split(/\r?\n/);
        if (!confirm("Execute the displayed SCPI script? It may change instrument settings."))
        {
            return;
        }
        await oSCPI.script(lines);
        record("INFO","Script complete (check instrument errors separately)");
    });
    $("load").onclick = () => $("file").click();
    $("file").onchange = () => act(async() =>
    {
        const file = $("file").files[0];
        if (!file)
        {
            return;
        }
        try
        {
            const data = await file.text();
            if (file.name.toLowerCase().endsWith(".json"))
            {
                const p = JSON.parse(data);
                if (!Array.isArray(p.commands) || !p.commands.every(x => typeof x === "string") || (p.measurements !== undefined && (!Array.isArray(p.measurements) || !p.measurements.every(x => typeof x === "string"))))
                {
                    throw new Error("Profile requires commands and optional measurements string arrays");
                }
                const lines = [...p.commands,...(p.measurements || [])];
                if (lines.some(x => /[\r\n]/.test(x)))
                {
                    throw new Error("Profile entries must be single-line SCPI messages");
                }
                profile = {name:String(p.name || file.name),description:String(p.description || "")};
                $("profile").textContent = profile.name+" — "+profile.description;
                $("script").value = lines.join("\n");
                if (p.capture?.screenshot || p.capture?.waveform)
                {
                    record("INFO","Capture flags not executed automatically; use Capture PNG manually. Use Acquire waveform manually.");
                }
            }
            else
            {
                $("script").value = data;
                profile = null;
                $("profile").textContent = file.name;
            }
            record("INFO","Loaded "+file.name+"; review before execution");
        }
        finally
        {
            $("file").value = "";
        }
    });
    async function updateScreen(format,isLive = false)
    {
        const started = performance.now();
        $("saveRaw").hidden = true;
        $("screenStatus").textContent = "Capturing "+format+"…";
        let candidate;
        try
        {
            const blob = await oRigolDS1000Z.screenshot(format);
            candidate = URL.createObjectURL(blob);
            const image = new Image();
            image.src = candidate;
            await image.decode();
            // Commit only a fully decoded frame. Keep the previous frame on failure.
            const previous = imageURL;
            imageURL = candidate;
            $("screen").src = imageURL;
            $("screen").hidden = false;
            $("screenPlaceholder").hidden = true;
            $("savePNG").href = imageURL;
            $("savePNG").download = format === "PNG" ? "rigol-screen.png":"rigol-screen.bmp";
            $("savePNG").textContent = format === "PNG" ? "Download PNG":"Download BMP";
            $("savePNG").hidden = false;
            if (previous)
            {
                URL.revokeObjectURL(previous);
            }
            const elapsed = Math.round(performance.now()-started);
            $("screenStatus").textContent = format+" — "+image.naturalWidth+" × "+
            image.naturalHeight+" | "+elapsed+" ms | "+new Date().toLocaleTimeString();
            if (isLive)
            {
                liveFrames++;
                if (oLiveRefresh.running)
                {
                    $("liveStatus").textContent = "Live refresh on — "+liveFrames+" frames | last capture "+elapsed+" ms";
                }
                else
                {
                    $("liveStatus").textContent = "Paused — "+liveFrames+" live frames";
                }
            }
        }
        catch (error)
        {
            if (candidate && candidate !== imageURL)
            {
                URL.revokeObjectURL(candidate);
            }
            $("screenStatus").textContent = error.message+(imageURL ? " — last valid frame retained":"");
            throw error;
        }
        finally
        {
            if (oRigolDS1000Z.lastScreenshotBytes)
            {
                const raw = oRigolDS1000Z.lastScreenshotBytes;
                $("saveRaw").hidden = false;
                $("saveRaw").onclick = () => download("rigol-raw-"+format.toLowerCase()+".bin",new Blob([raw]));
            }
        }
    }
    function captureScreen(format)
    {
        return act(() => updateScreen(format));
    }
    function acquisitionCommand(command)
    {
        return act(async() =>
        {
            await oSCPI.execute(command);
            // A single acquisition may still be waiting for its trigger.
            if (!oLiveRefresh.running)
            {
                await updateScreen("PNG");
            }
        });
    }
    $("capture").onclick = () => captureScreen("PNG");
    $("captureBMP").onclick = () => captureScreen("BMP24");
    $("scopeRun").onclick = () => acquisitionCommand(":RUN");
    $("scopeStop").onclick = () => acquisitionCommand(":STOP");
    $("scopeSingle").onclick = () => acquisitionCommand(":SING");
    $("liveToggle").onclick = () =>
    {
        if (oLiveRefresh.running)
        {
            oLiveRefresh.stop();
        }
        else if (oUSBTMC.connected && !isBusy)
        {
            liveFrames = 0;
            oLiveRefresh.start();
        }
    };
    $("liveInterval").onchange = () => oLiveRefresh.setInterval(Number($("liveInterval").value));
    const oWaveformView = new WaveformView($("waveCanvas"),$("waveCursor"));
    let currentWave = null, isSimulated = false;
    function showWave(w,demo = false)
    {
        currentWave = w;
        isSimulated = demo;
        $("waveZoom").value = 1;
        $("wavePan").value = .5;
        $("waveMeta").textContent = (demo ? "SIMULATED — ":"Instrument capture — ")+"CH"+w.channel+" | "+w.time.length+" samples | "+(w.preamble.dx*1e6).toPrecision(5)+" µs/sample | "+w.capturedAt;
        const s = statistics(w);
        $("waveStats").textContent = Object.entries(s).map(([k,v]) => k.toUpperCase()+" "+v.toPrecision(5)+" V").join("  |  ");
        $("waveCSV").disabled = false;
        oWaveformView.setWave(w);
    }
    $("waveCapture").onclick = () => act(async() =>
    {
        showWave(await oRigolDS1000Z.waveform(Number($("waveChannel").value)));
        record("INFO","Waveform captured");
    });
    $("waveDemo").onclick = () => act(async() =>
    {
        const p = parsePreamble("0,0,1200,1,0.00001,-0.006,0,0.02,0,128");
        const raw = Uint8Array.from({length:1200},(_,i) => Math.round(128+75*Math.sin(2*Math.PI*750*i*p.dx)));
        showWave(decodeWaveform(raw,p,Number($("waveChannel").value)),true);
    });
    for (const id of ["waveZoom","wavePan"])
    {
        $(id).oninput = () => oWaveformView.setView(Number($("waveZoom").value),Number($("wavePan").value));
    }
    $("waveCSV").onclick = () =>
    {
        if (currentWave)
        {
            download((isSimulated ? "demo-":"")+"CH"+currentWave.channel+"-waveform.csv",new Blob([waveformCSV(currentWave)],{type:"text/csv"}));
        }
    };
    $("clear").onclick = () =>
    {
        log = [];
        droppedLogEntries = 0;
        logElement.textContent = "";
    };
    $("export").onclick = () => download("oscilloscope-log.json",new Blob([JSON.stringify({profile,identity:$("identity").textContent,droppedLogEntries,entries:log},null,2)],{type:"application/json"}));
    navigator.usb?.addEventListener("disconnect",event =>
    {
        if (event.device === oUSBTMC.device)
        {
            oUSBTMC.device = null;
            oLiveRefresh.stop("Instrument unplugged");
            record("USB","Instrument unplugged");
            $("identity").textContent = "No instrument";
            refresh();
        }
    });
    if (!navigator.usb || !globalThis.isSecureContext)
    {
        record("INFO","WebUSB unavailable. Open in Chrome or Edge; if local-file WebUSB is unavailable, use localhost or HTTPS.");
    }
    refresh();
}

var oStudio = new Studio();
