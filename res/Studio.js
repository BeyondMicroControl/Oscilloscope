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
    function record(direction,message)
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
    }
    const oSCPI = new SCPI(oUSBTMC,record);
    const oRegistry = new InstrumentRegistry();
    registerRigolDS1000Z(oRegistry);
    let oInstrument = null;
    let instrumentIdentity = null;
    let driverId = null;
    const emptyCapabilities = {"channels":[],"waveform":false,"screenshotFormats":[],"liveScreenshot":false,"acquisition":[]};
    let capabilities = emptyCapabilities;
    let quickCommands = {};
    const quickControls = document.querySelectorAll("[data-quick]");

    function selectChannels(channels)
    {
        const select = $("waveChannel");
        const selected = Number(select.value);
        const options = channels.length ? channels : [1,2];
        select.replaceChildren();
        for (const channel of options)
        {
            const option = document.createElement("option");
            option.value = String(channel);
            option.textContent = "CH"+channel;
            select.appendChild(option);
        }
        select.value = String(options.includes(selected) ? selected : options[0]);
    }

    function resetInstrument()
    {
        oInstrument = null;
        instrumentIdentity = null;
        driverId = null;
        capabilities = emptyCapabilities;
        quickCommands = {};
        $("driverStatus").textContent = "USBTMC · direct browser connection";
        $("waveHint").textContent = "Connect a supported instrument to acquire waveforms, or use the offline demo.";
        selectChannels([]);
    }

    function clearCaptures()
    {
        if (imageURL)
        {
            URL.revokeObjectURL(imageURL);
            imageURL = null;
        }
        $("screen").removeAttribute("src");
        $("screen").hidden = true;
        $("screenPlaceholder").hidden = false;
        $("savePNG").hidden = true;
        $("savePNG").removeAttribute("href");
        $("saveRaw").hidden = true;
        $("saveRaw").onclick = null;
        $("screenStatus").textContent = "No capture yet.";
        currentWave = null;
        $("waveCSV").disabled = true;
        $("waveMeta").textContent = "No waveform acquired.";
        $("waveStats").textContent = "";
        $("waveCursor").textContent = "";
        oWaveformView.setWave(null);
    }

    function selectInstrument(response)
    {
        // Do not infer a supported driver from USB vendor ID alone.
        let selection;
        try
        {
            selection = oRegistry.select(response,oSCPI);
        }
        catch (error)
        {
            oLiveRefresh.stop("Unrecognized instrument");
            resetInstrument();
            $("identity").textContent = String(response);
            $("driverStatus").textContent = "Unrecognized identification · manual SCPI only";
            record("WARN",error.message);
            return;
        }
        if (instrumentIdentity?.raw === selection.identity.raw)
        {
            return;
        }
        oLiveRefresh.stop("Instrument changed");
        clearCaptures();
        instrumentIdentity = selection.identity;
        driverId = selection.driverId;
        oInstrument = selection.instrument;
        capabilities = oInstrument ? oInstrument.getCapabilities() : emptyCapabilities;
        quickCommands = oInstrument ? oInstrument.getQuickCommands() : {};
        $("identity").textContent = instrumentIdentity.raw;
        $("driverStatus").textContent = oInstrument ? "Driver: "+driverId : "No supported driver · manual SCPI only";
        $("waveHint").textContent = oInstrument && capabilities.waveform ?
            capabilities.waveformDescription+" Stop acquisition for a stable capture if needed." :
            "Waveform acquisition is unavailable for this instrument. Offline demo remains available.";
        selectChannels(capabilities.channels);
        record("INFO",oInstrument ? "Selected driver "+driverId : "Unrecognized model; manual SCPI only");
    }

    const oLiveRefresh = new LiveRefresh({
        capture:() => act(() => updateScreen("PNG",true)),
        canCapture:() => oUSBTMC.connected && capabilities.liveScreenshot && capabilities.screenshotFormats.includes("PNG") && !isBusy,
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
            const available = (!el.dataset.format || capabilities.screenshotFormats.includes(el.dataset.format)) &&
                (!el.dataset.acquisition || capabilities.acquisition.includes(el.dataset.acquisition)) &&
                (!el.hasAttribute("data-waveform") || capabilities.waveform) &&
                (!el.dataset.quick || Boolean(quickCommands[el.dataset.quick]));
            el.disabled = isBusy || !oUSBTMC.connected || !available;
            if (el.dataset.quick)
            {
                el.hidden = !available;
            }
        }
        $("load").disabled = isBusy;
        $("waveDemo").disabled = isBusy;
        // Pause must remain available while a screenshot is being received.
        $("liveToggle").disabled = !oLiveRefresh.running && (isBusy || !oUSBTMC.connected || !capabilities.liveScreenshot || !capabilities.screenshotFormats.includes("PNG"));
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
                resetInstrument();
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
        resetInstrument();
        clearCaptures();
        const info = await oUSBTMC.connect(oRegistry.getUSBFilters());
        record("USB",JSON.stringify(info));
        $("identity").textContent = info.product || "USBTMC instrument";
        // The only automatic SCPI command is the standard identification query.
        selectInstrument(await oSCPI.execute("*IDN?"));
    });
    $("disconnect").onclick = () => act(async() =>
    {
        oLiveRefresh.stop("Disconnected");
        await oUSBTMC.disconnect();
        resetInstrument();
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
            selectInstrument(result);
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
    for (const button of quickControls)
    {
        button.onclick = () =>
        {
            const command = quickCommands[button.dataset.quick];
            if (command)
            {
                $("command").value = command;
                $("execute").click();
            }
        };
    }
    $("runScript").onclick = () => act(async() =>
    {
        const lines = $("script").value.split(/\r?\n/);
        if (!confirm("Execute the displayed SCPI script? It may change instrument settings."))
        {
            return;
        }
        const results = await oSCPI.script(lines);
        for (const result of results)
        {
            if (result.command.toUpperCase() === "*IDN?" && typeof result.response === "string")
            {
                selectInstrument(result.response);
            }
        }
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
        const instrument = oInstrument;
        if (!instrument || !capabilities.screenshotFormats.includes(format))
        {
            throw new Error("Screenshot format unavailable for this instrument");
        }
        const started = performance.now();
        $("saveRaw").hidden = true;
        $("screenStatus").textContent = "Capturing "+format+"…";
        let candidate;
        try
        {
            const blob = await instrument.getScreenshot(format);
            candidate = URL.createObjectURL(blob);
            const image = new Image();
            image.src = candidate;
            await image.decode();
            if (!oUSBTMC.connected || oInstrument !== instrument)
            {
                throw new Error("Instrument disconnected during capture");
            }
            // Commit only a fully decoded frame. Keep the previous frame on failure.
            const previous = imageURL;
            imageURL = candidate;
            $("screen").src = imageURL;
            $("screen").hidden = false;
            $("screenPlaceholder").hidden = true;
            $("savePNG").href = imageURL;
            $("savePNG").download = format === "PNG" ? "oscilloscope-screen.png":"oscilloscope-screen.bmp";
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
            const raw = instrument.getRawScreenshot();
            if (raw && oInstrument === instrument)
            {
                $("saveRaw").hidden = false;
                $("saveRaw").onclick = () => download("oscilloscope-raw-"+format.toLowerCase()+".bin",new Blob([raw]));
            }
        }
    }
    function captureScreen(format)
    {
        return act(() => updateScreen(format));
    }
    function acquisitionCommand(action)
    {
        return act(async() =>
        {
            if (!oInstrument || !capabilities.acquisition.includes(action))
            {
                throw new Error("Acquisition control unavailable for this instrument");
            }
            await oInstrument[action]();
            // A single acquisition may still be waiting for its trigger.
            if (!oLiveRefresh.running && capabilities.screenshotFormats.includes("PNG"))
            {
                await updateScreen("PNG");
            }
        });
    }
    $("capture").onclick = () => captureScreen("PNG");
    $("captureBMP").onclick = () => captureScreen("BMP");
    $("scopeRun").onclick = () => acquisitionCommand("run");
    $("scopeStop").onclick = () => acquisitionCommand("stop");
    $("scopeSingle").onclick = () => acquisitionCommand("single");
    $("liveToggle").onclick = () =>
    {
        if (oLiveRefresh.running)
        {
            oLiveRefresh.stop();
        }
        else if (oUSBTMC.connected && !isBusy && capabilities.liveScreenshot && capabilities.screenshotFormats.includes("PNG"))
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
        $("waveMeta").textContent = (demo ? "SIMULATED — ":"Instrument capture — ")+"CH"+w.channel+" | "+w.time.length+" samples | "+(w.sampleInterval*1e6).toPrecision(5)+" µs/sample | "+w.capturedAt;
        const s = statistics(w);
        $("waveStats").textContent = Object.entries(s).map(([k,v]) => k.toUpperCase()+" "+v.toPrecision(5)+" V").join("  |  ");
        $("waveCSV").disabled = false;
        oWaveformView.setWave(w);
    }
    $("waveCapture").onclick = () => act(async() =>
    {
        if (!oInstrument || !capabilities.waveform)
        {
            throw new Error("Waveform acquisition unavailable for this instrument");
        }
        const instrument = oInstrument;
        const wave = await instrument.getWaveform(Number($("waveChannel").value));
        if (oInstrument !== instrument || !oUSBTMC.connected)
        {
            throw new Error("Instrument disconnected during acquisition");
        }
        showWave(wave);
        record("INFO","Waveform captured");
    });
    $("waveDemo").onclick = () => act(async() =>
    {
        const sampleInterval = 0.00001;
        const voltageResolution = 0.02;
        const raw = Uint8Array.from({length:1200},(_,i) => Math.round(128+75*Math.sin(2*Math.PI*750*i*sampleInterval)));
        const time = Float64Array.from(raw,(_,i) => i*sampleInterval-0.006);
        const voltage = Float64Array.from(raw,value => (value-128)*voltageResolution);
        showWave({
            channel: Number($("waveChannel").value),
            time, voltage, raw, sampleInterval, voltageResolution,
            capturedAt: new Date().toISOString()
        },true);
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
    $("export").onclick = () => download("oscilloscope-log.json",new Blob([JSON.stringify({profile,identity:$("identity").textContent,driverId,droppedLogEntries,entries:log},null,2)],{type:"application/json"}));
    navigator.usb?.addEventListener("disconnect",event =>
    {
        if (event.device === oUSBTMC.device)
        {
            oUSBTMC.device = null;
            oLiveRefresh.stop("Instrument unplugged");
            resetInstrument();
            record("USB","Instrument unplugged");
            $("identity").textContent = "No instrument";
            refresh();
        }
    });
    if (!navigator.usb || !globalThis.isSecureContext)
    {
        record("INFO","WebUSB unavailable. Use a WebUSB-capable browser and allow USB access; offline demo remains available.");
    }
    resetInstrument();
    try
    {
        const oURL = new StudioURL();
        const args = oURL.parse(window.location.href);
        if (args.script !== undefined)
        {
            $("script").value = args.script;
            $("profile").textContent = "URI-staged protocol "+(args.step || "")+" "+(args.name || "")+" — review before execution";
            record("INFO","URI script staged; no commands executed.");
        }
        if (args.interval !== undefined)
        {
            $("liveInterval").value = args.interval;
            oLiveRefresh.setInterval(Number(args.interval));
        }
        if (args.channel !== undefined)
        {
            if (["1","2"].includes(args.channel))$("waveChannel").value = args.channel;
            else record("WARN","Requested channel is not available in the offline demo; select after connection.");
        }
    }
    catch (error)
    {
        record("WARN","URI arguments rejected: "+error.message);
    }
    refresh();
}

var oStudio = new Studio();
