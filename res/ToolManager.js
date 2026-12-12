"use strict";

function ToolManager()
{
    const oInventory = new ToolInventory();
    const oFiles = new DiagnosticFiles();
    const $ = id => document.getElementById(id);
    const fields = ["label","manufacturer","model","connection","source","notes"];
    let selectedId = null;
    let specFields = {};

    function status(message) { $("status").textContent = message; }

    function renderSpecs(values = {})
    {
        $("specifications").replaceChildren();
        specFields = {};
        for (const key of oInventory.categories[$("category").value])
        {
            const label = document.createElement("label");
            label.textContent = key;
            const input = document.createElement("input");
            input.maxLength = 2000;
            input.value = values[key] || "";
            label.appendChild(input);
            $("specifications").appendChild(label);
            specFields[key] = input;
        }
    }

    function select(item)
    {
        selectedId = item?.id || null;
        $("category").value = item?.category || "oscilloscope";
        for (const key of fields)$(key).value = item?.[key] || "";
        renderSpecs(item?.specifications);
        $("removeTool").disabled = !selectedId;
        renderList();
    }

    function renderList()
    {
        $("toolList").replaceChildren();
        if (!oInventory.items.length)$("toolList").textContent = "No equipment saved yet.";
        for (const item of oInventory.items)
        {
            const button = document.createElement("button");
            button.textContent = item.label+" · "+item.category+" · "+item.id;
            button.setAttribute("aria-pressed",String(item.id === selectedId));
            button.onclick = () => select(item);
            $("toolList").appendChild(button);
        }
    }

    for (const category of Object.keys(oInventory.categories))
    {
        const option = document.createElement("option");
        option.value = category;
        option.textContent = category.replaceAll("-"," ");
        $("category").appendChild(option);
    }
    $("category").onchange = () => renderSpecs();
    $("newTool").onclick = () => select(null);
    $("rigolTemplate").onclick = () =>
    {
        const item = oInventory.rigolTemplate(diagnosticId("T",oInventory.items));
        select(item);
        selectedId = null;
        $("removeTool").disabled = true;
        status("Reference template loaded. Review the actual equipment and save to add it.");
    };
    $("saveTool").onclick = () =>
    {
        try
        {
            const id = selectedId || diagnosticId("T",oInventory.items);
            const entry = {id,category:$("category").value,specifications:{}};
            for (const key of fields)entry[key] = $(key).value;
            for (const [key,input] of Object.entries(specFields))entry.specifications[key] = input.value;
            const oCandidate = new ToolInventory();
            for (const item of oInventory.items)
            {
                if (item.id !== id)oCandidate.add(item);
            }
            const item = oCandidate.add(entry);
            oInventory.items = oCandidate.items;
            select(item);
            status("Equipment saved in memory. Export the inventory to retain it.");
        }
        catch (error) { status(error.message); }
    };
    $("removeTool").onclick = () =>
    {
        if (selectedId && confirm("Remove this equipment from the inventory?"))
        {
            oInventory.items = oInventory.items.filter(item => item.id !== selectedId);
            select(null);
            status("Equipment removed. Export to retain changes.");
        }
    };
    $("importInventory").onclick = () => $("inventoryFile").click();
    $("inventoryFile").onchange = async() =>
    {
        try
        {
            const data = await oFiles.readJSON($("inventoryFile").files[0]);
            oInventory.replace(data);
            select(oInventory.items[0]);
            status("Inventory imported.");
        }
        catch (error) { status(error.message); }
        finally { $("inventoryFile").value = ""; }
    };
    $("exportInventory").onclick = () => oFiles.download("equipment-inventory.json",JSON.stringify(oInventory.export(),null,2));
    select(null);
}

var oToolManager = new ToolManager();
