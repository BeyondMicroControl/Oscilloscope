"use strict";

function ComponentCodes()
{
    this.colors = ["black","brown","red","orange","yellow","green","blue","violet","grey","white"];
    this.tolerances = {"brown":1,"red":2,"green":0.5,"blue":0.25,"violet":0.1,"grey":0.05,"gold":5,"silver":10};

    this.decodeMarking = function(kind,marking)
    {
        const code = marking.trim().toUpperCase();
        if (kind === "resistor" && /^(?:\d+R\d*|R\d+)$/.test(code))
        {
            return {value:Number(code.replace("R",".")),unit:"Ω"};
        }
        if (!["resistor","capacitor","inductor"].includes(kind) ||
            !(kind === "resistor" ? /^\d{3,4}$/ : /^\d{3}$/).test(code))
        {
            throw new Error("Unsupported marking for this convention");
        }
        const value = Number(code.slice(0,-1))*10**Number(code.slice(-1));
        return {value,unit:kind === "resistor" ? "Ω" : kind === "capacitor" ? "pF" : "µH"};
    };

    this.decodeBands = function(bands)
    {
        if (![4,5].includes(bands.length))throw new Error("Choose four or five bands");
        let value = 0;
        for (const color of bands.slice(0,-2))
        {
            const digit = this.colors.indexOf(color);
            if (digit < 0)throw new Error("Invalid digit colour");
            value = value*10+digit;
        }
        if (!value || bands[0] === "black")throw new Error("First digit must be nonzero");
        const multiplier = bands.at(-2);
        const exponent = multiplier === "gold" ? -1 : multiplier === "silver" ? -2 : this.colors.indexOf(multiplier);
        const tolerance = this.tolerances[bands.at(-1)];
        if ((exponent < 0 && !["gold","silver"].includes(multiplier)) || tolerance === undefined)throw new Error("Invalid multiplier or tolerance");
        return {value:value*10**exponent,unit:"Ω",tolerance};
    };

    this.format = function(result)
    {
        const value = result.value;
        let display = value+" "+result.unit;
        if (result.unit === "Ω" && value >= 1e6)display = value/1e6+" MΩ";
        else if (result.unit === "Ω" && value >= 1000)display = value/1000+" kΩ";
        else if (result.unit === "pF" && value >= 1e6)display = value/1e6+" µF";
        else if (result.unit === "pF" && value >= 1000)display = value/1000+" nF";
        else if (result.unit === "µH" && value >= 1000)display = value/1000+" mH";
        return display+(result.tolerance === undefined ? "" : " ±"+result.tolerance+"%");
    };
}

function ComponentID()
{
    const oCodes = new ComponentCodes();
    const $ = id => document.getElementById(id);
    function marking()
    {
        try { $("markResult").textContent = oCodes.format(oCodes.decodeMarking($("kind").value,$("mark").value)); }
        catch (error) { $("markResult").textContent = $("mark").value ? error.message : "Enter a marking."; }
    }
    function bands()
    {
        try { $("bandResult").textContent = oCodes.format(oCodes.decodeBands(Array.from($("bandFields").querySelectorAll("select"),select => select.value))); }
        catch (error) { $("bandResult").textContent = error.message; }
    }
    function buildBands()
    {
        $("bandFields").replaceChildren();
        const count = Number($("bands").value);
        for (let i = 0;i < count;i++)
        {
            const label = document.createElement("label");
            label.textContent = i < count-2 ? "Digit "+(i+1) : i === count-2 ? "Multiplier" : "Tolerance";
            const select = document.createElement("select");
            const colors = i === count-1 ? Object.keys(oCodes.tolerances) : i === count-2 ? [...oCodes.colors,"gold","silver"] : i === 0 ? oCodes.colors.slice(1) : oCodes.colors;
            for (const color of colors)
            {
                const option = document.createElement("option");
                option.textContent = color;
                option.value = color;
                select.appendChild(option);
            }
            select.onchange = bands;
            label.appendChild(select);
            $("bandFields").appendChild(label);
        }
        bands();
    }
    $("kind").onchange = marking;
    $("mark").oninput = marking;
    $("bands").onchange = buildBands;
    buildBands();
    marking();
}

if (typeof document !== "undefined")var oComponentID = new ComponentID();
