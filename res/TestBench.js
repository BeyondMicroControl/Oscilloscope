"use strict";

function TestBench()
{
    const oSession = new PCBSession();
    const oFiles = new DiagnosticFiles();
    const oURL = new StudioURL();
    const $ = id => document.getElementById(id);
    const roles = ["CH1","CH2","EXT trigger input","AUX / trigger output","DMM","Logic analyser","Generator","Power supply","Other"];
    const stepFields = ["objective","powerState","expected","safety","observed","script","scopeChannel","scopeInterval"];
    let pointId = null, stepId = null, photoVersion = 0;
    let dirty = false;

    function status(message) { $("status").textContent = message; }

    async function decodedPhoto(data)
    {
        const image = new Image();
        image.src = data;
        await image.decode();
        if (!image.naturalWidth || !image.naturalHeight || image.naturalWidth*image.naturalHeight > 40000000)
        {
            throw new Error("Unsupported photo dimensions (maximum 40 megapixels)");
        }
        return image;
    }

    function syncHeader()
    {
        oSession.title = $("title").value;
        oSession.side = $("side").value;
    }

    function listButton(parent,label,selected,action)
    {
        const button = document.createElement("button");
        button.textContent = label;
        button.setAttribute("aria-pressed",String(selected));
        button.onclick = action;
        parent.appendChild(button);
        return button;
    }

    function renderPoints()
    {
        $("markers").replaceChildren();
        $("pointList").replaceChildren();
        const step = oSession.steps.find(item => item.id === stepId);
        for (const point of oSession.points)
        {
            const marker = listButton($("markers"),point.id,pointId === point.id,() => selectPoint(point));
            marker.className = "board-marker";
            marker.style.left = 100*point.x+"%";
            marker.style.top = 100*point.y+"%";
            marker.title = point.label;
            marker.setAttribute("aria-label",point.id+" "+point.label);
            if (step?.bindings.some(binding => binding.pointId === point.id || binding.referenceId === point.id))
            {
                marker.classList.add("active-point");
            }
            listButton($("pointList"),point.id+" — "+point.label,pointId === point.id,() => selectPoint(point));
        }
    }

    function renderPhoto()
    {
        const hasPhoto = Boolean(oSession.photo);
        $("board").hidden = !hasPhoto;
        $("placeholder").hidden = hasPhoto;
        $("annotated").disabled = !hasPhoto;
        if (hasPhoto)$("photo").src = oSession.photo;
        else $("photo").removeAttribute("src");
        renderPoints();
    }

    function selectPoint(point)
    {
        pointId = point?.id || null;
        $("pointLabel").value = point?.label || "";
        $("pointKind").value = point?.kind || "test point";
        $("pointNotes").value = point?.notes || "";
        $("savePoint").disabled = !point;
        $("removePoint").disabled = !point;
        renderPoints();
    }

    function choices(container,label,values,selected)
    {
        const wrapper = document.createElement("label");
        wrapper.textContent = label;
        const select = document.createElement("select");
        for (const [value,name] of values)
        {
            const option = document.createElement("option");
            option.value = value;
            option.textContent = name;
            select.appendChild(option);
        }
        select.value = selected ?? values[0]?.[0] ?? "";
        wrapper.appendChild(select);
        container.appendChild(wrapper);
        return select;
    }

    function field(container,label,value)
    {
        const wrapper = document.createElement("label");
        wrapper.textContent = label;
        const input = document.createElement("input");
        input.maxLength = 4000;
        input.value = value || "";
        wrapper.appendChild(input);
        container.appendChild(wrapper);
        return input;
    }

    function addBinding(binding = {})
    {
        if ($("bindings").children.length >= 12)
        {
            status("A step can have at most 12 connections.");
            return;
        }
        const row = document.createElement("div");
        row.className = "binding";
        const grid = document.createElement("div");
        grid.className = "tool-fields";
        row.appendChild(grid);
        const pointOptions = [["","Text location / unspecified"],...oSession.points.map(point => [point.id,point.id+" — "+point.label])];
        const toolOptions = [["","Not specified"],...oSession.inventory.items.map(item => [item.id,item.label+" ("+item.id+")"])];
        const role = choices(grid,"Port / instrument function",roles.map(value => [value,value]),binding.role);
        const point = choices(grid,"Signal / tip point",pointOptions,binding.pointId);
        const reference = choices(grid,"Reference / return point",pointOptions,binding.referenceId);
        const location = field(grid,"Signal location in words",binding.location);
        const referenceLocation = field(grid,"Reference location in words",binding.referenceLocation);
        const tool = choices(grid,"Equipment",toolOptions,binding.toolId);
        const accessory = choices(grid,"Probe / accessory",toolOptions,binding.accessoryId);
        const setup = field(grid,"Setup / range / attenuation",binding.setup);
        const details = document.createElement("p");
        details.className = "hint";
        row.appendChild(details);
        function showEquipment()
        {
            details.textContent = [tool.value,accessory.value].filter(Boolean).map(id =>
            {
                const item = oSession.inventory.items.find(entry => entry.id === id);
                if (!item)return "";
                return item.label+" — "+Object.entries(item.specifications).map(([key,value]) => key+": "+(value || "unknown")).join("; ");
            }).join(" | ");
        }
        tool.onchange = showEquipment;
        accessory.onchange = showEquipment;
        showEquipment();
        const remove = document.createElement("button");
        remove.className = "secondary";
        remove.textContent = "Remove connection";
        remove.onclick = () => { row.remove(); dirty = true; };
        row.appendChild(remove);
        row.readBinding = () => ({
            role:role.value,pointId:point.value,referenceId:reference.value,
            location:location.value,referenceLocation:referenceLocation.value,
            toolId:tool.value,accessoryId:accessory.value,setup:setup.value
        });
        $("bindings").appendChild(row);
    }

    function draftBindings()
    {
        return Array.from($("bindings").children,row => row.readBinding());
    }

    function refreshBindings()
    {
        const draft = draftBindings();
        $("bindings").replaceChildren();
        for (const binding of draft)addBinding(binding);
    }

    function renderSteps()
    {
        $("stepList").replaceChildren();
        const index = oSession.steps.findIndex(step => step.id === stepId);
        const measured = oSession.steps.filter(step => step.status === "measured").length;
        $("progress").textContent = measured+" / "+oSession.steps.length+" measured"+(index >= 0 ? " · Selected "+(index+1) : "");
        for (const step of oSession.steps)
        {
            listButton($("stepList"),step.id+" — "+step.title+" · "+step.status,
                stepId === step.id,() => navigate(step));
        }
        $("previous").disabled = index <= 0;
        $("next").disabled = index < 0 || index >= oSession.steps.length-1;
        $("moveUp").disabled = index <= 0;
        $("moveDown").disabled = index < 0 || index >= oSession.steps.length-1;
        renderPoints();
    }

    function selectStep(step)
    {
        stepId = step?.id || null;
        $("stepTitle").value = step?.title || "";
        $("stepStatus").value = step?.status || "planned";
        for (const key of stepFields)
        {
            $(key).value = step?.[key] ?? (key === "scopeChannel" ? "1" : key === "scopeInterval" ? "1000" : "");
        }
        $("bindings").replaceChildren();
        for (const binding of step?.bindings || [])addBinding(binding);
        $("removeStep").disabled = !step;
        $("uri").value = "";
        dirty = false;
        renderSteps();
    }

    function navigate(step)
    {
        if (!dirty || confirm("Discard unsaved measurement edits?"))selectStep(step);
    }

    function inventoryStatus()
    {
        $("inventoryStatus").textContent = oSession.inventory.items.length+" equipment items available for measurement steps.";
    }

    function saveStep()
    {
        const id = stepId || diagnosticId("M",oSession.steps);
        const entry = {id,title:$("stepTitle").value,status:$("stepStatus").value,bindings:draftBindings()};
        for (const key of stepFields)entry[key] = $(key).value;
        const oCandidate = new PCBSession();
        oCandidate.photo = oSession.photo;
        oCandidate.points = oSession.points;
        oCandidate.inventory = oSession.inventory;
        const saved = oCandidate.addStep(entry);
        const index = oSession.steps.findIndex(step => step.id === id);
        if (index >= 0)oSession.steps[index] = saved;
        else oSession.steps.push(saved);
        selectStep(saved);
        status("Step saved. Verify physical connections before performing measurements.");
        return saved;
    }

    function move(delta,reorder)
    {
        const index = oSession.steps.findIndex(step => step.id === stepId);
        const target = index+delta;
        if (index < 0 || target < 0 || target >= oSession.steps.length)return;
        if (reorder)
        {
            [oSession.steps[index],oSession.steps[target]] = [oSession.steps[target],oSession.steps[index]];
            renderSteps();
        }
        else navigate(oSession.steps[target]);
    }

    $("newStep").onclick = () => navigate(null);
    $("previous").onclick = () => move(-1,false);
    $("next").onclick = () => move(1,false);
    $("moveUp").onclick = () => move(-1,true);
    $("moveDown").onclick = () => move(1,true);
    $("addBinding").onclick = () => { addBinding(); dirty = true; };
    for (const key of ["stepTitle","stepStatus",...stepFields])$(key).oninput = () => { dirty = true; };
    $("bindings").oninput = () => { dirty = true; };
    $("saveStep").onclick = () =>
    {
        try { saveStep(); }
        catch (error) { status(error.message); }
    };
    $("removeStep").onclick = () =>
    {
        if (stepId && confirm("Remove this measurement step?"))
        {
            oSession.steps = oSession.steps.filter(step => step.id !== stepId);
            selectStep(null);
            status("Step removed.");
        }
    };

    function stageURI()
    {
        const step = saveStep();
        oURL.uri = {};
        oURL.addURI({name:step.title,step:step.id,script:step.script,channel:step.scopeChannel,interval:step.scopeInterval});
        const query = oURL.getURI();
        $("uri").value = new URL("index.html"+query,window.location.href).href;
        return query;
    }

    $("launchScope").onclick = () =>
    {
        try
        {
            const query = stageURI();
            window.open("tools/Oscilloscope.html"+query,"_blank","noopener");
            status("Scope console opened with staged commands. Return here to record results.");
        }
        catch (error) { status(error.message); }
    };
    $("copyURI").onclick = async() =>
    {
        try
        {
            stageURI();
            await navigator.clipboard.writeText($("uri").value);
            status("Step URI copied. It contains the staged script, not the photo or equipment inventory.");
        }
        catch (error)
        {
            $("uri").focus();
            $("uri").select();
            status("Copy the URI manually if generated. "+error.message);
        }
    };

    $("openPhoto").onclick = () => $("photoFile").click();
    $("photoFile").onchange = async() =>
    {
        const version = ++photoVersion;
        try
        {
            if (oSession.points.length && !confirm("Replace photograph and clear its point mappings? Text locations and measurement results will remain."))return;
            const data = await oFiles.readPhoto($("photoFile").files[0]);
            await decodedPhoto(data);
            if (version !== photoVersion)return;
            if (oSession.points.length)
            {
                for (const step of oSession.steps)
                {
                    for (const binding of step.bindings)
                    {
                        const point = oSession.points.find(p => p.id === binding.pointId);
                        const reference = oSession.points.find(p => p.id === binding.referenceId);
                        if (point)binding.location = [binding.location,point.id+" "+point.label+" (previous photo; verify)"].filter(Boolean).join("; ");
                        if (reference)binding.referenceLocation = [binding.referenceLocation,reference.id+" "+reference.label+" (previous photo; verify)"].filter(Boolean).join("; ");
                        binding.pointId = "";
                        binding.referenceId = "";
                    }
                }
            }
            oSession.setPhoto(data);
            oSession.points = [];
            selectPoint(null);
            selectStep(oSession.steps.find(step => step.id === stepId));
            renderPhoto();
            status("Photo loaded. Click a component or test location.");
        }
        catch (error) { status(error.message); }
        finally { $("photoFile").value = ""; }
    };
    $("photo").onclick = event =>
    {
        const rect = $("photo").getBoundingClientRect();
        if (!rect.width || !rect.height)return;
        try
        {
            const id = diagnosticId("P",oSession.points);
            const point = oSession.addPoint({
                id,x:(event.clientX-rect.left)/rect.width,y:(event.clientY-rect.top)/rect.height,
                label:id,kind:"test point",notes:""
            });
            selectPoint(point);
            refreshBindings();
            status("Point "+id+" added. Verify and label it.");
        }
        catch (error) { status(error.message); }
    };
    $("savePoint").onclick = () =>
    {
        const point = oSession.points.find(entry => entry.id === pointId);
        if (!point || !$("pointLabel").value.trim() || $("pointNotes").value.length > 4000)
        {
            status("Select a point, enter a label, and keep notes under 4000 characters.");
            return;
        }
        point.label = $("pointLabel").value;
        point.kind = $("pointKind").value;
        point.notes = $("pointNotes").value;
        selectPoint(point);
        refreshBindings();
        status("Point saved.");
    };
    $("removePoint").onclick = () =>
    {
        if (oSession.steps.some(step => step.bindings.some(binding => binding.pointId === pointId || binding.referenceId === pointId)) ||
            draftBindings().some(binding => binding.pointId === pointId || binding.referenceId === pointId))
        {
            status("Remove references from measurement steps before deleting this point.");
            return;
        }
        if (pointId && confirm("Delete this point?"))
        {
            oSession.points = oSession.points.filter(point => point.id !== pointId);
            selectPoint(null);
            refreshBindings();
            status("Point removed.");
        }
    };
    $("openInventory").onclick = () => $("inventoryFile").click();
    $("inventoryFile").onchange = async() =>
    {
        try
        {
            const oCandidate = new ToolInventory();
            oCandidate.replace(await oFiles.readJSON($("inventoryFile").files[0]));
            if (oSession.steps.length && !confirm("Replace equipment snapshot? Verify assignments afterward."))return;
            const referenced = [...oSession.steps.flatMap(step => step.bindings),...draftBindings()];
            if (referenced.some(binding => [binding.toolId,binding.accessoryId].some(id => id && !oCandidate.items.some(item => item.id === id))))
            {
                throw new Error("New inventory is missing an equipment ID referenced by a step");
            }
            oSession.inventory = oCandidate;
            refreshBindings();
            inventoryStatus();
            status("Equipment snapshot imported. Review assignments and specifications.");
        }
        catch (error) { status(error.message); }
        finally { $("inventoryFile").value = ""; }
    };
    $("openSession").onclick = () => $("sessionFile").click();
    $("sessionFile").onchange = async() =>
    {
        const version = ++photoVersion;
        try
        {
            if ((oSession.photo || oSession.steps.length || dirty) && !confirm("Replace current session? Export it first if needed."))return;
            const oCandidate = new PCBSession();
            oCandidate.replace(await oFiles.readJSON($("sessionFile").files[0]));
            if (oCandidate.photo)await decodedPhoto(oCandidate.photo);
            if (version !== photoVersion)return;
            oSession.replace(oCandidate.export());
            $("title").value = oSession.title;
            $("side").value = oSession.side;
            selectPoint(null);
            selectStep(oSession.steps[0]);
            renderPhoto();
            inventoryStatus();
            status("Session restored.");
        }
        catch (error) { status(error.message); }
        finally { $("sessionFile").value = ""; }
    };
    $("saveSession").onclick = () =>
    {
        if (dirty && !confirm("Export saved steps only? Current measurement edits are not saved."))return;
        syncHeader();
        oFiles.download("diagnostic-session.json",JSON.stringify(oSession.export(),null,2));
        status("Session exported, including photo, protocol, results and equipment snapshot.");
    };
    $("annotated").onclick = async() =>
    {
        try
        {
            const image = await decodedPhoto(oSession.photo);
            const canvas = document.createElement("canvas");
            canvas.width = image.naturalWidth;
            canvas.height = image.naturalHeight;
            const g = canvas.getContext("2d");
            g.drawImage(image,0,0);
            const radius = Math.max(12,canvas.width/110);
            g.font = "bold "+Math.round(radius*1.1)+"px sans-serif";
            g.textAlign = "center";
            g.textBaseline = "middle";
            for (const point of oSession.points)
            {
                const x = point.x*canvas.width,y = point.y*canvas.height;
                g.beginPath();
                g.arc(x,y,radius,0,2*Math.PI);
                g.fillStyle = "#f5d365";
                g.fill();
                g.strokeStyle = "#101820";
                g.lineWidth = Math.max(2,radius/8);
                g.stroke();
                g.fillStyle = "#101820";
                g.fillText(point.id,x,y);
            }
            const blob = await new Promise(resolve => canvas.toBlob(resolve,"image/png"));
            if (!blob)throw new Error("Image export failed");
            oFiles.download("pcb-annotated.png",blob,"image/png");
            status("Annotated photo exported.");
        }
        catch (error) { status(error.message); }
    };
    function generateReport()
    {
        syncHeader();
        const report = JSON.stringify(oSession.report(),null,2);
        $("report").value = report;
        if (dirty)status("Report includes saved steps only; current edits are unsaved.");
        return report;
    }
    $("generateReport").onclick = generateReport;
    $("downloadReport").onclick = () => oFiles.download("diagnostic-report.json",generateReport());
    $("copyReport").onclick = async() =>
    {
        const report = generateReport();
        try { await navigator.clipboard.writeText(report); status("Saved protocol report copied."); }
        catch (error)
        {
            $("report").focus();
            $("report").select();
            status("Clipboard unavailable. Copy selected report manually.");
        }
    };
    selectPoint(null);
    selectStep(null);
    try
    {
        const args = oURL.parse(window.location.href);
        if (Object.keys(args).length)
        {
            $("stepTitle").value = args.name || "URI diagnostic request";
            $("script").value = args.script || "";
            $("scopeChannel").value = args.channel || "1";
            $("scopeInterval").value = args.interval || "1000";
            if (args.step)$("objective").value = "Originating step: "+args.step;
            dirty = true;
            status("URI request staged as an unsaved measurement step. Review and add equipment and connections before saving.");
        }
    }
    catch (error) { status("URI rejected: "+error.message); }
}

var oTestBench = new TestBench();
