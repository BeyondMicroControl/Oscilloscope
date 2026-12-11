"use strict";

function parseInstrumentIdentity(response)
{
    if (typeof response !== "string")
    {
        throw new Error("Expected an instrument identification response");
    }
    const fields = response.trim().split(",").map(value => value.trim());
    if (fields.length < 2 || !fields[0] || !fields[1])
    {
        throw new Error("Unrecognized *IDN? response");
    }
    return {
        manufacturer: fields[0],
        model: fields[1],
        serial: fields[2] || "",
        firmware: fields.slice(3).join(","),
        raw: response.trim()
    };
}

function InstrumentRegistry()
{
    const drivers = [];

    this.register = function(descriptor)
    {
        if (!descriptor.id || typeof descriptor.matches !== "function" ||
            typeof descriptor.create !== "function" || drivers.some(entry => entry.id === descriptor.id))
        {
            throw new Error("Invalid or duplicate instrument driver");
        }
        drivers.push(descriptor);
    };

    this.getUSBFilters = function()
    {
        // USBTMC class/subclass matches instruments across manufacturers.
        // Explicit device filters accommodate composite device descriptors.
        const filters = [{classCode: 0xfe, subclassCode: 3}];
        for (const driver of drivers)
        {
            for (const filter of driver.usbFilters || [])
            {
                filters.push({...filter});
            }
        }
        return filters;
    };

    this.select = function(response,scpi)
    {
        const identity = parseInstrumentIdentity(response);
        const descriptor = drivers.find(entry => entry.matches(identity));
        if (!descriptor)
        {
            return {identity, driverId: null, instrument: null};
        }
        return {identity, driverId: descriptor.id, instrument: descriptor.create(scpi,identity)};
    };
}
