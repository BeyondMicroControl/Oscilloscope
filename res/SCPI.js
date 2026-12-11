"use strict";

function parseBlock(bytes)
{
    if (bytes[0] !== 35)
    {
        return bytes;
    }
    const n = bytes[1]-48;
    if (n<1 || n>9 || bytes.length<2+n)
    {
        throw new Error("Unsupported or incomplete IEEE 488.2 block header");
    }
    let length = 0;
    for (let i = 2;i<2+n;i++)
    {
        const d = bytes[i]-48;
        if (d<0 || d>9)
        {
            throw new Error("Invalid block length");
        }
        length = length*10+d;
    }
    if (bytes.length<2+n+length)
    {
        throw new Error("Truncated binary block");
    }
    const tail = bytes.subarray(2+n+length);
    if (tail.some(b => b !== 10 && b !== 13))
    {
        throw new Error("Unexpected data following binary block");
    }
    return bytes.slice(2+n,2+n+length);
}

function isQuery(command)
{
    let quote = "";
    for (let i = 0;i<command.length;i++)
    {
        const c = command[i];
        if (quote)
        {
            if (c === quote)
            {
                if (command[i+1] === quote)
                {
                    i++;
                }
                else
                {
                    quote = "";
                }
            }
        }
        else if (c === "'" || c === '"')
        {
            quote = c;
        }
        else if (c === "?")
        {
            return true;
        }
    }
    return false;
}

function SCPI(transport,logger = () => {})
{
    this.transport = transport;
    this.log = logger;

    this.execute = async function(command,{binary = false,chunkSize,trace = false,raw = false,packetReads = false,exactBlock = false} = {})
    {
        command = command.trim();
        if (!command || /[\r\n]/.test(command))
        {
            throw new Error("Enter a single SCPI program message");
        }
        this.log("TX",command);
        if (!isQuery(command))
        {
            await this.transport.write(command);
            return;
        }
        const bytes = await this.transport.queryBinary(command,{
            chunkSize,packetReads,exactBlock,
            onFrame:trace ? frame => this.log("USB",JSON.stringify(frame)):undefined
        });
        if (exactBlock)
        {
            this.log("RX",bytes.length+" exact block payload bytes");
            return bytes;
        }
        if (raw)
        {
            this.log("RX",bytes.length+" raw response bytes");
            return bytes;
        }
        if (binary || bytes[0] === 35)
        {
            const payload = parseBlock(bytes);
            this.log("RX",payload.length+" binary bytes");
            return payload;
        }
        const response = new TextDecoder().decode(bytes).replace(/[\r\n]+$/,"");
        this.log("RX",response);
        return response;
    };

    this.script = async function(lines)
    {
        const results = [];
        for (const line of lines)
        {
            const command = line.trim();
            if (!command || command.startsWith("//"))
            {
                continue;
            }
            results.push({command,response:await this.execute(command)});
        }
        return results;
    };
}
