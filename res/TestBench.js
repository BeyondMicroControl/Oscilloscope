"use strict";

function TestBench()
{
    const oSession = new DiagnosticSession();
    const oFiles = new DiagnosticFiles();
    const $ = id => document.getElementById(id);
    let stepIndex = 0, finding = null, fileHandle = null, fileName = "diagnostic-session.json";
    let dirty = false, busy = false, draftDirty = false;
    const inputs = new Map();

    function status(message) { $("status").textContent = message; }
    function step() { return oSession.document.steps[stepIndex]; }

    function element(tag,text,parent,className)
    {
        const node = document.createElement(tag);
        if (text !== null)node.textContent = text;
        if (className)node.className = className;
        parent.appendChild(node);
        return node;
    }

    function updateButtons()
    {
        $("workspace").inert = busy;
        $("openSession").disabled = busy;
        $("saveSession").disabled = busy || !oSession.document;
        $("saveCopy").disabled = busy || !oSession.document;
        $("recordNext").disabled = busy;
        $("attach").disabled = busy;
        $("previous").disabled = busy || stepIndex === 0;
        $("next").disabled = busy || !oSession.document || stepIndex >= oSession.document.steps.length-1;
        $("stepSelect").disabled = busy;
        $("recordNext").textContent = oSession.document && stepIndex === oSession.document.steps.length-1 ? "Record findings" : "Record findings & next";
    }

    function markChanged()
    {
        dirty = true;
        draftDirty = true;
    }

    function updateProgress()
    {
        const doc = oSession.document;
        const completed = doc.findings.filter(item => item.status !== "planned").length;
        $("progress").textContent = "Step "+(stepIndex+1)+" of "+doc.steps.length+" · "+completed+" recorded";
        $("stepSelect").replaceChildren();
        for (const item of doc.steps)
        {
            const result = doc.findings.find(entry => entry.stepId === item.id);
            const option = element("option",item.title+" — "+(result?.status || "planned"),$("stepSelect"));
            option.value = item.id;
        }
        $("stepSelect").value = step().id;
        updateButtons();
    }

    function renderImages()
    {
        const doc = oSession.document;
        const selected = $("imageSelect").value;
        const referenced = new Set(step().imageIds);
        for (const connection of step().connections)
        {
            for (const pointId of [connection.pointId,connection.referenceId])
            {
                const point = doc.annotations.find(item => item.id === pointId);
                if (point)referenced.add(point.imageId);
            }
        }
        $("imageSelect").replaceChildren();
        const ordered = [...doc.images.filter(image => referenced.has(image.id)),...doc.images.filter(image => !referenced.has(image.id))];
        for (const image of ordered)
        {
            const option = element("option",(referenced.has(image.id) ? "Step: " : "")+image.label,$("imageSelect"));
            option.value = image.id;
        }
        $("imageSelect").value = referenced.has(selected) ? selected : ordered[0]?.id || "";
        $("imageSelect").hidden = !ordered.length;
        renderPhoto();
    }

    function renderPhoto()
    {
        const doc = oSession.document;
        const image = doc.images.find(item => item.id === $("imageSelect").value);
        $("board").hidden = !image;
        $("placeholder").hidden = Boolean(image);
        $("markers").replaceChildren();
        $("pointList").replaceChildren();
        $("imageNotes").textContent = image ? image.view+" · "+image.kind : "";
        if (!image)
        {
            $("photo").removeAttribute("src");
            return;
        }
        $("photo").src = image.data;
        $("photo").alt = image.label;
        const active = new Set(step().connections.flatMap(connection => [connection.pointId,connection.referenceId]));
        for (const annotation of doc.annotations.filter(item => item.imageId === image.id))
        {
            const related = active.has(annotation.id);
            const marker = element("div",annotation.id,$("markers"),annotation.shape === "rect" ? "board-region" : "board-marker");
            marker.style.left = 100*annotation.x+"%";
            marker.style.top = 100*annotation.y+"%";
            marker.title = annotation.label;
            if (annotation.shape === "rect")
            {
                marker.style.width = 100*annotation.width+"%";
                marker.style.height = 100*annotation.height+"%";
            }
            if (related)marker.classList.add("active-point");
            element("p",(related ? "► " : "")+annotation.id+" — "+annotation.label+
                (annotation.notes ? " · "+annotation.notes : ""),$("pointList"),related ? "active-annotation" : "hint");
        }
        $("markers").hidden = !$("overlay").checked;
    }

    function renderEquipment()
    {
        const doc = oSession.document;
        const current = step();
        const ids = new Set([...current.equipmentIds,...current.connections.flatMap(connection => [connection.toolId,connection.accessoryId]).filter(Boolean)]);
        $("equipment").replaceChildren();
        $("connections").replaceChildren();
        function toolName(id)
        {
            return doc.equipment.items.find(item => item.id === id)?.label || "Not specified";
        }
        function pointName(id)
        {
            const point = doc.annotations.find(item => item.id === id);
            return point ? point.id+" — "+point.label : "";
        }
        if (!ids.size)element("p","No equipment assigned.",$("equipment"),"hint");
        for (const id of ids)
        {
            const item = doc.equipment.items.find(entry => entry.id === id);
            const details = element("details",null,$("equipment"));
            element("summary",item.label+" ("+item.id+")",details);
            element("p",Object.entries(item.specifications || {}).map(([key,value]) => key+": "+(value || "unknown")).join("; "),details,"hint");
            if (item.notes)element("p",item.notes,details,"hint");
        }
        for (const connection of current.connections)
        {
            const card = element("div",null,$("connections"),"binding");
            element("strong",connection.role+" · "+toolName(connection.toolId),card);
            element("p","Signal: "+[pointName(connection.pointId),connection.location].filter(Boolean).join(" · "),card);
            element("p","Reference: "+([pointName(connection.referenceId),connection.referenceLocation].filter(Boolean).join(" · ") || "Not specified — verify"),card);
            if (connection.accessoryId)element("p","Accessory: "+toolName(connection.accessoryId),card);
            if (connection.setup)element("p",connection.setup,card,"story-text");
        }
    }

    function renderEvidence()
    {
        $("evidence").replaceChildren();
        for (const item of finding.evidence)
        {
            const row = element("div",null,$("evidence"),"evidence-row");
            element("span",item.name,row);
            const link = element("a","Download",row);
            link.href = item.data;
            link.download = item.name;
            const remove = element("button","Remove",row,"secondary");
            remove.onclick = () =>
            {
                if (busy)return;
                finding.evidence = finding.evidence.filter(entry => entry.id !== item.id);
                markChanged();
                renderEvidence();
            };
        }
    }

    function renderStep()
    {
        const current = step();
        finding = oSession.getFinding(current.id);
        draftDirty = false;
        $("stepTitle").textContent = current.title;
        $("objective").textContent = current.objective;
        $("powerState").textContent = "Power state: "+(current.powerState || "Not specified — verify");
        $("safety").textContent = current.safety;
        $("expected").textContent = current.expected;
        $("notes").value = finding.notes;
        $("findingStatus").value = finding.status;
        $("scopePanel").hidden = !current.scope;
        $("scopeScript").textContent = current.scope?.script || "";
        $("actions").replaceChildren();
        for (const action of current.actions)
        {
            const label = element("label",null,$("actions"),"inline-check");
            const input = element("input",null,label);
            input.type = "checkbox";
            input.checked = finding.completedActions.includes(action.id);
            element("span",action.text,label);
            input.onchange = () =>
            {
                finding.completedActions = finding.completedActions.filter(value => value !== action.id);
                if (input.checked)finding.completedActions.push(action.id);
                markChanged();
            };
        }
        $("measurements").replaceChildren();
        inputs.clear();
        for (const measurement of current.measurements)
        {
            const wrapper = element("div",null,$("measurements"),"measurement-field");
            const label = element("label",measurement.label+(measurement.unit ? " ("+measurement.unit+")" : ""),wrapper);
            const input = element("input",null,label);
            input.type = measurement.type === "number" ? "number" : "text";
            if (measurement.type === "number")input.step = "any";
            else input.maxLength = 4000;
            const reading = finding.readings.find(item => item.measurementId === measurement.id);
            input.value = reading?.value ?? "";
            input.oninput = markChanged;
            if (measurement.expected)element("p","Expected: "+measurement.expected,wrapper,"hint");
            inputs.set(measurement.id,input);
        }
        if (!current.measurements.length)element("p","Record observations in the findings field.",$("measurements"),"hint");
        renderEquipment();
        renderImages();
        renderEvidence();
        updateProgress();
    }

    function commitFinding()
    {
        if (!oSession.document || !draftDirty)return;
        const current = step();
        const readings = [];
        for (const measurement of current.measurements)
        {
            const input = inputs.get(measurement.id);
            if (input.validity?.badInput)throw new Error("Invalid number: "+measurement.label);
            if (input.value.trim() === "")continue;
            const value = measurement.type === "number" ? Number(input.value) : input.value;
            const previous = finding.readings.find(item => item.measurementId === measurement.id);
            readings.push({...previous,measurementId:measurement.id,value});
        }
        const candidate = {...finding,status:$("findingStatus").value,notes:$("notes").value,readings};
        oSession.saveFinding(candidate);
        finding = oSession.getFinding(current.id);
        draftDirty = false;
    }

    function navigate(index)
    {
        if (busy || index < 0 || index >= oSession.document.steps.length)return;
        try
        {
            commitFinding();
            stepIndex = index;
            renderStep();
        }
        catch (error) { status(error.message); }
    }

    async function loadFile(file,handle = null)
    {
        if (!file || file.size > 64000000)throw new Error("Select a session JSON under 64 MB");
        const oCandidate = new DiagnosticSession();
        oCandidate.replace(JSON.parse(await file.text()));
        for (const image of oCandidate.document.images)
        {
            const decoded = new Image();
            decoded.src = image.data;
            await decoded.decode();
            if (!decoded.naturalWidth || !decoded.naturalHeight || decoded.naturalWidth*decoded.naturalHeight > 40000000)
            {
                throw new Error("Invalid or oversized PCB image: "+image.label);
            }
        }
        oSession.replace(oCandidate.export());
        fileHandle = handle;
        fileName = file.name;
        dirty = false;
        showSession();
        status("Session loaded. Follow the storyboard and record actual findings.");
    }

    function showSession()
    {
        const firstPending = oSession.document.steps.findIndex(item =>
            !oSession.document.findings.some(result => result.stepId === item.id && result.status !== "planned"));
        stepIndex = firstPending < 0 ? 0 : firstPending;
        $("sessionTitle").textContent = oSession.document.title;
        $("briefing").textContent = oSession.document.briefing;
        $("workspace").hidden = false;
        renderStep();
    }

    $("openSession").onclick = async() =>
    {
        if (dirty && !confirm("Open another session without saving current findings?"))return;
        if (typeof window.showOpenFilePicker !== "function")
        {
            $("sessionFile").click();
            return;
        }
        busy = true;
        updateButtons();
        try
        {
            const [handle] = await window.showOpenFilePicker({multiple:false,types:[{description:"Diagnostic session",accept:{"application/json":[".json"]}}]});
            await loadFile(await handle.getFile(),handle);
        }
        catch (error)
        {
            if (error.name === "SecurityError" || error.name === "NotSupportedError")
            {
                $("sessionFile").click();
            }
            else if (error.name !== "AbortError")status(error.message);
        }
        finally { busy = false; updateButtons(); }
    };

    $("sessionFile").onchange = async() =>
    {
        busy = true;
        updateButtons();
        try { await loadFile($("sessionFile").files[0]); }
        catch (error) { status(error.message); }
        finally { $("sessionFile").value = ""; busy = false; updateButtons(); }
    };

    async function save(copy)
    {
        if (busy || !oSession.document)return;
        busy = true;
        updateButtons();
        try
        {
            commitFinding();
            const content = JSON.stringify(oSession.export(),null,2);
            if (new Blob([content]).size > 64000000)throw new Error("Export exceeds 64 MB");
            if (!copy && fileHandle)
            {
                const writable = await fileHandle.createWritable();
                try
                {
                    await writable.write(content);
                    await writable.close();
                }
                catch (error)
                {
                    await writable.abort().catch(() => {});
                    throw error;
                }
                dirty = false;
                status("Updated the original session file.");
            }
            else
            {
                oFiles.download(fileName,content);
                status("Session download requested. Save it in data/ and replace the old copy if desired.");
                // A download cannot confirm that a file has been persisted.
            }
            updateProgress();
        }
        catch (error) { status(error.message+" — use Download copy if direct writing is unavailable."); }
        finally { busy = false; updateButtons(); }
    }

    $("saveSession").onclick = () => save(false);
    $("saveCopy").onclick = () => save(true);
    $("previous").onclick = () => navigate(stepIndex-1);
    $("next").onclick = () => navigate(stepIndex+1);
    $("stepSelect").onchange = () => navigate(oSession.document.steps.findIndex(item => item.id === $("stepSelect").value));
    $("notes").oninput = markChanged;
    $("findingStatus").onchange = markChanged;
    $("recordNext").onclick = () =>
    {
        try
        {
            commitFinding();
            if (stepIndex < oSession.document.steps.length-1)navigate(stepIndex+1);
            else { updateProgress(); status("End of storyboard. Save the session to return all findings to AI."); }
        }
        catch (error) { status(error.message); }
    };
    $("imageSelect").onchange = renderPhoto;
    $("overlay").onchange = () => { $("markers").hidden = !$("overlay").checked; };
    $("launchScope").onclick = () =>
    {
        try
        {
            const current = step();
            const oURL = new StudioURL();
            oURL.addURI({name:current.title.slice(0,120),step:current.id,script:current.scope.script,
                channel:current.scope.channel,interval:current.scope.interval});
            window.open("tools/Oscilloscope.html"+oURL.getURI(),"_blank","noopener");
            status("Scope script staged for review. Attach its exported evidence to this step.");
        }
        catch (error) { status(error.message); }
    };
    $("attach").onclick = () => $("evidenceFile").click();
    $("evidenceFile").onchange = async() =>
    {
        const file = $("evidenceFile").files[0];
        if (!file)return;
        busy = true;
        updateButtons();
        try
        {
            if (file.size > 8000000)throw new Error("Evidence must be under 8 MB");
            const types = {png:"image/png",jpg:"image/jpeg",jpeg:"image/jpeg",webp:"image/webp",csv:"text/csv",txt:"text/plain",json:"application/json",bin:"application/octet-stream"};
            const extension = file.name.split(".").at(-1).toLowerCase();
            const type = types[extension];
            if (!type)throw new Error("Unsupported evidence file");
            const data = await new Promise((resolve,reject) =>
            {
                const reader = new FileReader();
                reader.onload = () => resolve(reader.result);
                reader.onerror = () => reject(new Error("Cannot read evidence"));
                reader.readAsDataURL(new Blob([file],{type}));
            });
            if (type.startsWith("image/"))
            {
                const image = new Image();
                image.src = data;
                await image.decode();
                if (image.naturalWidth*image.naturalHeight > 40000000)throw new Error("Evidence image too large");
            }
            commitFinding();
            const candidate = {...finding,evidence:[...finding.evidence,{id:diagnosticId("E",finding.evidence),name:file.name,data,addedAt:new Date().toISOString()}]};
            oSession.saveFinding(candidate);
            finding = oSession.getFinding(step().id);
            dirty = true;
            renderEvidence();
            status("Evidence attached to this step. Save the session to persist it.");
        }
        catch (error) { status(error.message); }
        finally { $("evidenceFile").value = ""; busy = false; updateButtons(); }
    };
    window.addEventListener("beforeunload",event =>
    {
        if (dirty)
        {
            event.preventDefault();
            event.returnValue = "";
        }
    });
    // Retain small URI-staged requests as an optional convenience, not a
    // replacement for a complete AI-authored session.
    try
    {
        const oURL = new StudioURL();
        const args = oURL.parse(window.location.href);
        if (Object.keys(args).length)
        {
            const id = args.step || "M1";
            oSession.replace({
                schema:"vibediagnostics.session.v2",id:"uri-request",title:args.name || "URI diagnostic request",
                briefing:"URI-staged request only; equipment and physical setup have not been verified.",
                equipment:{schema:"oscilloscope.inventory.v1",items:[]},
                images:[],annotations:[],
                steps:[{
                    id,title:args.name || "Review staged request",objective:"Review the proposed measurement before proceeding.",
                    powerState:"Not specified — verify",safety:"Verify actual equipment, circuit and reference points before any physical or instrument operation.",
                    expected:"Record only actual observations.",imageIds:[],equipmentIds:[],connections:[],actions:[],measurements:[],
                    scope:args.script !== undefined ? {script:args.script,channel:args.channel || "1",interval:args.interval || "1000"} : null
                }],
                findings:[]
            });
            dirty = true;
            showSession();
            status("URI request staged. No instrument commands have been executed.");
        }
    }
    catch (error) { status("URI rejected: "+error.message); }
    updateButtons();
}

var oTestBench = new TestBench();
