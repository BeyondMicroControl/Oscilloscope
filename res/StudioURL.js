"use strict";

function StudioURL()
{
    const allowed = ["name","script","interval","channel","step"];
    this.url = "";
    this.uri = {};

    function validate(key,value)
    {
        if (!allowed.includes(key))throw new Error("Unsupported URI argument: "+key);
        if (typeof value !== "string" || value.length > (key === "script" ? 8192 : 120))
        {
            throw new Error("Invalid URI argument: "+key);
        }
        if (key === "interval" && !["250","500","1000","2000","5000"].includes(value))
        {
            throw new Error("Unsupported refresh interval");
        }
        if (key === "channel" && !/^[1-4]$/.test(value))
        {
            throw new Error("Invalid channel");
        }
    }

    this.parse = function(input)
    {
        const url = new URL(input,"file:///index.html");
        if (url.search.length > 32768)throw new Error("URI argument limit exceeded");
        const values = {};
        for (const [key,value] of url.searchParams)
        {
            if (Object.hasOwn(values,key))throw new Error("Duplicate URI argument: "+key);
            validate(key,value);
            values[key] = value;
        }
        this.url = url.origin === "null" ? url.pathname : url.origin+url.pathname;
        this.uri = values;
        return {...values};
    };

    this.addURI = function(values)
    {
        const next = {...this.uri};
        for (const [key,value] of Object.entries(values))
        {
            if (!allowed.includes(key))throw new Error("Unsupported URI argument: "+key);
            if (value === null)delete next[key];
            else
            {
                validate(key,String(value));
                next[key] = String(value);
            }
        }
        this.uri = next;
    };

    this.getURI = function()
    {
        const query = new URLSearchParams(this.uri).toString();
        if (query.length > 32767)throw new Error("URI argument limit exceeded");
        return query ? "?"+query : "";
    };
}
