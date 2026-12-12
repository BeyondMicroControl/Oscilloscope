"use strict";

function DiagnosticSession()
{
    const MAX_DOCUMENT = 64000000;
    const MAX_IMAGE = 11000000;
    const MAX_EVIDENCE = 11000000;
    const statuses = ["planned","measured","inconclusive","skipped"];
    this.document = null;

    function requireValue(condition,message)
    {
        if (!condition)
        {
            throw new Error(message);
        }
    }

    function text(value,name,max = 4000)
    {
        requireValue(typeof value === "string" && value.length <= max,"Invalid "+name);
        return value;
    }

    function id(value,name)
    {
        requireValue(typeof value === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(value),"Invalid "+name);
        return value;
    }

    function array(value,name,max = 500)
    {
        requireValue(Array.isArray(value) && value.length <= max,"Invalid "+name);
        return value;
    }

    function unique(records,name)
    {
        const ids = records.map(record => id(record?.id,name+" ID"));
        requireValue(new Set(ids).size === ids.length,"Duplicate "+name+" ID");
        return new Set(ids);
    }

    function coordinate(value)
    {
        return Number.isFinite(value) && value >= 0 && value <= 1;
    }

    function imageData(value)
    {
        requireValue(typeof value === "string" && value.length <= MAX_IMAGE &&
            /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]*={0,2}$/.test(value) &&
            value.split(",")[1].length > 0 && value.split(",")[1].length % 4 === 0,"Invalid embedded image");
    }

    function evidenceData(value)
    {
        requireValue(typeof value === "string" && value.length <= MAX_EVIDENCE &&
            /^data:(?:image\/(?:png|jpeg|webp)|text\/(?:plain|csv)|application\/(?:json|octet-stream));base64,[A-Za-z0-9+/]*={0,2}$/.test(value) && value.split(",")[1].length % 4 === 0,
            "Invalid embedded evidence");
    }

    function clone(value) { return JSON.parse(JSON.stringify(value)); }

    function validate(doc)
    {
        requireValue(doc?.schema === "vibediagnostics.session.v2","Unsupported session schema");
        id(doc.id,"session ID");
        text(doc.title,"title",160);
        requireValue(doc.title.trim(),"Session title is required");
        text(doc.briefing,"briefing",16000);
        const oInventory = new ToolInventory();
        oInventory.replace(doc.equipment);
        const equipment = new Set(oInventory.items.map(item => item.id));
        const images = array(doc.images,"images",20);
        const imageIds = unique(images,"image");
        for (const image of images)
        {
            text(image.label,"image label",160);
            requireValue(["top","bottom","detail","other"].includes(image.view),"Invalid image view");
            requireValue(["original","annotated"].includes(image.kind),"Invalid image kind");
            imageData(image.data);
        }
        const annotations = array(doc.annotations,"annotations",1000);
        const annotationIds = unique(annotations,"annotation");
        for (const annotation of annotations)
        {
            requireValue(imageIds.has(annotation.imageId),"Unknown annotation image: "+annotation.id);
            requireValue(["point","rect"].includes(annotation.shape),"Invalid annotation shape");
            requireValue(coordinate(annotation.x) && coordinate(annotation.y),"Invalid annotation coordinates");
            if (annotation.shape === "rect")
            {
                requireValue(coordinate(annotation.width) && coordinate(annotation.height) &&
                    annotation.width > 0 && annotation.height > 0 &&
                    annotation.x+annotation.width <= 1.000000001 &&
                    annotation.y+annotation.height <= 1.000000001,"Invalid annotation rectangle");
            }
            text(annotation.label,"annotation label",160);
            text(annotation.notes ?? "","annotation notes");
        }
        const steps = array(doc.steps,"steps");
        const stepIds = unique(steps,"step");
        requireValue(steps.length > 0,"Session must contain a measurement step");
        for (const step of steps)
        {
            text(step.title,"step title",160);
            requireValue(step.title.trim(),"Step title is required");
            text(step.objective,"objective");
            text(step.powerState,"power state",160);
            text(step.safety,"safety instructions");
            text(step.expected,"expected result");
            for (const imageId of array(step.imageIds,"step images",20))
            {
                requireValue(imageIds.has(imageId),"Unknown step image: "+imageId);
            }
            for (const toolId of array(step.equipmentIds,"step equipment",100))
            {
                requireValue(equipment.has(toolId),"Unknown step equipment: "+toolId);
            }
            for (const connection of array(step.connections,"connections",24))
            {
                text(connection.role,"connection role",160);
                text(connection.location ?? "","connection location");
                text(connection.referenceLocation ?? "","reference location");
                text(connection.setup ?? "","connection setup");
                requireValue(connection.pointId || connection.location?.trim(),"Missing signal location");
                for (const point of [connection.pointId,connection.referenceId])
                {
                    if (point)requireValue(annotationIds.has(point),"Unknown connection annotation: "+point);
                }
                for (const tool of [connection.toolId,connection.accessoryId])
                {
                    if (tool)requireValue(equipment.has(tool),"Unknown connection equipment: "+tool);
                }
            }
            const actions = array(step.actions,"actions",100);
            unique(actions,"action");
            for (const action of actions)
            {
                text(action.text,"action text");
                requireValue(action.text.trim(),"Empty action");
            }
            const measurements = array(step.measurements,"measurements",100);
            unique(measurements,"measurement");
            for (const measurement of measurements)
            {
                text(measurement.label,"measurement label",160);
                text(measurement.unit,"measurement unit",80);
                requireValue(["number","text"].includes(measurement.type),"Invalid measurement type");
                text(measurement.expected ?? "","measurement expectation");
            }
            if (step.scope !== undefined && step.scope !== null)
            {
                const scope = step.scope;
                text(scope.script,"SCPI script",8192);
                requireValue(["1","2","3","4"].includes(scope.channel),"Invalid scope channel");
                requireValue(["250","500","1000","2000","5000"].includes(scope.interval),"Invalid scope interval");
            }
        }
        const findings = array(doc.findings,"findings");
        requireValue(new Set(findings.map(f => f.stepId)).size === findings.length,"Duplicate step finding");
        for (const finding of findings)
        {
            requireValue(stepIds.has(finding.stepId),"Unknown finding step");
            const step = steps.find(item => item.id === finding.stepId);
            requireValue(statuses.includes(finding.status),"Invalid finding status");
            text(finding.notes,"finding notes",16000);
            text(finding.updatedAt,"finding timestamp",80);
            const completed = array(finding.completedActions,"completed actions",100);
            requireValue(new Set(completed).size === completed.length &&
                completed.every(value => step.actions.some(action => action.id === value)),"Unknown or repeated completed action");
            const readings = array(finding.readings,"readings",100);
            requireValue(new Set(readings.map(reading => reading.measurementId)).size === readings.length,"Duplicate reading");
            for (const reading of readings)
            {
                const measurement = step.measurements.find(item => item.id === reading.measurementId);
                requireValue(measurement,"Unknown measurement reading");
                requireValue(measurement.type === "number" ? Number.isFinite(reading.value) :
                    typeof reading.value === "string" && reading.value.length <= 4000,"Invalid measured value");
                text(reading.notes ?? "","reading notes");
            }
            const evidence = array(finding.evidence,"evidence",30);
            unique(evidence,"evidence");
            for (const item of evidence)
            {
                text(item.name,"evidence filename",255);
                text(item.addedAt,"evidence timestamp",80);
                evidenceData(item.data);
            }
        }
        requireValue(JSON.stringify(doc).length <= MAX_DOCUMENT,"Session exceeds 64 MB text limit");
    }

    function migrate(old)
    {
        // Preserve the earlier single-image session and its recorded observations.
        const oLegacy = new PCBSession();
        oLegacy.replace(old);
        const source = oLegacy.export();
        return {
            schema:"vibediagnostics.session.v2",id:"legacy-session",title:source.title || "Imported session",
            briefing:"Imported from the earlier PCB session format.",
            equipment:source.inventory,
            images:source.photo ? [{id:"PCB1",label:"Imported PCB",view:source.side,kind:"original",data:source.photo}] : [],
            annotations:source.points.map(point => ({...point,imageId:"PCB1",shape:"point"})),
            steps:source.steps.map(step => ({
                id:step.id,title:step.title,objective:step.objective,powerState:step.powerState,
                safety:step.safety,expected:step.expected,imageIds:source.photo ? ["PCB1"] : [],
                equipmentIds:[...new Set(step.bindings.flatMap(binding => [binding.toolId,binding.accessoryId]).filter(Boolean))],
                connections:step.bindings,actions:[],measurements:[],
                scope:step.script ? {script:step.script,channel:step.scopeChannel,interval:step.scopeInterval} : null
            })),
            findings:source.steps.filter(step => step.observed || step.status !== "planned").map(step => ({
                stepId:step.id,status:step.status,notes:step.observed,updatedAt:"",
                completedActions:[],readings:[],evidence:[]
            }))
        };
    }

    this.replace = function(input)
    {
        const candidate = input?.schema === "oscilloscope.pcb.v1" ? migrate(input) : clone(input);
        validate(candidate);
        this.document = candidate;
    };

    this.export = function() { return clone(this.document); };

    this.getFinding = function(stepId)
    {
        requireValue(this.document?.steps.some(step => step.id === stepId),"Unknown step");
        return clone(this.document.findings.find(finding => finding.stepId === stepId) ||
            {stepId,status:"planned",notes:"",updatedAt:"",completedActions:[],readings:[],evidence:[]});
    };

    this.saveFinding = function(finding)
    {
        const next = clone(this.document);
        const index = next.findings.findIndex(item => item.stepId === finding.stepId);
        const entry = clone(finding);
        entry.updatedAt = new Date().toISOString();
        if (index >= 0)next.findings[index] = entry;
        else next.findings.push(entry);
        validate(next);
        this.document = next;
    };
}
